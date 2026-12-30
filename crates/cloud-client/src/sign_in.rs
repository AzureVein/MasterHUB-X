use crate::{ask_tokens, form, App, Outside, Service};
use base64::prelude::{Engine as _, BASE64_URL_SAFE_NO_PAD};
use sha2::{Digest, Sha256};
use std::io::{ErrorKind, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

const PORT: u16 = 43126;
const PATIENCE: Duration = Duration::from_secs(300);

/// Where the browser comes back. Google wants the number for desktop applications, the others accept the name without encryption.
fn redirect(service: Service) -> String { format!("http://{}:{PORT}/callback", if service == Service::GoogleDrive { "127.0.0.1" } else { "localhost" }) }

/// Opens the sign-in page, waits until the browser comes back and stores the token. Takes minutes, so it needs a thread of its own.
/// The proof key (PKCE) makes the code useless for any other program.
pub fn sign_in(outside: &dyn Outside, service: Service, app: App, stop: &AtomicBool) -> Result<(), String> {
    let name = service.name();
    if app.id.is_empty() { return Err(format!("W tej wersji nie ma jeszcze logowania: {name}.")); }
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, PORT)).map_err(|_| "Port 43126 jest zajęty przez inny program. Zamknij go i spróbuj ponownie.")?;
    listener.set_nonblocking(true).map_err(|error| error.to_string())?;
    let (verifier, state) = (outside.random()?, outside.random()?);
    outside.open(&page_address(service, app, &challenge(&verifier), &state))?;
    let code = wait(&listener, &state, stop, Instant::now() + PATIENCE)?;
    let (_, answer) = ask_tokens(outside, service, app, &[("grant_type", "authorization_code"), ("code", &code), ("redirect_uri", &redirect(service)), ("code_verifier", &verifier)])?;
    let token = answer["refresh_token"].as_str().ok_or_else(|| format!("Nie udało się zalogować ({name}): {}", answer["error_description"].as_str().or(answer["error"].as_str()).unwrap_or("?")))?;
    outside.store_token(service, Some(token))
}

fn challenge(verifier: &str) -> String { BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes())) }

fn page_address(service: Service, app: App, challenge: &str, state: &str) -> String {
    let (page, own): (_, &[(&str, &str)]) = match service {
        Service::OneDrive => ("https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize", &[("scope", "Files.ReadWrite.AppFolder offline_access"), ("prompt", "select_account")]),
        // Without `consent` a second sign-in gives no token that lasts.
        Service::GoogleDrive => ("https://accounts.google.com/o/oauth2/v2/auth", &[("scope", "https://www.googleapis.com/auth/drive.file"), ("access_type", "offline"), ("prompt", "select_account consent")]),
        Service::Dropbox => ("https://www.dropbox.com/oauth2/authorize", &[("token_access_type", "offline")]),
    };
    let back = redirect(service);
    let mut fields = vec![("client_id", app.id), ("response_type", "code"), ("redirect_uri", &back), ("code_challenge_method", "S256"), ("code_challenge", challenge), ("state", state)];
    fields.extend(own);
    format!("{page}?{}", form(&fields))
}

fn wait(listener: &TcpListener, state: &str, stop: &AtomicBool, until: Instant) -> Result<String, String> {
    while Instant::now() < until {
        if stop.load(Ordering::Relaxed) { return Err("Logowanie przerwano.".into()); }
        match listener.accept() {
            Ok((stream, _)) => if let Some(result) = answer(stream, state) { return result; },
            Err(error) if error.kind() == ErrorKind::WouldBlock => thread::sleep(Duration::from_millis(100)),
            Err(error) => return Err(error.to_string()),
        }
    }
    Err("Przeglądarka nie wróciła z logowaniem w ciągu pięciu minut.".into())
}

/// `%2F` and the like as the bytes that they stand for.
fn decoded(text: &str) -> String {
    let mut bytes = Vec::new();
    let mut rest = text.as_bytes();
    while let Some((first, after)) = rest.split_first() {
        let byte = (*first == b'%').then(|| after.get(..2)).flatten().and_then(|digits| u8::from_str_radix(std::str::from_utf8(digits).ok()?, 16).ok());
        bytes.push(byte.unwrap_or(*first));
        rest = if byte.is_some() { &after[2..] } else { after };
    }
    String::from_utf8_lossy(&bytes).into_owned()
}

/// Nothing for requests that do not belong to this sign-in, such as those for the icon of the page.
fn answer(mut stream: TcpStream, state: &str) -> Option<Result<String, String>> {
    stream.set_nonblocking(false).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(2))).ok()?;
    let mut head = [0; 16384];
    let mut length = 0;
    while !head[..length].windows(2).any(|end| end == b"\r\n") {
        match stream.read(&mut head[length..]) { Ok(count) if count > 0 => length += count, _ => return None }
    }
    let line = String::from_utf8_lossy(&head[..length]);
    let query = line.strip_prefix("GET /callback?").and_then(|rest| rest.split(' ').next()).map(String::from);
    let value = |name: &str| query.as_deref()?.split('&').find_map(|pair| pair.split_once('=').filter(|(key, _)| *key == name).map(|(_, value)| decoded(value)));
    let (status, text, english, result) = if value("state").as_deref() != Some(state) { ("404 Not Found", "MasterHUB X", "", None) }
        else if let Some(code) = value("code") { ("200 OK", "Zalogowano. Możesz zamknąć tę kartę i wrócić do MasterHUB X.", "Signed in. You can close this tab.", Some(Ok(code))) }
        else { ("200 OK", "Nie dano zgody. Możesz zamknąć tę kartę.", "Access was not allowed. You can close this tab.", Some(Err("Nie dano zgody na zapis w chmurze.".into()))) };
    let page = format!("<!doctype html><meta charset=utf-8><title>MasterHUB X</title><body style=\"margin:20vh auto;max-width:32em;text-align:center;font:18px system-ui;background:#131219;color:#f4f2fa\"><p>{text}<p style=\"color:#a9a4b8\">{english}");
    let _ = stream.write_all(format!("HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}", page.len()).as_bytes());
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    const APP: App = App { id: "abc", secret: None };

    #[test]
    fn each_service_gets_its_own_page() {
        // The example of RFC 7636, appendix B.
        assert_eq!(challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
        let page = |service| page_address(service, APP, "xyz", "s");
        assert!(page(Service::OneDrive).contains("redirect_uri=http%3A%2F%2Flocalhost%3A43126%2Fcallback&") && page(Service::OneDrive).contains("scope=Files.ReadWrite.AppFolder%20offline_access"));
        assert!(page(Service::GoogleDrive).contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A43126%2Fcallback&") && page(Service::GoogleDrive).contains("drive.file&access_type=offline"));
        assert!(page(Service::Dropbox).contains("token_access_type=offline"));
        for service in Service::ALL { assert!(page(service).contains("client_id=abc&response_type=code") && page(service).contains("code_challenge=xyz&state=s")); }
    }

    #[test]
    fn only_the_own_answer_of_the_browser_counts() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let hear = |path: &'static str| {
            let asked = thread::spawn(move || {
                let mut stream = TcpStream::connect(address).unwrap();
                stream.write_all(format!("GET {path} HTTP/1.1\r\nHost: a\r\n\r\n").as_bytes()).unwrap();
                let mut text = String::new();
                let _ = stream.read_to_string(&mut text);
                text
            });
            let result = answer(listener.accept().unwrap().0, "s1");
            (result, asked.join().unwrap())
        };
        assert_eq!(hear("/favicon.ico").0, None);
        assert_eq!(hear("/callback?code=x&state=other").0, None);
        assert!(hear("/callback?error=access_denied&state=s1").0.unwrap().is_err());
        // Google sends a slash as `%2F`.
        let (result, page) = hear("/callback?state=s1&code=4%2F0Ab_c-d&scope=x");
        assert_eq!(result, Some(Ok("4/0Ab_c-d".into())));
        assert!(page.starts_with("HTTP/1.1 200 OK") && page.contains("Zalogowano"));
        assert_eq!((decoded("a%2"), decoded("%zz%C5%BC")), ("a%2".into(), "%zz\u{17c}".into()));
    }

    #[test]
    fn waiting_can_be_stopped() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        assert!(wait(&listener, "s", &AtomicBool::new(true), Instant::now() + PATIENCE).unwrap_err().contains("przerwano"));
        assert!(wait(&listener, "s", &AtomicBool::new(false), Instant::now()).unwrap_err().contains("minut"));
    }
}
