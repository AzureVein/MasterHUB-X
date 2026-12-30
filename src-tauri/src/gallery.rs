//! Ready profiles and themes from the repository of the program. Nothing is read until the user opens the gallery.

const ADDRESS: &str = "https://raw.githubusercontent.com/AzureVein/MasterHUB-X/main/gallery";
const LIST: &str = "index.json";
/// A file with pictures.
const FILE_LIMIT: usize = 12 * 1024 * 1024;

/// Only a file from the folder of the gallery.
fn is_file(name: &str) -> bool {
    name == LIST || name.strip_suffix(".json").and_then(|name| name.strip_prefix("profiles/").or_else(|| name.strip_prefix("themes/")))
        .is_some_and(|id| (1..=60).contains(&id.len()) && id.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-'))
}

#[tauri::command(async)]
pub fn read_gallery(name: String) -> Result<String, String> {
    if !is_file(&name) { return Err("Nie ma takiego pliku w galerii.".into()); }
    action_executor_windows::read_text(&format!("{ADDRESS}/{name}"), FILE_LIMIT).map_err(|error| {
        eprintln!("[GALLERY] {error}");
        "Nie udało się pobrać galerii. Sprawdź połączenie z internetem.".into()
    })
}

#[cfg(test)]
mod tests {
    use super::is_file;

    #[test]
    fn reads_only_files_of_the_gallery() {
        for name in ["index.json", "profiles/calls.json", "themes/night-2.json"] { assert!(is_file(name), "{name}"); }
        for name in ["", "profiles/", "profiles/.json", "../index.json", "profiles/../index.json", "profiles/a/b.json", "other/a.json", "profiles/A.json", "profiles/a.json?x"] { assert!(!is_file(name), "{name}"); }
    }
}
