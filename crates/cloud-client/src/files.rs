use crate::{ask_tokens, encoded, App, Outside, Reply, Service, FORM};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

/// Names with a mark that changes together with the content.
pub type Files = BTreeMap<String, String>;

/// The account is asked for a new pass a little before the old one ends.
const EARLY: Duration = Duration::from_secs(120);
const PAGES: usize = 20;

const GRAPH: &str = "https://graph.microsoft.com/v1.0/me/drive/special/approot";
const DRIVE: &str = "https://www.googleapis.com/drive/v3/files";
/// The folder that the user sees on Google Drive.
const FOLDER: &str = "MasterHUB X";
const FOLDER_TYPE: &str = "application/vnd.google-apps.folder";
const DRIVE_UPLOAD: &str = "https://www.googleapis.com/upload/drive/v3/files";
const DROPBOX: &str = "https://api.dropboxapi.com/2";
const DROPBOX_FILES: &str = "https://content.dropboxapi.com/2/files";

/// The files of this application on one account. Names are made by the caller and hold only plain letters, digits and `-`.
pub struct Cloud {
    outside: Arc<dyn Outside>,
    service: Service,
    app: App,
    pass: Option<(String, Instant)>,
    /// Google finds files by their ids and lets two have the same name. The newest one comes first.
    ids: BTreeMap<String, Vec<String>>,
    /// The id of the folder on Google Drive, as the last list told it.
    folder: Option<String>,
}

impl Cloud {
    pub fn new(outside: Arc<dyn Outside>, service: Service, app: App) -> Self { Self { outside, service, app, pass: None, ids: BTreeMap::new(), folder: None } }

    pub fn signed_in(&self) -> bool { matches!(self.outside.token(self.service), Ok(Some(_))) }

    /// After a new sign-in, which may be to another account.
    pub fn forget(&mut self) {
        self.pass = None;
        self.folder = None;
        self.ids.clear();
    }

    /// Forgets the account here, and at the service when it offers that.
    pub fn sign_out(&mut self) -> Result<(), String> {
        // Without the internet the account is still forgotten here.
        match self.service {
            Service::OneDrive => {}
            Service::GoogleDrive => if let Ok(Some(token)) = self.outside.token(self.service) { let _ = self.outside.send("POST", &[FORM.into()], "https://oauth2.googleapis.com/revoke", &format!("token={}", encoded(&token))); },
            Service::Dropbox => { let _ = self.ask("POST", &[], &format!("{DROPBOX}/auth/token/revoke"), ""); }
        }
        self.forget();
        self.outside.store_token(self.service, None)
    }

    fn pass(&mut self) -> Result<String, String> {
        if let Some((pass, ends)) = &self.pass { if Instant::now() < *ends { return Ok(pass.clone()); } }
        let token = self.outside.token(self.service)?.ok_or("Zaloguj się do chmury.")?;
        let (status, answer) = ask_tokens(&*self.outside, self.service, self.app, &[("grant_type", "refresh_token"), ("refresh_token", &token)])?;
        let Some(pass) = answer["access_token"].as_str() else {
            // The user has taken the permission back, or has not used it for months.
            if answer["error"] == "invalid_grant" {
                self.outside.store_token(self.service, None)?;
                return Err("Logowanie do chmury wygasło. Zaloguj się ponownie.".into());
            }
            return Err(refusal(status));
        };
        // Microsoft gives a new one each time.
        if let Some(next) = answer["refresh_token"].as_str().filter(|next| *next != token) { self.outside.store_token(self.service, Some(next))?; }
        let lasts = Duration::from_secs(answer["expires_in"].as_u64().unwrap_or(3600)).saturating_sub(EARLY);
        self.pass = Some((pass.into(), Instant::now() + lasts));
        Ok(pass.into())
    }

    /// Any answer of the service, also a refusal.
    fn ask(&mut self, method: &str, headers: &[String], address: &str, body: &str) -> Result<Reply, String> {
        for again in [false, true] {
            let mut all = vec![format!("Authorization: Bearer {}", self.pass()?)];
            all.extend_from_slice(headers);
            let reply = self.outside.send(method, &all, address, body)?;
            if reply.status != 401 || again { return Ok(reply); }
            self.pass = None;
        }
        unreachable!("the second answer is always returned")
    }

    fn done(&mut self, method: &str, headers: &[String], address: &str, body: &str) -> Result<Reply, String> {
        let reply = self.ask(method, headers, address, body)?;
        if (200..300).contains(&reply.status) { Ok(reply) } else { Err(refusal(reply.status)) }
    }

    fn json(&mut self, method: &str, headers: &[String], address: &str, body: &str) -> Result<Value, String> { read_json(&self.done(method, headers, address, body)?) }

    pub fn list(&mut self) -> Result<Files, String> {
        let mut files = Files::new();
        match self.service {
            Service::OneDrive => {
                let mut address = format!("{GRAPH}/children?$select=name,cTag,eTag,file&$top=200");
                for _ in 0..PAGES {
                    let answer = self.json("GET", &[], &address, "")?;
                    for item in items(&answer, "value")? { if item["file"].is_object() { add(&mut files, item, item["cTag"].as_str().or(item["eTag"].as_str())); } }
                    let Some(next) = answer["@odata.nextLink"].as_str() else { return Ok(files) };
                    address = next.into();
                }
            }
            Service::GoogleDrive => {
                // The permission shows only what this application has made, also after the user has moved it.
                let mut found = Vec::new();
                let mut page = String::new();
                loop {
                    let answer = self.json("GET", &[], &format!("{DRIVE}?q={}&pageSize=1000&fields={}{page}", encoded("trashed=false"), encoded("nextPageToken,files(id,name,mimeType,md5Checksum,modifiedTime)")), "")?;
                    found.extend(items(&answer, "files")?.iter().cloned());
                    match answer["nextPageToken"].as_str() { Some(next) if found.len() < PAGES * 1000 => page = format!("&pageToken={}", encoded(next)), Some(_) => break, None => { page.clear(); break; } }
                }
                if !page.is_empty() { return Err(TOO_MANY.into()); }
                // Times are written in one form, so their order is that of the texts.
                found.sort_by(|a, b| (b["modifiedTime"].as_str(), b["id"].as_str()).cmp(&(a["modifiedTime"].as_str(), a["id"].as_str())));
                self.ids.clear();
                self.folder = found.iter().find(|item| item["mimeType"] == FOLDER_TYPE && item["name"] == FOLDER).and_then(|item| item["id"].as_str()).map(String::from);
                for item in found.iter().filter(|item| item["mimeType"] != FOLDER_TYPE) {
                    let (Some(name), Some(id)) = (own_name(item), item["id"].as_str()) else { continue };
                    if !files.contains_key(name) { add(&mut files, item, item["md5Checksum"].as_str()); }
                    self.ids.entry(name.into()).or_default().push(id.into());
                }
                return Ok(files);
            }
            Service::Dropbox => {
                let mut answer = self.json("POST", &[JSON.into()], &format!("{DROPBOX}/files/list_folder"), &json!({ "path": "", "limit": 1000 }).to_string())?;
                for _ in 0..PAGES {
                    for item in items(&answer, "entries")? { if item[".tag"] == "file" { add(&mut files, item, item["rev"].as_str()); } }
                    if answer["has_more"] != true { return Ok(files); }
                    answer = self.json("POST", &[JSON.into()], &format!("{DROPBOX}/files/list_folder/continue"), &json!({ "cursor": answer["cursor"] }).to_string())?;
                }
            }
        }
        // A list with a gap would look as if files had been deleted.
        Err(TOO_MANY.into())
    }

    pub fn read(&mut self, name: &str) -> Result<String, String> {
        let reply = match self.service {
            Service::OneDrive => {
                let item = self.json("GET", &[], &format!("{GRAPH}:/{name}.json"), "")?;
                // This address carries its own permission, and the pass must not go to another server.
                let reply = self.outside.send("GET", &[], item["@microsoft.graph.downloadUrl"].as_str().ok_or(UNCLEAR)?, "")?;
                if !(200..300).contains(&reply.status) { return Err(refusal(reply.status)); }
                reply
            }
            Service::GoogleDrive => {
                let id = self.id(name)?.ok_or("Nie ma już tego pliku w chmurze.")?;
                self.done("GET", &[], &format!("{DRIVE}/{id}?alt=media"), "")?
            }
            Service::Dropbox => self.done("POST", &[dropbox_file(name, &json!({}))], &format!("{DROPBOX_FILES}/download"), "")?,
        };
        if reply.cut { return Err("Plik z chmury nie dotarł w całości.".into()); }
        Ok(reply.body)
    }

    pub fn write(&mut self, name: &str, content: &str) -> Result<(), String> {
        match self.service {
            Service::OneDrive => { self.done("PUT", &[JSON.into()], &format!("{GRAPH}:/{name}.json:/content"), content)?; }
            Service::GoogleDrive => {
                let id = self.id(name)?;
                let (method, address, about) = match &id {
                    Some(id) => ("PATCH", format!("{DRIVE_UPLOAD}/{id}?uploadType=resumable&fields=id"), json!({})),
                    None => ("POST", format!("{DRIVE_UPLOAD}?uploadType=resumable&fields=id"), json!({ "name": format!("{name}.json"), "parents": [self.drive_folder()?] })),
                };
                let place = self.done(method, &[JSON.into(), "X-Upload-Content-Type: application/json".into()], &address, &about.to_string())?.location.ok_or(UNCLEAR)?;
                let answer = self.json("PUT", &[JSON.into()], &place, content)?;
                if id.is_none() { self.ids.insert(name.into(), vec![answer["id"].as_str().ok_or(UNCLEAR)?.into()]); }
            }
            Service::Dropbox => { self.done("POST", &["Content-Type: application/octet-stream".into(), dropbox_file(name, &json!({ "mode": "overwrite", "mute": true }))], &format!("{DROPBOX_FILES}/upload"), content)?; }
        }
        Ok(())
    }

    /// A file that is not there is fine.
    pub fn remove(&mut self, name: &str) -> Result<(), String> {
        match self.service {
            Service::OneDrive => gone(self.ask("DELETE", &[], &format!("{GRAPH}:/{name}.json"), "")?),
            Service::GoogleDrive => {
                self.id(name)?;
                for id in self.ids.remove(name).unwrap_or_default() { gone(self.ask("DELETE", &[], &format!("{DRIVE}/{id}"), "")?)?; }
                Ok(())
            }
            Service::Dropbox => gone(self.ask("POST", &[JSON.into()], &format!("{DROPBOX}/files/delete_v2"), &json!({ "path": format!("/{name}.json") }).to_string())?),
        }
    }

    /// Makes the folder when it is not there. Called after a list.
    fn drive_folder(&mut self) -> Result<String, String> {
        if let Some(id) = &self.folder { return Ok(id.clone()); }
        let made = self.json("POST", &[JSON.into()], &format!("{DRIVE}?fields=id"), &json!({ "name": FOLDER, "mimeType": FOLDER_TYPE }).to_string())?;
        let id = made["id"].as_str().ok_or(UNCLEAR)?.to_string();
        self.folder = Some(id.clone());
        Ok(id)
    }

    fn id(&mut self, name: &str) -> Result<Option<String>, String> {
        if !self.ids.contains_key(name) { self.list()?; }
        Ok(self.ids.get(name).and_then(|ids| ids.first().cloned()))
    }
}

const JSON: &str = "Content-Type: application/json";
const UNCLEAR: &str = "Chmura odpowiedziała w nieznany sposób.";
const TOO_MANY: &str = "W chmurze jest zbyt wiele plików.";

fn refusal(status: u16) -> String {
    match status {
        401 | 403 => "Chmura nie pozwala na zapis. Wyloguj się i zaloguj ponownie.".into(),
        429 | 503 => "Chmura jest teraz zajęta. Program spróbuje ponownie.".into(),
        507 => "Na koncie w chmurze brakuje miejsca.".into(),
        status => format!("Chmura odpowiedziała błędem {status}."),
    }
}

fn read_json(reply: &Reply) -> Result<Value, String> { serde_json::from_str(&reply.body).map_err(|_| UNCLEAR.into()) }

fn items<'a>(answer: &'a Value, field: &str) -> Result<&'a Vec<Value>, String> { answer[field].as_array().ok_or_else(|| UNCLEAR.into()) }

fn own_name(item: &Value) -> Option<&str> { item["name"].as_str()?.strip_suffix(".json") }

fn add(files: &mut Files, item: &Value, mark: Option<&str>) { if let (Some(name), Some(mark)) = (own_name(item), mark) { files.insert(name.into(), mark.into()); } }

fn dropbox_file(name: &str, more: &Value) -> String {
    let mut about = more.clone();
    about["path"] = format!("/{name}.json").into();
    format!("Dropbox-API-Arg: {about}")
}

fn gone(reply: Reply) -> Result<(), String> { if (200..300).contains(&reply.status) || reply.status == 404 || (reply.status == 409 && reply.body.contains("not_found")) { Ok(()) } else { Err(refusal(reply.status)) } }

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    const APP: App = App { id: "abc", secret: Some("s") };

    /// Answers in this order, and keeps what was asked.
    #[derive(Default)]
    struct Fake { replies: Mutex<Vec<Reply>>, asked: Mutex<Vec<String>>, token: Mutex<Option<String>> }

    impl Outside for Fake {
        fn send(&self, method: &str, headers: &[String], address: &str, body: &str) -> Result<Reply, String> {
            self.asked.lock().unwrap().push(format!("{method} {address} [{}] {body}", headers.join("; ")));
            let mut replies = self.replies.lock().unwrap();
            assert!(!replies.is_empty(), "one request too many: {method} {address}");
            Ok(replies.remove(0))
        }
        fn token(&self, _: Service) -> Result<Option<String>, String> { Ok(self.token.lock().unwrap().clone()) }
        fn store_token(&self, _: Service, token: Option<&str>) -> Result<(), String> { *self.token.lock().unwrap() = token.map(str::to_string); Ok(()) }
        fn random(&self) -> Result<String, String> { Ok("r".into()) }
        fn open(&self, _: &str) -> Result<(), String> { Ok(()) }
    }

    fn reply(status: u16, body: &str) -> Reply { Reply { status, body: body.into(), ..Reply::default() } }
    const PASS: &str = r#"{"access_token":"p1","expires_in":3600}"#;

    /// Signed in, with the answers after the one that gives the pass.
    fn cloud(service: Service, replies: &[Reply]) -> (Cloud, Arc<Fake>) {
        let fake = Arc::new(Fake { replies: Mutex::new([&[reply(200, PASS)], replies].concat()), token: Mutex::new(Some("t1".into())), ..Fake::default() });
        (Cloud::new(fake.clone(), service, APP), fake)
    }
    fn asked(fake: &Fake) -> Vec<String> { assert!(fake.replies.lock().unwrap().is_empty(), "an answer was not asked for"); fake.asked.lock().unwrap().clone() }
    fn names(files: &Files) -> Vec<(&str, &str)> { files.iter().map(|(name, mark)| (name.as_str(), mark.as_str())).collect() }

    #[test]
    fn the_pass_is_kept_and_renewed() {
        let (mut cloud, fake) = cloud(Service::Dropbox, &[reply(200, "{}"), reply(401, ""), reply(200, r#"{"access_token":"p2","refresh_token":"t2","expires_in":3600}"#), reply(200, "{}")]);
        cloud.write("a", "1").unwrap();
        cloud.write("a", "2").unwrap();
        let all = asked(&fake);
        assert!(all[0].contains("client_id=abc&client_secret=s&grant_type=refresh_token&refresh_token=t1"));
        assert!(all[1].contains("Bearer p1") && all[2].contains("Bearer p1") && all[4].contains("Bearer p2") && all[4].ends_with(" 2"));
        assert_eq!(fake.token(Service::Dropbox), Ok(Some("t2".into())));
    }

    #[test]
    fn a_permission_that_was_taken_back_signs_out() {
        let (mut cloud, fake) = cloud(Service::OneDrive, &[]);
        *fake.replies.lock().unwrap() = vec![reply(500, "x"), reply(400, r#"{"error":"invalid_grant"}"#)];
        assert!(cloud.list().is_err() && cloud.signed_in(), "a failure of the server is not the end");
        assert!(cloud.list().unwrap_err().contains("wygas") && !cloud.signed_in());
        assert!(cloud.list().unwrap_err().contains("Zaloguj"));
    }

    #[test]
    fn onedrive_keeps_files_in_the_application_folder() {
        let (mut cloud, fake) = cloud(Service::OneDrive, &[
            reply(200, r#"{"value":[{"name":"profile-a.json","cTag":"c1","file":{}},{"name":"x.json","cTag":"c","folder":{}}],"@odata.nextLink":"https://graph.microsoft.com/next"}"#),
            reply(200, r#"{"value":[{"name":"settings.json","eTag":"e1","file":{}},{"name":"note.txt","cTag":"c3","file":{}}]}"#),
            reply(200, r#"{"@microsoft.graph.downloadUrl":"https://files.example/1"}"#), reply(200, "content"), reply(201, "{}"), reply(404, ""),
        ]);
        assert_eq!(names(&cloud.list().unwrap()), [("profile-a", "c1"), ("settings", "e1")]);
        assert_eq!(cloud.read("profile-a").unwrap(), "content");
        cloud.write("profile-b", "{}").unwrap();
        cloud.remove("profile-b").unwrap();
        let all = asked(&fake);
        assert_eq!(all[4], "GET https://files.example/1 [] ", "the pass stays with Microsoft");
        assert!(all[5].starts_with("PUT https://graph.microsoft.com/v1.0/me/drive/special/approot:/profile-b.json:/content ") && all[6].starts_with("DELETE https://graph.microsoft.com/v1.0/me/drive/special/approot:/profile-b.json "));
    }

    #[test]
    fn google_takes_the_newest_of_two_files_with_one_name() {
        let place = |status| Reply { location: Some("https://upload.example/1".into()), ..reply(status, "") };
        let (mut cloud, fake) = cloud(Service::GoogleDrive, &[
            reply(200, r#"{"files":[{"id":"1","name":"settings.json","md5Checksum":"old","modifiedTime":"2026-12-01T10:00:00.000Z"}],"nextPageToken":"n/2"}"#),
            reply(200, r#"{"files":[{"id":"2","name":"settings.json","md5Checksum":"new","modifiedTime":"2026-12-02T10:00:00.000Z"}]}"#),
            reply(200, "content"), place(200), reply(200, r#"{"id":"2"}"#),
            reply(200, r#"{"files":[]}"#), reply(200, r#"{"id":"f"}"#), place(200), reply(200, r#"{"id":"3"}"#), reply(204, ""),
            reply(200, r#"{"files":[{"id":"g","name":"MasterHUB X","mimeType":"application/vnd.google-apps.folder"},{"id":"h","name":"x.json","mimeType":"application/vnd.google-apps.folder","md5Checksum":"m"}]}"#), place(200), reply(200, r#"{"id":"4"}"#),
        ]);
        assert_eq!(names(&cloud.list().unwrap()), [("settings", "new")]);
        assert_eq!(cloud.read("settings").unwrap(), "content");
        cloud.write("settings", "{}").unwrap();
        cloud.write("profile-a", "{1}").unwrap();
        cloud.remove("profile-a").unwrap();
        cloud.write("profile-b", "{}").unwrap();
        let all = asked(&fake);
        assert!(all[1].contains("?q=trashed%3Dfalse&") && all[2].contains("&pageToken=n%2F2") && all[3].contains("/files/2?alt=media"));
        assert!(all[4].starts_with("PATCH https://www.googleapis.com/upload/drive/v3/files/2?uploadType=resumable") && all[5].starts_with("PUT https://upload.example/1 "));
        // The order of the fields depends on what the rest of the workspace asks of serde_json.
        let folder: Value = serde_json::from_str(all[7].rsplit("] ").next().unwrap()).unwrap();
        assert_eq!(folder, json!({ "name": FOLDER, "mimeType": FOLDER_TYPE }), "the folder is made once: {}", all[7]);
        assert!(all[8].starts_with("POST ") && all[8].contains(r#"{"name":"profile-a.json","parents":["f"]}"#) && all[9].ends_with(" {1}"));
        assert!(all[12].contains(r#""parents":["g"]"#), "a folder from another computer is used");
        assert!(all[10].starts_with("DELETE https://www.googleapis.com/drive/v3/files/3 "));
    }

    #[test]
    fn dropbox_names_the_file_in_a_header() {
        let (mut cloud, fake) = cloud(Service::Dropbox, &[
            reply(200, r#"{"entries":[{".tag":"file","name":"profile-a.json","rev":"r1"},{".tag":"folder","name":"b.json"}],"cursor":"c","has_more":true}"#),
            reply(200, r#"{"entries":[{".tag":"file","name":"gone-b.json","rev":"r2"}],"cursor":"c","has_more":false}"#),
            Reply { cut: true, ..reply(200, "con") }, reply(200, "{}"), reply(409, r#"{"error_summary":"path_lookup/not_found/"}"#), reply(409, r#"{"error_summary":"too_many_write_operations/"}"#),
        ]);
        assert_eq!(names(&cloud.list().unwrap()), [("gone-b", "r2"), ("profile-a", "r1")]);
        assert!(cloud.read("profile-a").is_err(), "half of a file is not a file");
        cloud.write("profile-a", "{}").unwrap();
        cloud.remove("profile-a").unwrap();
        assert!(cloud.remove("profile-a").is_err());
        let all = asked(&fake);
        assert!(all[3].contains(r#"Dropbox-API-Arg: {"path":"/profile-a.json"}] "#));
        assert!(all[4].contains(r#""mode":"overwrite""#) && all[4].contains("application/octet-stream"));
    }

    #[test]
    fn an_answer_without_the_list_is_not_an_empty_one() {
        for service in Service::ALL { assert!(cloud(service, &[reply(200, "{}")]).0.list().is_err() && cloud(service, &[reply(200, "<html>")]).0.list().is_err()); }
    }

    #[test]
    fn signing_out_works_without_the_internet() {
        for service in Service::ALL {
            let (mut cloud, fake) = cloud(service, &[]);
            *fake.replies.lock().unwrap() = vec![reply(500, ""); 2];
            cloud.sign_out().unwrap();
            assert!(!cloud.signed_in());
        }
    }
}
