//! Sends HTTP requests with WinHTTP, a part of Windows: those of the user, and those for icons of websites.

use core::ffi::c_void;
use std::time::{Duration, Instant};
use url::Url;
use windows::core::{w, Error, HSTRING, PCWSTR};
use windows::Win32::Networking::WinHttp::{
    WinHttpCloseHandle, WinHttpConnect, WinHttpCrackUrl, WinHttpOpen, WinHttpOpenRequest, WinHttpQueryHeaders, WinHttpQueryOption, WinHttpReadData, WinHttpReceiveResponse, WinHttpSendRequest, WinHttpSetOption, WinHttpSetTimeouts,
    URL_COMPONENTS, WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_DISABLE_AUTHENTICATION, WINHTTP_DISABLE_COOKIES, WINHTTP_FLAG_SECURE, WINHTTP_INTERNET_SCHEME_HTTPS, WINHTTP_OPEN_REQUEST_FLAGS,
    WINHTTP_OPTION_DISABLE_FEATURE, WINHTTP_OPTION_URL, WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_QUERY_LOCATION, WINHTTP_QUERY_RETRY_AFTER, WINHTTP_QUERY_STATUS_CODE,
};

/// For the name of the server, the connection, sending and the answer, in milliseconds.
const TIMES: [i32; 4] = [5_000, 5_000, 5_000, 10_000];
/// A server that sends very slowly must not hold a thread for long.
const READING: Duration = Duration::from_secs(15);

struct Handle(*mut c_void);
impl Handle {
    fn new(handle: *mut c_void) -> Result<Self, String> { if handle.is_null() { Err(failure(&Error::from_thread())) } else { Ok(Self(handle)) } }
}
impl Drop for Handle {
    // SAFETY: the handle comes from WinHTTP and is closed only once.
    fn drop(&mut self) { let _ = unsafe { WinHttpCloseHandle(self.0) }; }
}

/// The address is left out of the messages, because it may contain a secret.
fn failure(error: &Error) -> String {
    match error.code().0 & 0xFFFF {
        12002 => "Serwer nie odpowiedział na czas.".into(),
        12007 => "Nie znaleziono serwera o tym adresie.".into(),
        12029 | 12030 => "Nie udało się połączyć z serwerem.".into(),
        12175 => "Połączenie z serwerem nie jest bezpieczne: jego certyfikat jest nieprawidłowy.".into(),
        code => format!("Nie udało się wysłać żądania HTTP (kod {code})."),
    }
}

fn content_type(body: &str) -> &'static str {
    if body.trim_start().starts_with(['{', '[']) { "Content-Type: application/json" } else { "Content-Type: text/plain; charset=utf-8" }
}

/// The type of the content is added, unless the user has given another one.
fn all_headers(own: &[String], body: &str) -> String {
    let typed = own.iter().any(|header| header.to_ascii_lowercase().starts_with("content-type:"));
    let mut all: Vec<&str> = own.iter().map(String::as_str).collect();
    if !typed && !body.is_empty() { all.push(content_type(body)); }
    all.join("\r\n")
}

/// Only the status of the answer counts.
pub fn send(method: &str, headers: &[String], address: &str, body: &str) -> Result<(), String> { request(method, headers, address, body, 0).map(|_| ()) }

/// The beginning of a file from the internet, at most `limit` bytes.
pub fn read_address(address: &str, limit: usize) -> Result<Vec<u8>, String> { request("GET", &[], address, "", limit).map(|answer| answer.content) }

/// A text from the internet. A letter that is not in UTF-8 is replaced.
pub fn read_text(address: &str, limit: usize) -> Result<String, String> { read_address(address, limit).map(|content| String::from_utf8_lossy(&content).trim_start_matches('\u{feff}').to_string()) }

/// What a server has answered, also when it refuses.
pub struct Answer {
    pub status: u16,
    /// How long the server wants to be left alone, in seconds.
    pub retry_after: Option<u64>,
    pub content: Vec<u8>,
    /// Where the server wants the next request.
    pub location: Option<String>,
    /// The content is longer than the limit, or came too slowly.
    pub cut: bool,
    /// Where the content came from after redirects.
    address: String,
}

/// An error answer of the server is an error here too.
fn request(method: &str, headers: &[String], address: &str, body: &str, limit: usize) -> Result<Answer, String> {
    let answer = exchange(method, headers, address, body, limit)?;
    if (200..300).contains(&answer.status) { Ok(answer) } else { Err(format!("Serwer odpowiedział błędem {}.", answer.status)) }
}

/// Reads at most `limit` bytes of the answer.
pub fn exchange(method: &str, headers: &[String], address: &str, body: &str, limit: usize) -> Result<Answer, String> { exchange_with(method, headers, address, body, limit, TIMES, READING) }

/// For big files, which may take minutes.
pub fn exchange_file(method: &str, headers: &[String], address: &str, body: &str, limit: usize) -> Result<Answer, String> {
    exchange_with(method, headers, address, body, limit, [5_000, 10_000, 30_000, 60_000], Duration::from_secs(300))
}

fn exchange_with(method: &str, headers: &[String], address: &str, body: &str, limit: usize, times: [i32; 4], reading: Duration) -> Result<Answer, String> {
    // The part after `#` is only for browsers.
    let address: Vec<u16> = address.split('#').next().unwrap_or_default().encode_utf16().collect();
    let mut parts = URL_COMPONENTS { dwStructSize: size_of::<URL_COMPONENTS>() as u32, dwHostNameLength: u32::MAX, dwUrlPathLength: u32::MAX, dwExtraInfoLength: u32::MAX, ..Default::default() };
    let method = HSTRING::from(method);
    let headers: Vec<u16> = all_headers(headers, body).encode_utf16().collect();
    let length = u32::try_from(body.len()).map_err(|_| "Treść żądania jest za długa.")?;
    // SAFETY: all buffers outlive the calls that use them, and WinHTTP gives parts that lie inside `address`.
    unsafe {
        WinHttpCrackUrl(&address, 0, &mut parts).map_err(|error| failure(&error))?;
        let text = |start: windows::core::PWSTR, length: u32| if start.is_null() { HSTRING::new() } else { HSTRING::from_wide(std::slice::from_raw_parts(start.0, length as usize)) };
        let host = text(parts.lpszHostName, parts.dwHostNameLength);
        let path = HSTRING::from(format!("{}{}", text(parts.lpszUrlPath, parts.dwUrlPathLength), text(parts.lpszExtraInfo, parts.dwExtraInfoLength)));
        let secure = if parts.nScheme == WINHTTP_INTERNET_SCHEME_HTTPS { WINHTTP_FLAG_SECURE } else { WINHTTP_OPEN_REQUEST_FLAGS(0) };

        let session = Handle::new(WinHttpOpen(w!("MasterHUB-X"), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, PCWSTR::null(), PCWSTR::null(), 0))?;
        WinHttpSetTimeouts(session.0, times[0], times[1], times[2], times[3]).map_err(|error| failure(&error))?;
        let connection = Handle::new(WinHttpConnect(session.0, &host, parts.nPort, 0))?;
        let request = Handle::new(WinHttpOpenRequest(connection.0, &method, &path, PCWSTR::null(), PCWSTR::null(), std::ptr::null(), secure))?;
        // Otherwise Windows could sign in to a server in the local network with the account of the user.
        let disabled = (WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_AUTHENTICATION).to_ne_bytes();
        WinHttpSetOption(Some(request.0), WINHTTP_OPTION_DISABLE_FEATURE, Some(&disabled)).map_err(|error| failure(&error))?;

        let (headers, content) = ((!headers.is_empty()).then_some(&headers[..]), (!body.is_empty()).then_some(body.as_ptr().cast()));
        WinHttpSendRequest(request.0, headers, content, length, length, 0).map_err(|error| failure(&error))?;
        WinHttpReceiveResponse(request.0, std::ptr::null_mut()).map_err(|error| failure(&error))?;
        let (mut status, mut size) = (0u32, 4u32);
        WinHttpQueryHeaders(request.0, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, PCWSTR::null(), Some((&raw mut status).cast()), &mut size, std::ptr::null_mut()).map_err(|error| failure(&error))?;
        let (mut pause, mut size) = (0u32, 4u32);
        let known = WinHttpQueryHeaders(request.0, WINHTTP_QUERY_RETRY_AFTER | WINHTTP_QUERY_FLAG_NUMBER, PCWSTR::null(), Some((&raw mut pause).cast()), &mut size, std::ptr::null_mut()).is_ok();

        let mut letters = [0u16; 4096];
        let mut size = size_of_val(&letters) as u32;
        let known_place = WinHttpQueryHeaders(request.0, WINHTTP_QUERY_LOCATION, PCWSTR::null(), Some(letters.as_mut_ptr().cast()), &mut size, std::ptr::null_mut()).is_ok();
        let location = known_place.then(|| String::from_utf16_lossy(&letters[..size as usize / 2]));

        let mut answer = Answer { status: status as u16, retry_after: known.then_some(pause.into()), content: Vec::new(), location, cut: false, address: String::new() };
        if limit == 0 { return Ok(answer); }
        let mut part = vec![0u8; 16 * 1024];
        let started = Instant::now();
        let mut whole = false;
        // One byte more than the limit tells that there is more.
        while answer.content.len() <= limit && started.elapsed() < reading {
            let mut read = 0;
            WinHttpReadData(request.0, part.as_mut_ptr().cast(), part.len() as u32, &mut read).map_err(|error| failure(&error))?;
            whole = read == 0;
            if whole { break; }
            answer.content.extend_from_slice(&part[..read as usize]);
        }
        answer.cut = !whole;
        answer.content.truncate(limit);
        let mut letters = [0u16; 2048];
        let mut size = size_of_val(&letters) as u32;
        WinHttpQueryOption(request.0, WINHTTP_OPTION_URL, Some(letters.as_mut_ptr().cast()), &mut size).map_err(|error| failure(&error))?;
        answer.address = String::from_utf16_lossy(&letters[..size as usize / 2]).trim_end_matches('\0').to_string();
        Ok(answer)
    }
}

const PAGE_LIMIT: usize = 512 * 1024;
const ICON_LIMIT: usize = 1024 * 1024;
/// How many of the icons of a page are tried.
const ICON_TRIES: usize = 3;

/// The icon file of a website, as the site gives it. `None` when it has none, and an error when the site cannot be reached.
/// Only the home page is asked: reading a full address could start something, for example a webhook.
pub fn site_icon(address: &str) -> Result<Option<Vec<u8>>, String> {
    let home = Url::parse(address).ok().filter(|url| matches!(url.scheme(), "http" | "https") && url.host().is_some() && url.username().is_empty()).and_then(|url| url.join("/").ok()).ok_or("Nieprawidłowy adres strony.")?;
    let page = request("GET", &[], home.as_str(), "", PAGE_LIMIT);
    let (base, mut found) = match &page {
        Ok(page) => { let base = Url::parse(&page.address).unwrap_or(home.clone()); let found = icon_links(&String::from_utf8_lossy(&page.content), &base); (base, found) }
        Err(_) => (home.clone(), Vec::new()),
    };
    found.truncate(ICON_TRIES);
    found.extend(base.join("/favicon.ico"));
    let icon = found.iter().find_map(|url| request("GET", &[], url.as_str(), "", ICON_LIMIT).ok().map(|answer| answer.content).filter(|content| is_picture(content)));
    // A site that refuses its page to programs may still give the icon.
    match (icon, page) { (Some(icon), _) => Ok(Some(icon)), (None, Ok(_)) => Ok(None), (None, Err(error)) => Err(error) }
}

/// Some servers answer with a page instead of an error.
fn is_picture(content: &[u8]) -> bool {
    let known: [&[u8]; 6] = [b"\x89PNG", b"\0\0\x01\0", b"GIF8", b"\xFF\xD8\xFF", b"RIFF", b"BM"];
    known.iter().any(|start| content.starts_with(start)) || is_svg(content)
}

fn is_svg(content: &[u8]) -> bool {
    let start = String::from_utf8_lossy(&content[..content.len().min(1024)]).to_ascii_lowercase();
    start.contains("<svg") && !start.contains("<html")
}

/// Icons from the head of a page, the best first.
fn icon_links(page: &str, base: &Url) -> Vec<Url> {
    // Only ASCII letters change, so the places stay the same.
    let lower = page.to_ascii_lowercase();
    let mut found: Vec<(u32, Url)> = lower.match_indices("<link").filter_map(|(start, _)| {
        let end = start + lower[start..].find('>')?;
        let tag = attributes(&page[start + 5..end]);
        let value = |name: &str| tag.iter().find(|(key, _)| key == name).map(|(_, value)| value.as_str());
        let rel = value("rel")?.to_ascii_lowercase();
        let touch = rel.split_whitespace().any(|word| word.starts_with("apple-touch-icon"));
        if !touch && !rel.split_whitespace().any(|word| word == "icon") { return None; }
        let url = base.join(&value("href")?.replace("&amp;", "&")).ok().filter(|url| matches!(url.scheme(), "http" | "https"))?;
        let size = value("sizes").and_then(|sizes| sizes.to_ascii_lowercase().split_whitespace().filter_map(|size| size.split('x').next()?.parse::<u32>().ok()).max());
        // A drawing is sharp in every size.
        let size = if url.path().ends_with(".svg") { 192 } else { size.unwrap_or(if touch { 180 } else { 32 }) };
        // The screen of a key is small, so a very big picture only takes longer.
        Some((if size > 256 { 100 } else { size }, url))
    }).collect();
    found.sort_by_key(|(size, _)| std::cmp::Reverse(*size));
    found.dedup_by(|a, b| a.1 == b.1);
    found.into_iter().map(|(_, url)| url).collect()
}

/// Names in lower case and values of one HTML tag.
fn attributes(tag: &str) -> Vec<(String, String)> {
    let mut found = Vec::new();
    let mut rest = tag;
    loop {
        rest = rest.trim_start_matches(|letter: char| letter.is_whitespace() || letter == '/' || letter == '=');
        let Some(end) = rest.find(|letter: char| letter.is_whitespace() || letter == '=' ) else { return found };
        let name = rest[..end].to_ascii_lowercase();
        rest = rest[end..].trim_start();
        let Some(value) = rest.strip_prefix('=') else { continue };
        let value = value.trim_start();
        let (value, left) = match value.chars().next() {
            Some(quote @ ('"' | '\'')) => value[1..].split_once(quote).unwrap_or((&value[1..], "")),
            _ => value.split_at(value.find(char::is_whitespace).unwrap_or(value.len())),
        };
        found.push((name, value.trim().to_string()));
        rest = left;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread;

    /// Answers once and gives back what it got.
    fn serve(answer: &'static str) -> (u16, thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        (port, thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let (mut got, mut part) = (String::new(), [0; 4096]);
            loop {
                let count = stream.read(&mut part).unwrap();
                got.push_str(std::str::from_utf8(&part[..count]).unwrap());
                let Some((head, body)) = got.split_once("\r\n\r\n") else { continue };
                let length = head.lines().find_map(|line| line.to_lowercase().strip_prefix("content-length: ").and_then(|text| text.parse().ok())).unwrap_or(0);
                if count == 0 || body.len() >= length { break; }
            }
            stream.write_all(format!("HTTP/1.1 {answer}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes()).unwrap();
            got
        }))
    }

    #[test]
    fn a_request_arrives_with_its_content() {
        let (port, server) = serve("204 No Content");
        assert_eq!(send("POST", &["X-Key: 7".into()], &format!("http://127.0.0.1:{port}/hook/a?b=1&c=2#part"), r#"{"text":"zażółć"}"#), Ok(()));
        let got = server.join().unwrap();
        assert!(got.starts_with("POST /hook/a?b=1&c=2 HTTP/1.1\r\n") && got.contains("Content-Type: application/json\r\n") && got.ends_with("\r\n\r\n{\"text\":\"zażółć\"}"), "{got}");
        assert!(!got.to_lowercase().contains("authorization") && !got.contains("Origin"));
    }

    #[test]
    fn icons_are_found_in_a_page() {
        let page = r#"<html><LINK rel="stylesheet" href="/a.css"><link rel="shortcut icon" href="/small.ico"><link rel=icon sizes="16x16 192x192" href=big.png?a=1&amp;b=2>
            <link href='//cdn.example/touch.png' rel='apple-touch-icon' /><link rel="mask-icon" href="/mask.svg"><link rel="icon" href="data:image/png;base64,AA"><p>zażółć"#;
        let links: Vec<String> = icon_links(page, &Url::parse("https://example.com/pl/").unwrap()).into_iter().map(String::from).collect();
        assert_eq!(links, ["https://example.com/pl/big.png?a=1&b=2", "https://cdn.example/touch.png", "https://example.com/small.ico"]);
        assert!(icon_links("<link", &Url::parse("https://example.com").unwrap()).is_empty());
        assert!(is_picture(b"\x89PNG1234") && is_picture(b"<?xml version='1.0'?><svg>") && !is_picture(b"<!doctype html><html><svg>") && !is_picture(b""));
    }

    /// Answers every request by its path and remembers the paths.
    fn site(answers: &'static [(&'static str, &'static str, &'static [u8])], count: usize) -> (u16, thread::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        (port, thread::spawn(move || (0..count).map(|_| {
            let (mut stream, _) = listener.accept().unwrap();
            let mut part = [0; 4096];
            let length = stream.read(&mut part).unwrap();
            let path = String::from_utf8_lossy(&part[..length]).split(' ').nth(1).unwrap().to_string();
            let (head, body) = answers.iter().find(|(known, _, _)| *known == path).map_or(("404 Not Found", &b""[..]), |(_, head, body)| (*head, *body));
            stream.write_all(format!("HTTP/1.1 {head}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()).as_bytes()).unwrap();
            stream.write_all(body).unwrap();
            path
        }).collect()))
    }

    #[test]
    fn a_site_is_asked_only_for_its_home_page_and_icon() {
        let (port, server) = site(&[("/", "302 Found\r\nLocation: /pl/", b""), ("/pl/", "200 OK", b"<link rel=icon href=i.png>"), ("/pl/i.png", "200 OK", b"\x89PNGabc")], 3);
        assert_eq!(site_icon(&format!("http://127.0.0.1:{port}/hook/restart?now=1")), Ok(Some(b"\x89PNGabc".to_vec())));
        assert_eq!(server.join().unwrap(), ["/", "/pl/", "/pl/i.png"]);
        let (port, server) = site(&[("/", "200 OK", b"<html>"), ("/favicon.ico", "200 OK", b"<html>")], 2);
        assert_eq!(site_icon(&format!("http://127.0.0.1:{port}")), Ok(None));
        assert_eq!(server.join().unwrap(), ["/", "/favicon.ico"]);
        assert!(site_icon("file:///C:/x").is_err() && site_icon("https://user@example.com").is_err());
    }

    #[test]
    fn problems_are_told_without_the_address() {
        let (port, server) = serve("404 Not Found");
        assert_eq!(send("GET", &[], &format!("http://127.0.0.1:{port}"), ""), Err("Serwer odpowiedział błędem 404.".into()));
        assert!(server.join().unwrap().starts_with("GET / HTTP/1.1\r\n"));
        let closed = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        assert_eq!(send("GET", &[], &format!("http://127.0.0.1:{closed}/secret"), ""), Err("Nie udało się połączyć z serwerem.".into()));
        assert!(!send("GET", &[], "http://", "").unwrap_err().is_empty());
    }
}
