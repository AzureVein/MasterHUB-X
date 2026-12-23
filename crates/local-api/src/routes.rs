//! Who may ask, and what for.

use crate::http::Request;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// A macro or a profile. The names are for people, the ids for programs.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Named {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StartError {
    /// The macro cannot start, for example it has no steps.
    NotReady,
    /// The application does not answer.
    Unavailable,
}

/// The application behind the API.
pub trait Host: Send + Sync + 'static {
    fn version(&self) -> String;
    fn macros(&self) -> Vec<Named>;
    /// Ids.
    fn running_macros(&self) -> Vec<String>;
    fn profiles(&self) -> Vec<Named>;
    fn active_profile(&self) -> String;
    /// `false` when the macro was already running. It then runs on.
    fn start_macro(&self, id: &str) -> Result<bool, StartError>;
    fn stop_macro(&self, id: &str);
    fn activate_profile(&self, id: &str) -> Result<(), StartError>;
}

pub type Answer = (u16, Value);

pub fn refuse(status: u16) -> Answer {
    let (code, message) = match status {
        401 => ("unauthorized", "Send the token in the header: Authorization: Bearer <token>."),
        403 => ("forbidden", "Web pages and other addresses are not allowed."),
        404 => ("not_found", "There is no such address, macro or profile."),
        405 => ("method_not_allowed", "Use GET to read and POST to start something."),
        409 => ("not_ready", "The macro cannot start. Check it in MasterHUB X."),
        411 => ("length_required", "Send the body with Content-Length."),
        413 | 431 => ("too_large", "The request is too large."),
        503 => ("unavailable", "MasterHUB X is busy. Try again."),
        _ => ("bad_request", "This is not a correct request."),
    };
    (status, json!({ "error": { "code": code, "message": message } }))
}

/// Takes the same time for every wrong token, so the answers do not help to guess it.
fn same(given: &str, token: &str) -> bool {
    given.len() == token.len() && given.bytes().zip(token.bytes()).fold(0, |all, (a, b)| all | (a ^ b)) == 0
}

/// Which refusal this request gets before anything else is looked at.
fn check(request: &Request, port: u16, token: &str) -> Result<(), u16> {
    // A page can give its own domain the address 127.0.0.1, but the header keeps the name of the domain.
    let local = request.header("host").is_some_and(|host| host == format!("127.0.0.1:{port}") || host.eq_ignore_ascii_case(&format!("localhost:{port}")));
    // Browsers add at least one of these to the requests of a page, and other programs do not.
    let page = ["origin", "sec-fetch-site", "sec-fetch-mode"].iter().any(|name| request.has(name));
    if !local || page { return Err(403); }
    let given = request.header("authorization").and_then(|value| value.split_once(' ')).filter(|(scheme, _)| scheme.eq_ignore_ascii_case("bearer")).map(|(_, given)| given.trim());
    if token.is_empty() || !given.is_some_and(|given| same(given, token)) { return Err(401); }
    Ok(())
}

pub fn answer(request: &Request, port: u16, token: &str, host: &dyn Host) -> Answer {
    if let Err(status) = check(request, port, token) { return refuse(status); }
    let known = |items: Vec<Named>, id: &str| items.iter().any(|item| item.id == id);
    let failed = |error| refuse(match error { StartError::NotReady => 409, StartError::Unavailable => 503 });
    let parts: Vec<&str> = request.path.trim_start_matches('/').split('/').collect();
    let (get, post) = (request.method == "GET", request.method == "POST");
    match parts[..] {
        ["v1", "status"] if get => (200, json!({ "name": "MasterHUB X", "version": host.version(), "activeProfile": host.active_profile(), "runningMacros": host.running_macros() })),
        ["v1", "macros"] if get => {
            let running = host.running_macros();
            (200, json!({ "macros": host.macros().into_iter().map(|Named { id, name }| json!({ "running": running.contains(&id), "id": id, "name": name })).collect::<Vec<_>>() }))
        }
        ["v1", "profiles"] if get => {
            let active = host.active_profile();
            (200, json!({ "profiles": host.profiles().into_iter().map(|Named { id, name }| json!({ "active": id == active, "id": id, "name": name })).collect::<Vec<_>>() }))
        }
        ["v1", "status" | "macros" | "profiles"] => refuse(405),
        ["v1", "macros", _, "start" | "stop"] | ["v1", "profiles", _, "activate"] if !post => refuse(405),
        ["v1", "macros", id, "start" | "stop"] if !known(host.macros(), id) => refuse(404),
        ["v1", "macros", id, "start"] => host.start_macro(id).map_or_else(failed, |started| (202, json!({ "started": started }))),
        ["v1", "macros", id, "stop"] => { host.stop_macro(id); (202, json!({})) }
        ["v1", "profiles", id, "activate"] if known(host.profiles(), id) => host.activate_profile(id).map_or_else(failed, |()| (202, json!({}))),
        _ => refuse(404),
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::sync::Mutex;

    pub const TOKEN: &str = "0123456789abcdef";
    #[derive(Default)]
    pub struct Fake(pub Mutex<Vec<String>>);

    fn named(id: &str) -> Named { Named { id: id.into(), name: id.to_uppercase() } }

    impl Host for Fake {
        fn version(&self) -> String { "1.2.3".into() }
        fn macros(&self) -> Vec<Named> { ["m1", "m2", "empty"].map(named).into() }
        fn running_macros(&self) -> Vec<String> { vec!["m2".into()] }
        fn profiles(&self) -> Vec<Named> { ["p1", "p2"].map(named).into() }
        fn active_profile(&self) -> String { "p1".into() }
        fn start_macro(&self, id: &str) -> Result<bool, StartError> {
            if id == "empty" { return Err(StartError::NotReady); }
            self.0.lock().unwrap().push(format!("start {id}"));
            Ok(id != "m2")
        }
        fn stop_macro(&self, id: &str) { self.0.lock().unwrap().push(format!("stop {id}")); }
        fn activate_profile(&self, id: &str) -> Result<(), StartError> { self.0.lock().unwrap().push(format!("profile {id}")); Ok(()) }
    }

    fn ask(line: &str, headers: &str) -> (u16, Value, Vec<String>) {
        let host = Fake::default();
        let request = Request::parse(&format!("{line} HTTP/1.1\r\n{headers}")).unwrap();
        let (status, body) = answer(&request, 41990, TOKEN, &host);
        (status, body, host.0.into_inner().unwrap())
    }
    fn allowed(line: &str) -> (u16, Value, Vec<String>) { ask(line, &format!("Host: 127.0.0.1:41990\r\nAuthorization: Bearer {TOKEN}")) }

    #[test]
    fn configured_things_can_be_read_and_started() {
        assert_eq!(allowed("GET /v1/status").1, json!({ "name": "MasterHUB X", "version": "1.2.3", "activeProfile": "p1", "runningMacros": ["m2"] }));
        assert_eq!(allowed("GET /v1/macros").1["macros"][1], json!({ "id": "m2", "name": "M2", "running": true }));
        assert_eq!(allowed("GET /v1/profiles").1["profiles"][0], json!({ "id": "p1", "name": "P1", "active": true }));
        assert_eq!(allowed("POST /v1/macros/m1/start"), (202, json!({ "started": true }), vec!["start m1".into()]));
        assert_eq!(allowed("POST /v1/macros/m2/start").1, json!({ "started": false }));
        assert_eq!(allowed("POST /v1/macros/m2/stop"), (202, json!({}), vec!["stop m2".into()]));
        assert_eq!(allowed("POST /v1/profiles/p2/activate"), (202, json!({}), vec!["profile p2".into()]));
        assert_eq!(allowed("POST /v1/macros/empty/start").0, 409);
    }

    #[test]
    fn nothing_else_exists() {
        for line in ["GET /", "GET /v1", "GET /v2/status", "POST /v1/macros/other/start", "POST /v1/macros//start", "POST /v1/profiles/m1/activate", "POST /v1/actions", "POST /v1/macros/m1/start/", "GET /v1/status?token=x"] {
            let (status, _, done) = allowed(line);
            assert_eq!((status, done.len()), (404, 0), "{line}");
        }
        // Reading never starts anything.
        for line in ["GET /v1/macros/m1/start", "HEAD /v1/status", "DELETE /v1/macros", "GET /v1/profiles/p2/activate", "OPTIONS /v1/macros/m1/start"] {
            let (status, _, done) = allowed(line);
            assert_eq!((status, done.len()), (405, 0), "{line}");
        }
    }

    #[test]
    fn a_request_without_the_right_token_starts_nothing() {
        for authorization in ["", "\r\nAuthorization: Bearer", "\r\nAuthorization: Bearer ", "\r\nAuthorization: Bearer 0123456789abcdeX", "\r\nAuthorization: Bearer 0123", "\r\nAuthorization: Basic 0123456789abcdef", "\r\nAuthorization: 0123456789abcdef",
            "\r\nAuthorization: Bearer 0123456789abcdef\r\nAuthorization: Bearer x"] {
            let (status, _, done) = ask("POST /v1/macros/m1/start", &format!("Host: localhost:41990{authorization}"));
            assert_eq!((status, done.len()), (401, 0), "{authorization}");
        }
        let request = Request::parse("GET /v1/status HTTP/1.1\r\nHost: localhost:41990\r\nAuthorization: Bearer ").unwrap();
        assert_eq!(answer(&request, 41990, "", &Fake::default()).0, 401);
    }

    #[test]
    fn a_web_page_is_refused_even_with_the_token() {
        let token = format!("Authorization: Bearer {TOKEN}");
        for headers in ["Host: 127.0.0.1:41990\r\nOrigin: https://example.com", "Host: 127.0.0.1:41990\r\nOrigin: null", "Host: 127.0.0.1:41990\r\nSec-Fetch-Site: cross-site", "Host: 127.0.0.1:41990\r\nSec-Fetch-Mode: no-cors",
            // A domain that leads to 127.0.0.1.
            "Host: example.com:41990", "Host: 127.0.0.1", "Host: 127.0.0.1:80", "Host: 127.0.0.1:41990.example.com", "Host: 127.0.0.1:41990\r\nHost: example.com", "X-Host: none"] {
            let (status, _, done) = ask("POST /v1/macros/m1/start", &format!("{headers}\r\n{token}"));
            assert_eq!((status, done.len()), (403, 0), "{headers}");
        }
    }
}
