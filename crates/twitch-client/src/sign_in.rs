use crate::{form, renew, Outside, FORM, TOKENS};
use serde::Serialize;
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

const DEVICE: &str = "https://id.twitch.tv/oauth2/device";
/// What the user agrees to: writing on the chat, its settings, clearing it and the shield, adverts, the title with markers, and clips.
const SCOPES: &str = "user:write:chat moderator:manage:chat_settings moderator:manage:chat_messages moderator:manage:shield_mode channel:edit:commercial channel:manage:broadcast clips:edit";
const PATIENCE: Duration = Duration::from_secs(15 * 60);
const UNKNOWN_APP: &str = "Twitch nie rozpoznał programu MasterHUB X. Sprawdź, czy jest nowsza wersja.";

/// What the page of Twitch asks for. The page usually has the code already filled in.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Code { pub address: String, pub code: String }

/// Shows the code, waits until the user has agreed on the page and stores the token. Takes minutes, so it needs a thread of its own.
pub fn sign_in(outside: &dyn Outside, client_id: &str, stop: &AtomicBool, show: impl Fn(&Code)) -> Result<(), String> {
    if client_id.len() < 16 || !client_id.bytes().all(|byte| byte.is_ascii_alphanumeric()) { return Err(UNKNOWN_APP.into()); }
    let ask = |address: &str, fields: &[(&str, &str)]| outside.send("POST", &[FORM.into()], address, &form(fields)).map(|reply| (reply.status, serde_json::from_str::<Value>(&reply.body).unwrap_or_default()));
    let (status, start) = ask(DEVICE, &[("client_id", client_id), ("scopes", SCOPES)])?;
    let message = |answer: &Value| answer["message"].as_str().unwrap_or("?").to_lowercase();
    let (Some(device), Some(address), true) = (start["device_code"].as_str(), start["verification_uri"].as_str(), status < 300) else {
        return Err(if message(&start).contains("client") { UNKNOWN_APP.into() } else { format!("Twitch nie rozpoczął logowania: {}", message(&start)) });
    };
    // Nothing else is opened, also when an answer has another address.
    if !address.starts_with("https://www.twitch.tv/") { return Err("Twitch podał nieznany adres logowania.".into()); }
    show(&Code { address: address.into(), code: start["user_code"].as_str().unwrap_or_default().into() });
    outside.open(address)?;
    let mut pause = Duration::from_secs_f64(start["interval"].as_f64().unwrap_or(5.0).clamp(0.0, 30.0));
    let until = Instant::now() + Duration::from_secs(start["expires_in"].as_u64().unwrap_or(900)).min(PATIENCE);
    let token = loop {
        if !wait(pause, stop) { return Err("Logowanie do Twitcha przerwano.".into()); }
        if Instant::now() >= until { return Err("Kod logowania stracił ważność. Połącz jeszcze raz.".into()); }
        // The network may be away for a moment.
        let Ok((status, answer)) = ask(TOKENS, &[("client_id", client_id), ("scopes", SCOPES), ("device_code", device), ("grant_type", "urn:ietf:params:oauth:grant-type:device_code")]) else { continue };
        if status < 300 { break answer["refresh_token"].as_str().ok_or("Twitch nie przysłał logowania.")?.to_string(); }
        match message(&answer).as_str() {
            "authorization_pending" => {}
            _ if status >= 500 => {}
            "slow_down" => pause += Duration::from_secs(5),
            "invalid device code" => return Err("Kod logowania stracił ważność. Połącz jeszcze raz.".into()),
            text if text.contains("denied") => return Err("Twitch nie dostał zgody na połączenie.".into()),
            text if text.contains("secret") => return Err(UNKNOWN_APP.into()),
            text => return Err(format!("Twitch nie przyjął logowania: {text}")),
        }
    };
    // An app of the wrong type signs in well and fails only at the first renewal, four hours later. So it is tried at once.
    let (status, renewed) = renew(outside, client_id, &token)?;
    if status >= 300 { return Err(if message(&renewed).contains("secret") || message(&renewed).contains("client") { UNKNOWN_APP.into() } else { format!("Twitch nie przyjął logowania: {}", message(&renewed)) }); }
    outside.store_token(Some(renewed["refresh_token"].as_str().unwrap_or(&token)))
}

/// `false` when the user does not wait any more.
fn wait(pause: Duration, stop: &AtomicBool) -> bool {
    let until = Instant::now() + pause;
    loop {
        if stop.load(Ordering::Relaxed) { return false; }
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() { return true; }
        thread::sleep(left.min(Duration::from_millis(100)));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Reply;
    use serde_json::json;
    use std::sync::Mutex;

    /// Gives its answers in turn.
    #[derive(Default)]
    struct Fake { answers: Mutex<Vec<(u16, Value)>>, asked: Mutex<Vec<String>>, stored: Mutex<Option<String>>, opened: Mutex<Vec<String>> }

    impl Outside for Fake {
        fn send(&self, _: &str, _: &[String], address: &str, body: &str) -> Result<Reply, String> {
            self.asked.lock().unwrap().push(format!("{address} {body}"));
            let (status, body) = self.answers.lock().unwrap().remove(0);
            if status == 0 { return Err("offline".into()); }
            Ok(Reply { status, body: body.to_string() })
        }
        fn token(&self) -> Result<Option<String>, String> { Ok(None) }
        fn store_token(&self, token: Option<&str>) -> Result<(), String> { *self.stored.lock().unwrap() = token.map(String::from); Ok(()) }
        fn open(&self, address: &str) -> Result<(), String> { self.opened.lock().unwrap().push(address.into()); Ok(()) }
        fn copy(&self, _: &str) -> Result<(), String> { Ok(()) }
    }

    const CLIENT: &str = "abcdefghij0123456789";
    fn begin(address: &str) -> (u16, Value) { (200, json!({ "device_code": "d", "user_code": "ABCD", "verification_uri": address, "interval": 0, "expires_in": 60 })) }
    fn says(text: &str) -> (u16, Value) { (400, json!({ "status": 400, "message": text })) }
    fn tried(answers: Vec<(u16, Value)>) -> (Fake, Result<(), String>, Vec<Code>) {
        let fake = Fake { answers: Mutex::new(answers), ..Fake::default() };
        let codes = Mutex::new(Vec::new());
        let result = sign_in(&fake, CLIENT, &AtomicBool::new(false), |code| codes.lock().unwrap().push(code.clone()));
        (fake, result, codes.into_inner().unwrap())
    }
    const PAGE: &str = "https://www.twitch.tv/activate?device-code=ABCD";

    #[test]
    fn the_user_agrees_on_the_page() {
        let (fake, result, codes) = tried(vec![begin(PAGE), says("authorization_pending"), (0, json!(null)), (503, json!({})), (200, json!({ "access_token": "a", "refresh_token": "one" })), (200, json!({ "access_token": "b", "refresh_token": "two" }))]);
        assert_eq!(result, Ok(()));
        assert_eq!((fake.stored.lock().unwrap().as_deref(), codes, fake.opened.lock().unwrap().clone()), (Some("two"), vec![Code { address: PAGE.into(), code: "ABCD".into() }], vec![PAGE.to_string()]));
        let asked = fake.asked.lock().unwrap();
        assert!(asked[0].starts_with(&format!("{DEVICE} client_id={CLIENT}&scopes=user%3Awrite%3Achat%20")) && asked[5].contains("refresh_token=one"));
    }

    #[test]
    fn every_problem_says_what_to_do() {
        for (answers, wanted) in [
            (vec![says("invalid client")], "nie rozpoznał"),
            (vec![begin("https://example.com/activate")], "nieznany adres"),
            (vec![begin(PAGE), says("access_denied")], "zgody"),
            (vec![begin(PAGE), says("invalid device code")], "ważność"),
            (vec![begin(PAGE), says("missing client secret")], "nie rozpoznał"),
            (vec![begin(PAGE), (200, json!({ "refresh_token": "one" })), says("missing client secret")], "nie rozpoznał"),
        ] {
            let (fake, result, _) = tried(answers);
            assert!(result.unwrap_err().contains(wanted), "{wanted}");
            assert_eq!(*fake.stored.lock().unwrap(), None);
        }
        let fake = Fake { answers: Mutex::new(vec![begin(PAGE)]), ..Fake::default() };
        assert!(sign_in(&fake, CLIENT, &AtomicBool::new(true), |_| {}).unwrap_err().contains("przerwano"));
        assert!(sign_in(&fake, "a b", &AtomicBool::new(false), |_| {}).unwrap_err().contains("nie rozpoznał"));
    }
}
