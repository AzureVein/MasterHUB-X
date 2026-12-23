//! Processor temperature. Windows gives it only to drivers, so it comes from LibreHardwareMonitor
//! (Options > Remote Web Server > Run), when the user has it running on this computer.

use serde_json::Value;
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::time::{Duration, Instant};

const PORT: u16 = 8085;
const TIMEOUT: Duration = Duration::from_millis(200);
/// How long to wait before looking for the program again.
const RETRY: Duration = Duration::from_secs(10);
/// The full tree of a large computer has about 200 kB.
const SIZE_LIMIT: u64 = 4_000_000;

#[derive(Default)]
pub struct Monitor {
    retry_at: Option<Instant>,
}

impl Monitor {
    pub fn cpu_temperature(&mut self, now: Instant) -> Option<f64> {
        if self.retry_at.is_some_and(|at| now < at) { return None; }
        let temperature = fetch(PORT).and_then(|text| parse(&text));
        self.retry_at = temperature.is_none().then(|| now + RETRY);
        temperature
    }
}

fn fetch(port: u16) -> Option<String> {
    let mut stream = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, port)), TIMEOUT).ok()?;
    stream.set_read_timeout(Some(TIMEOUT)).ok()?;
    stream.set_write_timeout(Some(TIMEOUT)).ok()?;
    // Version 1.0, so the answer comes in one piece. The program needs the encoding header.
    let request = format!("GET /data.json HTTP/1.0\r\nHost: localhost:{port}\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n");
    stream.write_all(request.as_bytes()).ok()?;
    let mut answer = Vec::new();
    stream.take(SIZE_LIMIT).read_to_end(&mut answer).ok()?;
    let answer = String::from_utf8_lossy(&answer);
    let (head, body) = answer.split_once("\r\n\r\n")?;
    head.lines().next()?.contains(" 200").then(|| body.to_string())
}

fn parse(text: &str) -> Option<f64> {
    let mut found = Vec::new();
    collect(&serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?, &mut found);
    // One value for the whole processor is better than one core.
    found.iter().find(|(name, _)| name.contains("Package") || name.contains("Tctl")).map(|(_, value)| *value)
        .or_else(|| found.iter().map(|(_, value)| *value).reduce(f64::max))
}

fn collect(node: &Value, found: &mut Vec<(String, f64)>) {
    let text = |key: &str| node[key].as_str().unwrap_or_default();
    let is_cpu = ["/intelcpu/", "/amdcpu/"].iter().any(|start| text("SensorId").starts_with(start));
    if is_cpu && text("Type") == "Temperature" && !text("Text").contains("Distance") {
        // `63,5 °C`, with the decimal separator of the system.
        let number: String = text("Value").chars().take_while(|c| !c.is_whitespace()).map(|c| if c == ',' { '.' } else { c }).collect();
        if let Ok(value) = number.parse() { if text("Value").ends_with("°C") { found.push((text("Text").to_string(), value)); } }
    }
    for child in node["Children"].as_array().into_iter().flatten() { collect(child, found); }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    const TREE: &str = r#"{"Text":"Sensor","Value":"Value","Children":[{"Text":"PC","Value":"","Children":[
        {"Text":"CPU","Value":"","Children":[
            {"Text":"Core #1","Value":"71,0 °C","SensorId":"/intelcpu/0/temperature/0","Type":"Temperature","Children":[]},
            {"Text":"Core #1 Distance to TjMax","Value":"99,0 °C","SensorId":"/intelcpu/0/temperature/9","Type":"Temperature","Children":[]},
            {"Text":"CPU Package","Value":"63,5 °C","SensorId":"/intelcpu/0/temperature/1","Type":"Temperature","Children":[]},
            {"Text":"CPU Package","Value":"45,1 W","SensorId":"/intelcpu/0/power/0","Type":"Power","Children":[]}]},
        {"Text":"GPU","Value":"","Children":[{"Text":"GPU Core","Value":"80.0 °C","SensorId":"/gpu-nvidia/0/temperature/0","Type":"Temperature","Children":[]}]}]}]}"#;

    #[test]
    fn the_whole_processor_is_preferred_to_a_core() {
        assert_eq!(parse(TREE), Some(63.5));
        assert_eq!(parse(&TREE.replace("CPU Package", "Average").replace("63,5", "60.5")), Some(71.0));
        assert_eq!(parse(&TREE.replace("/intelcpu/", "/lpc/")), None);
        assert_eq!(parse("<html>"), None);
    }

    #[test]
    fn the_answer_is_read_from_a_local_server() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            // Closing with a part of the request unread would reset the connection.
            let (mut request, mut byte) = (Vec::new(), [0]);
            while !request.ends_with(b"\r\n\r\n") {
                stream.read_exact(&mut byte).unwrap();
                request.push(byte[0]);
            }
            assert!(request.starts_with(b"GET /data.json HTTP/1.0\r\n"));
            write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{TREE}").unwrap();
        });
        assert_eq!(fetch(port).and_then(|text| parse(&text)), Some(63.5));
        server.join().unwrap();
    }

    #[test]
    fn a_missing_program_is_not_asked_every_second() {
        let start = Instant::now();
        let mut monitor = Monitor { retry_at: Some(start + RETRY) };
        assert_eq!(monitor.cpu_temperature(start), None);
        assert_eq!(monitor.retry_at, Some(start + RETRY));
    }
}
