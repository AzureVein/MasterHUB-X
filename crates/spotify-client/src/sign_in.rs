use crate::{form, Outside, FORM, TOKENS};
use base64::prelude::{Engine as _, BASE64_URL_SAFE_NO_PAD};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::io::{ErrorKind, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

const PORT: u16 = 43125;
/// The address that the user gives to the app at Spotify. The browser comes back to it.
pub const REDIRECT: &str = "http://127.0.0.1:43125/callback";
const SCOPES: &str = "user-library-read user-library-modify user-read-currently-playing user-read-playback-state user-modify-playback-state playlist-read-private playlist-modify-public playlist-modify-private";
const PATIENCE: Duration = Duration::from_secs(180);

/// Opens the sign-in page, waits until the browser comes back and stores the token. Takes minutes, so it needs a thread of its own.
/// The proof key (PKCE) makes the code useless for any other program, so no secret of the app is needed.
pub fn sign_in(outside: &dyn Outside, client_id: &str, stop: &AtomicBool) -> Result<(), String> {
    if client_id.len() < 16 || !client_id.bytes().all(|byte| byte.is_ascii_alphanumeric()) { return Err("Wklej Client ID swojej aplikacji ze strony developer.spotify.com.".into()); }
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, PORT)).map_err(|_| "Port 43125 jest zajęty przez inny program. Zamknij go i spróbuj ponownie.")?;
    listener.set_nonblocking(true).map_err(|error| error.to_string())?;
    let (verifier, state) = (outside.random()?, outside.random()?);
    outside.open(&page_address(client_id, &challenge(&verifier), &state))?;
    let code = wait(&listener, &state, stop, Instant::now() + PATIENCE)?;
    let fields = [("grant_type", "authorization_code"), ("code", &code), ("redirect_uri", REDIRECT), ("client_id", client_id), ("code_verifier", &verifier)];
    let reply = outside.send("POST", &[FORM.into()], TOKENS, &form(&fields))?;
    let answer: Value = serde_json::from_str(&reply.body).unwrap_or_default();
    let token = answer["refresh_token"].as_str().ok_or_else(|| format!("Spotify nie przyjął logowania: {}", answer["error_description"].as_str().unwrap_or("?")))?;
    outside.store_token(Some(token))
}

fn challenge(verifier: &str) -> String { BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes())) }

fn page_address(client_id: &str, challenge: &str, state: &str) -> String {
    let fields = [("client_id", client_id), ("response_type", "code"), ("redirect_uri", REDIRECT), ("code_challenge_method", "S256"), ("code_challenge", challenge), ("scope", SCOPES), ("state", state)];
    format!("https://accounts.spotify.com/authorize?{}", form(&fields))
}

fn wait(listener: &TcpListener, state: &str, stop: &AtomicBool, until: Instant) -> Result<String, String> {
    while Instant::now() < until {
        if stop.load(Ordering::Relaxed) { return Err("Logowanie do Spotify przerwano.".into()); }
        match listener.accept() {
            Ok((stream, _)) => if let Some(result) = answer(stream, state) { return result; },
            Err(error) if error.kind() == ErrorKind::WouldBlock => thread::sleep(Duration::from_millis(100)),
            Err(error) => return Err(error.to_string()),
        }
    }
    Err("Przeglądarka nie wróciła z logowaniem w ciągu trzech minut.".into())
}

/// Nothing for requests that do not belong to this sign-in, such as those for the icon of the page.
fn answer(mut stream: TcpStream, state: &str) -> Option<Result<String, String>> {
    stream.set_nonblocking(false).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(2))).ok()?;
    let mut head = [0; 8192];
    let mut length = 0;
    while !head[..length].windows(2).any(|end| end == b"\r\n") {
        match stream.read(&mut head[length..]) { Ok(count) if count > 0 => length += count, _ => return None }
    }
    let line = String::from_utf8_lossy(&head[..length]);
    let query = line.strip_prefix("GET /callback?").and_then(|rest| rest.split(' ').next()).map(String::from);
    let value = |name: &str| query.as_deref()?.split('&').find_map(|pair| pair.split_once('=').filter(|(key, _)| *key == name).map(|(_, value)| value.to_string()));
    let (status, text, english, result) = if value("state").as_deref() != Some(state) { ("404 Not Found", "MasterHUB X", "", None) }
        else if let Some(code) = value("code") { ("200 OK", "Połączono ze Spotify. Możesz zamknąć tę kartę i wrócić do MasterHUB X.", "Connected to Spotify. You can close this tab.", Some(Ok(code))) }
        else { ("200 OK", "Spotify nie dostał zgody. Możesz zamknąć tę kartę.", "Spotify was not allowed to connect. You can close this tab.", Some(Err("Spotify nie dostał zgody na połączenie.".to_string()))) };
    let page = format!("<!doctype html><meta charset=utf-8><title>MasterHUB X</title><body style=\"margin:20vh auto;max-width:32em;text-align:center;font:18px system-ui;background:#131219;color:#f4f2fa\"><p>{text}</p><p lang=en style=\"color:#a29db3\">{english}</p>");
    let _ = stream.write_all(format!("HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}", page.len()).as_bytes());
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::encoded;

    #[test]
    fn the_proof_key_is_the_one_from_the_standard() {
        // The example of RFC 7636, appendix B.
        assert_eq!(challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
        let page = page_address("abc", "xyz", "s");
        assert!(page.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A43125%2Fcallback&") && page.contains("scope=user-library-read%20user"));
    }

    #[test]
    fn only_the_own_answer_of_the_browser_counts() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let ask = move |path: &'static str| thread::spawn(move || {
            let mut stream = TcpStream::connect(address).unwrap();
            stream.write_all(format!("GET {path} HTTP/1.1\r\nHost: a\r\n\r\n").as_bytes()).unwrap();
            let mut text = String::new();
            let _ = stream.read_to_string(&mut text);
            text
        });
        let hear = |path| { let asked = ask(path); let result = answer(listener.accept().unwrap().0, "s1"); (result, asked.join().unwrap()) };
        assert_eq!(hear("/favicon.ico").0, None);
        assert_eq!(hear("/callback?code=x&state=other").0, None);
        assert!(hear("/callback?error=access_denied&state=s1").0.unwrap().is_err());
        let (result, page) = hear("/callback?code=AQ_b-c&state=s1");
        assert_eq!(result, Some(Ok("AQ_b-c".into())));
        assert!(page.starts_with("HTTP/1.1 200 OK") && page.contains("Połączono"));
    }

    #[test]
    fn waiting_can_be_stopped() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        assert!(wait(&listener, "s", &AtomicBool::new(true), Instant::now() + PATIENCE).unwrap_err().contains("przerwano"));
        assert!(wait(&listener, "s", &AtomicBool::new(false), Instant::now()).unwrap_err().contains("trzech minut"));
        assert_eq!(encoded("a b:/ż"), "a%20b%3A%2F%C5%BC");
    }
}
