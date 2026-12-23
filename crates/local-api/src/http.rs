//! As much of HTTP/1.1 as the API needs: one short request for each connection.

use std::io::{self, Read, Write};
use std::net::TcpStream;
use std::time::{Duration, Instant};

const HEAD_LIMIT: usize = 8 * 1024;
/// No command has a body, but some programs send an empty JSON object.
const BODY_LIMIT: usize = 8 * 1024;
/// For the whole request, so that a slow program does not hold the connection.
const TIME_LIMIT: Duration = Duration::from_secs(5);

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Request {
    pub method: String,
    pub path: String,
    /// Names in small letters.
    headers: Vec<(String, String)>,
}

/// The status of the answer.
pub type Refusal = u16;

impl Request {
    pub fn parse(head: &str) -> Result<Self, Refusal> {
        let mut lines = head.split("\r\n");
        let mut first = lines.next().unwrap_or_default().split(' ');
        let (Some(method), Some(path), Some("HTTP/1.1" | "HTTP/1.0"), None) = (first.next(), first.next(), first.next(), first.next()) else { return Err(400) };
        if method.is_empty() || !path.starts_with('/') { return Err(400); }
        let headers = lines.map(|line| {
            let (name, value) = line.split_once(':').ok_or(400u16)?;
            // Spaces around the name would let two programs read the same request in two ways.
            if name.is_empty() || !name.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_') { return Err(400); }
            Ok((name.to_ascii_lowercase(), value.trim().to_string()))
        }).collect::<Result<_, Refusal>>()?;
        Ok(Self { method: method.into(), path: path.into(), headers })
    }

    pub fn has(&self, name: &str) -> bool { self.headers.iter().any(|(own, _)| own == name) }

    /// `None` also when the header is repeated.
    pub fn header(&self, name: &str) -> Option<&str> {
        let mut found = self.headers.iter().filter(|(own, _)| own == name);
        let (_, value) = found.next()?;
        found.next().is_none().then_some(value)
    }

    fn body_length(&self) -> Result<usize, Refusal> {
        if self.has("transfer-encoding") { return Err(411); }
        if !self.has("content-length") { return Ok(0); }
        let length = self.header("content-length").filter(|text| text.bytes().all(|byte| byte.is_ascii_digit())).and_then(|text| text.parse().ok()).ok_or(400u16)?;
        if length > BODY_LIMIT { Err(413) } else { Ok(length) }
    }
}

/// `Ok(Err(_))` is a request that gets a refusal. Without a request there is nobody to answer.
pub fn read_request(stream: &mut TcpStream) -> io::Result<Result<Request, Refusal>> {
    let end = Instant::now() + TIME_LIMIT;
    let mut read = |buffer: &mut Vec<u8>| -> io::Result<()> {
        let left = end.saturating_duration_since(Instant::now());
        if left.is_zero() { return Err(io::ErrorKind::TimedOut.into()); }
        stream.set_read_timeout(Some(left))?;
        let mut part = [0; 2048];
        match stream.read(&mut part)? {
            0 => Err(io::ErrorKind::UnexpectedEof.into()),
            count => { buffer.extend_from_slice(&part[..count]); Ok(()) }
        }
    };
    let mut buffer = Vec::new();
    let head = loop {
        if let Some(end) = buffer.windows(4).position(|part| part == b"\r\n\r\n") { break end; }
        if buffer.len() > HEAD_LIMIT { return Ok(Err(431)); }
        read(&mut buffer)?;
    };
    let Some(request) = std::str::from_utf8(&buffer[..head]).ok().map(Request::parse) else { return Ok(Err(400)) };
    let checked = request.and_then(|request| request.body_length().map(|length| (request, length)));
    let (request, length) = match checked { Ok(found) => found, Err(refusal) => return Ok(Err(refusal)) };
    // Closing with unread data would take the answer away from the other side.
    while buffer.len() < head + 4 + length { read(&mut buffer)?; }
    Ok(Ok(request))
}

fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK", 202 => "Accepted", 400 => "Bad Request", 401 => "Unauthorized", 403 => "Forbidden", 404 => "Not Found", 405 => "Method Not Allowed", 409 => "Conflict",
        411 => "Length Required", 413 => "Content Too Large", 431 => "Request Header Fields Too Large", _ => "Service Unavailable",
    }
}

pub fn write_answer(stream: &mut TcpStream, status: u16, body: &serde_json::Value) -> io::Result<()> {
    let body = body.to_string();
    // No CORS header on purpose: a web page must never read an answer.
    let sign_in = if status == 401 { "WWW-Authenticate: Bearer\r\n" } else { "" };
    let head = format!("HTTP/1.1 {status} {}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n{sign_in}Connection: close\r\n\r\n", reason(status), body.len());
    stream.set_write_timeout(Some(TIME_LIMIT))?;
    stream.write_all(&[head.as_bytes(), body.as_bytes()].concat())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_request_is_read_with_its_headers() {
        let request = Request::parse("POST /v1/macros/m-1/start HTTP/1.1\r\nHost: 127.0.0.1:41990\r\nAUTHORIZATION:  Bearer x \r\nX-A: 1\r\nX-A: 2").unwrap();
        assert_eq!((request.method.as_str(), request.path.as_str()), ("POST", "/v1/macros/m-1/start"));
        assert_eq!(request.header("authorization"), Some("Bearer x"));
        assert!(request.has("x-a") && request.header("x-a").is_none());
        assert_eq!(request.body_length(), Ok(0));
    }

    #[test]
    fn broken_requests_are_refused() {
        for head in ["", "GET", "GET /v1", "GET /v1 HTTP/2", "GET http://a/v1 HTTP/1.1", "GET /a b HTTP/1.1", "GET / HTTP/1.1\r\nHost : x", "GET / HTTP/1.1\r\n folded: x", "GET / HTTP/1.1\r\nno-colon"] {
            assert_eq!(Request::parse(head), Err(400), "{head}");
        }
        let length = |headers: &str| Request::parse(&format!("POST / HTTP/1.1\r\n{headers}")).unwrap().body_length();
        assert_eq!(length("Content-Length: 2"), Ok(2));
        assert_eq!(length("Content-Length: 9999999"), Err(413));
        for wrong in ["Content-Length: -1", "Content-Length: +1", "Content-Length: 1\r\nContent-Length: 2"] { assert_eq!(length(wrong), Err(400), "{wrong}"); }
        assert_eq!(length("Transfer-Encoding: chunked"), Err(411));
    }
}
