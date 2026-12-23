//! Sends one HTTP request with WinHTTP, a part of Windows. The answer is not read: only its status counts.

use core::ffi::c_void;
use windows::core::{w, Error, HSTRING, PCWSTR};
use windows::Win32::Networking::WinHttp::{
    WinHttpCloseHandle, WinHttpConnect, WinHttpCrackUrl, WinHttpOpen, WinHttpOpenRequest, WinHttpQueryHeaders, WinHttpReceiveResponse, WinHttpSendRequest, WinHttpSetOption, WinHttpSetTimeouts,
    URL_COMPONENTS, WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_DISABLE_AUTHENTICATION, WINHTTP_DISABLE_COOKIES, WINHTTP_FLAG_SECURE, WINHTTP_INTERNET_SCHEME_HTTPS, WINHTTP_OPEN_REQUEST_FLAGS,
    WINHTTP_OPTION_DISABLE_FEATURE, WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_QUERY_STATUS_CODE,
};

/// For the name of the server, the connection, sending and the answer, in milliseconds.
const TIMES: [i32; 4] = [5_000, 5_000, 5_000, 10_000];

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

pub fn send(method: &str, address: &str, body: &str) -> Result<(), String> {
    // The part after `#` is only for browsers.
    let address: Vec<u16> = address.split('#').next().unwrap_or_default().encode_utf16().collect();
    let mut parts = URL_COMPONENTS { dwStructSize: size_of::<URL_COMPONENTS>() as u32, dwHostNameLength: u32::MAX, dwUrlPathLength: u32::MAX, dwExtraInfoLength: u32::MAX, ..Default::default() };
    let method = HSTRING::from(method);
    let headers: Vec<u16> = content_type(body).encode_utf16().collect();
    let length = u32::try_from(body.len()).map_err(|_| "Treść żądania jest za długa.")?;
    // SAFETY: all buffers outlive the calls that use them, and WinHTTP gives parts that lie inside `address`.
    unsafe {
        WinHttpCrackUrl(&address, 0, &mut parts).map_err(|error| failure(&error))?;
        let text = |start: windows::core::PWSTR, length: u32| if start.is_null() { HSTRING::new() } else { HSTRING::from_wide(std::slice::from_raw_parts(start.0, length as usize)) };
        let host = text(parts.lpszHostName, parts.dwHostNameLength);
        let path = HSTRING::from(format!("{}{}", text(parts.lpszUrlPath, parts.dwUrlPathLength), text(parts.lpszExtraInfo, parts.dwExtraInfoLength)));
        let secure = if parts.nScheme == WINHTTP_INTERNET_SCHEME_HTTPS { WINHTTP_FLAG_SECURE } else { WINHTTP_OPEN_REQUEST_FLAGS(0) };

        let session = Handle::new(WinHttpOpen(w!("MasterHUB-X"), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, PCWSTR::null(), PCWSTR::null(), 0))?;
        WinHttpSetTimeouts(session.0, TIMES[0], TIMES[1], TIMES[2], TIMES[3]).map_err(|error| failure(&error))?;
        let connection = Handle::new(WinHttpConnect(session.0, &host, parts.nPort, 0))?;
        let request = Handle::new(WinHttpOpenRequest(connection.0, &method, &path, PCWSTR::null(), PCWSTR::null(), std::ptr::null(), secure))?;
        // Otherwise Windows could sign in to a server in the local network with the account of the user.
        let disabled = (WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_AUTHENTICATION).to_ne_bytes();
        WinHttpSetOption(Some(request.0), WINHTTP_OPTION_DISABLE_FEATURE, Some(&disabled)).map_err(|error| failure(&error))?;

        let (headers, content) = if body.is_empty() { (None, None) } else { (Some(&headers[..]), Some(body.as_ptr().cast())) };
        WinHttpSendRequest(request.0, headers, content, length, length, 0).map_err(|error| failure(&error))?;
        WinHttpReceiveResponse(request.0, std::ptr::null_mut()).map_err(|error| failure(&error))?;
        let (mut status, mut size) = (0u32, 4u32);
        WinHttpQueryHeaders(request.0, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, PCWSTR::null(), Some((&raw mut status).cast()), &mut size, std::ptr::null_mut()).map_err(|error| failure(&error))?;
        if (200..300).contains(&status) { Ok(()) } else { Err(format!("Serwer odpowiedział błędem {status}.")) }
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
        assert_eq!(send("POST", &format!("http://127.0.0.1:{port}/hook/a?b=1&c=2#part"), r#"{"text":"zażółć"}"#), Ok(()));
        let got = server.join().unwrap();
        assert!(got.starts_with("POST /hook/a?b=1&c=2 HTTP/1.1\r\n") && got.contains("Content-Type: application/json\r\n") && got.ends_with("\r\n\r\n{\"text\":\"zażółć\"}"), "{got}");
        assert!(!got.to_lowercase().contains("authorization") && !got.contains("Origin"));
    }

    #[test]
    fn problems_are_told_without_the_address() {
        let (port, server) = serve("404 Not Found");
        assert_eq!(send("GET", &format!("http://127.0.0.1:{port}"), ""), Err("Serwer odpowiedział błędem 404.".into()));
        assert!(server.join().unwrap().starts_with("GET / HTTP/1.1\r\n"));
        let closed = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        assert_eq!(send("GET", &format!("http://127.0.0.1:{closed}/secret"), ""), Err("Nie udało się połączyć z serwerem.".into()));
        assert!(!send("GET", "http://", "").unwrap_err().is_empty());
    }
}
