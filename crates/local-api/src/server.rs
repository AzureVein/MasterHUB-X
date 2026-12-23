use crate::http::{read_request, write_answer};
use crate::routes::{answer, refuse, Host};
use std::io;
use std::net::{Ipv4Addr, Shutdown, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::Duration;

const CONNECTIONS: usize = 16;

/// Listens until it is dropped.
pub struct Server {
    port: u16,
    stopped: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Server {
    /// Port 0 lets the system choose a free one.
    pub fn start(port: u16, token: String, host: Arc<dyn Host>) -> io::Result<Self> {
        // Never another address, so the network does not reach it.
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port))?;
        let port = listener.local_addr()?.port();
        let stopped = Arc::new(AtomicBool::new(false));
        let thread = { let stopped = stopped.clone(); thread::spawn(move || listen(&listener, port, &token.into(), &host, &stopped)) };
        Ok(Self { port, stopped, thread: Some(thread) })
    }

    pub fn port(&self) -> u16 { self.port }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stopped.store(true, Ordering::SeqCst);
        // Wakes the thread, which waits for a connection. The port is free once it has ended.
        let woken = TcpStream::connect_timeout(&(Ipv4Addr::LOCALHOST, self.port).into(), Duration::from_secs(1)).is_ok();
        if let Some(thread) = self.thread.take().filter(|_| woken) { let _ = thread.join(); }
    }
}

fn listen(listener: &TcpListener, port: u16, token: &Arc<str>, host: &Arc<dyn Host>, stopped: &Arc<AtomicBool>) {
    let open = Arc::new(AtomicUsize::new(0));
    for stream in listener.incoming() {
        if stopped.load(Ordering::SeqCst) { return; }
        let Ok(mut stream) = stream else { thread::sleep(Duration::from_millis(50)); continue };
        if open.load(Ordering::SeqCst) >= CONNECTIONS {
            let (status, body) = refuse(503);
            let _ = write_answer(&mut stream, status, &body);
            continue;
        }
        let place = Place::take(&open);
        let (token, host, stopped) = (token.clone(), host.clone(), stopped.clone());
        thread::spawn(move || {
            let _place = place;
            if let Err(error) = serve(stream, port, &token, &*host, &stopped) { eprintln!("[API] {error}"); }
        });
    }
}

/// Counts an open connection until it ends in any way.
struct Place(Arc<AtomicUsize>);
impl Place {
    fn take(open: &Arc<AtomicUsize>) -> Self { open.fetch_add(1, Ordering::SeqCst); Self(open.clone()) }
}
impl Drop for Place {
    fn drop(&mut self) { self.0.fetch_sub(1, Ordering::SeqCst); }
}

fn serve(mut stream: TcpStream, port: u16, token: &str, host: &dyn Host, stopped: &AtomicBool) -> io::Result<()> {
    let request = read_request(&mut stream)?;
    // Turned off, or with a new token, while the request was on its way.
    if stopped.load(Ordering::SeqCst) { return Ok(()); }
    let (status, body) = match request {
        Ok(request) => answer(&request, port, token, host),
        Err(status) => refuse(status),
    };
    write_answer(&mut stream, status, &body)?;
    stream.shutdown(Shutdown::Write)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::routes::tests::{Fake, TOKEN};
    use std::io::{Read, Write};

    fn server() -> (Server, Arc<Fake>) {
        let host = Arc::new(Fake::default());
        (Server::start(0, TOKEN.into(), host.clone()).unwrap(), host)
    }
    fn send(port: u16, text: &str) -> String {
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        stream.write_all(text.as_bytes()).unwrap();
        let mut answer = String::new();
        let _ = stream.read_to_string(&mut answer);
        answer
    }

    #[test]
    fn a_program_starts_a_macro_through_the_socket() {
        let (server, host) = server();
        let port = server.port();
        let answer = send(port, &format!("POST /v1/macros/m1/start HTTP/1.1\r\nHost: localhost:{port}\r\nAuthorization: Bearer {TOKEN}\r\nContent-Length: 2\r\n\r\n{{}}"));
        assert!(answer.starts_with("HTTP/1.1 202 Accepted\r\n") && answer.ends_with("\r\n\r\n{\"started\":true}"), "{answer}");
        assert!(!answer.to_lowercase().contains("access-control"));
        let refused = send(port, &format!("GET /v1/status HTTP/1.1\r\nHost: localhost:{port}\r\n\r\n"));
        assert!(refused.starts_with("HTTP/1.1 401 "), "{refused}");
        assert!(send(port, "nonsense\r\n\r\n").starts_with("HTTP/1.1 400 "));
        assert_eq!(*host.0.lock().unwrap(), ["start m1"]);
    }

    #[test]
    fn a_stopped_server_frees_its_port() {
        let (server, host) = server();
        let port = server.port();
        // It is still sending when the server stops.
        let mut late = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        late.write_all(b"POST /v1/macros/m1/start HTTP/1.1\r\n").unwrap();
        thread::sleep(Duration::from_millis(50));
        drop(server);
        let _ = late.write_all(format!("Host: localhost:{port}\r\nAuthorization: Bearer {TOKEN}\r\n\r\n").as_bytes());
        let mut answer = String::new();
        let _ = late.read_to_string(&mut answer);
        assert!(answer.is_empty() && host.0.lock().unwrap().is_empty());
        let again = Server::start(port, TOKEN.into(), host.clone()).unwrap();
        assert!(Server::start(port, TOKEN.into(), host).is_err());
        assert_eq!(again.port(), port);
    }

    #[test]
    fn too_many_connections_are_refused() {
        let (server, _) = server();
        let waiting: Vec<_> = (0..CONNECTIONS).map(|_| TcpStream::connect((Ipv4Addr::LOCALHOST, server.port())).unwrap()).collect();
        let mut one_more = TcpStream::connect((Ipv4Addr::LOCALHOST, server.port())).unwrap();
        let mut answer = String::new();
        let _ = one_more.read_to_string(&mut answer);
        assert!(answer.starts_with("HTTP/1.1 503 "), "{answer}");
        drop(waiting);
    }
}
