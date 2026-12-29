//! Games installed by Steam, Epic, GOG Galaxy and the Xbox application, with the covers that these programs keep on the disk.
//!
//! Only their own files and the registry are read, so nothing is asked from the network and no account is needed.
//! The places come from HubDeck, see THIRD_PARTY_NOTICES.md.

use crate::installed;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use windows::core::{HSTRING, PWSTR};
use windows::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives};
use windows::Win32::System::Registry::{RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, RRF_RT_REG_SZ};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Game {
    pub name: String,
    /// What starts the game: a link of the store, a file or an entry of the Start menu. It also tells games apart.
    pub start: String,
    pub store: &'static str,
    /// File name in lower case.
    pub program: Option<String>,
    /// Seconds since 1970, when the store tells.
    pub played: u64,
    folder: PathBuf,
    cover: Option<PathBuf>,
}

const DRIVE_FIXED: u32 = 3;
const LARGEST_COVER: u64 = 8 * 1024 * 1024;
/// Folders deeper than that, and more files than that, are not searched for the program of a game.
const DEPTH: usize = 6;
const FILES: usize = 20_000;
/// Files next to a game that are not the game.
const HELPERS: [&str; 19] = [
    "unins", "setup", "install", "redist", "vcredist", "vc_red", "dxsetup", "directx", "dotnet", "crash", "report", "easyanticheat", "battleye", "beservice", "cefsub", "helper", "updater", "diagnos", "gamelaunchhelper",
];
/// What Steam lists next to games.
const STEAM_TOOLS: [&str; 6] = ["steamworks", "redistributable", "proton", "steam linux runtime", "dedicated server", "steamvr"];

static FOUND: Mutex<Option<Vec<Game>>> = Mutex::new(None);

/// By name. Remembered until `again` asks for a new search.
pub fn installed_games(again: bool) -> Vec<Game> {
    let mut found = FOUND.lock().unwrap_or_else(PoisonError::into_inner);
    if again || found.is_none() {
        let mut games: Vec<Game> = [steam(), epic(), gog(), xbox(again)].concat();
        games.sort_by_key(|game| game.name.to_lowercase());
        *found = Some(games);
    }
    found.clone().unwrap_or_default()
}

/// The search runs only for starts that can belong to a game of a store.
pub(crate) fn find(start: &str) -> Option<Game> {
    if start.trim().is_empty() { return None; }
    installed_games(false).into_iter().find(|game| game.start.eq_ignore_ascii_case(start))
}

/// The picture as the store keeps it: JPEG, PNG or WebP.
pub fn game_cover(start: &str) -> Option<Vec<u8>> {
    let cover = find(start)?.cover?;
    if fs::metadata(&cover).ok()?.len() > LARGEST_COVER { return None; }
    fs::read(cover).ok()
}

/// Whether a running file belongs to the game. Its path is in lower case.
pub(crate) fn is_part(game: &Game, file: &str) -> bool {
    let folder = format!("{}\\", game.folder.to_string_lossy().to_lowercase().trim_end_matches('\\'));
    let name = file.rsplit('\\').next().unwrap_or_default();
    // Games of the Xbox application may run from a folder that only Windows can see.
    game.program.as_deref() == Some(name) || (folder.len() > 4 && file.starts_with(&folder) && !is_helper(name))
}

fn is_helper(name: &str) -> bool { HELPERS.iter().any(|word| name.contains(word)) }

/// The program of a game from the files of its folder with their sizes. The paths are in lower case.
fn main_program(name: &str, files: &[(String, u64)]) -> Option<String> {
    let letters = |text: &str| text.chars().filter(|letter| letter.is_alphanumeric()).flat_map(char::to_lowercase).collect::<String>();
    let game = letters(name);
    let file_of = |path: &str| path.rsplit('\\').next().unwrap_or_default().to_string();
    let score = |path: &str| {
        let stem = letters(file_of(path).trim_end_matches(".exe"));
        // Unreal keeps the real program under this name, next to a small one that only starts it.
        let shipping = stem.ends_with("shipping");
        let alike = stem.len() >= 3 && (game.contains(&stem) || stem.contains(&game));
        (shipping, alike, !stem.contains("launcher"))
    };
    files.iter().filter(|(path, _)| path.ends_with(".exe") && !is_helper(&file_of(path))).max_by_key(|(path, size)| (score(path), *size)).map(|(path, _)| file_of(path))
}

/// Programs in the folder, with their sizes.
fn programs_in(folder: &Path) -> Vec<(String, u64)> {
    let mut found = Vec::new();
    let mut seen = 0;
    let mut waiting = vec![(folder.to_path_buf(), 0)];
    while let Some((place, depth)) = waiting.pop() {
        for entry in fs::read_dir(&place).into_iter().flatten().flatten() {
            seen += 1;
            if seen > FILES { return found; }
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() { if depth < DEPTH { waiting.push((entry.path(), depth + 1)); } continue; }
            let path = entry.path().to_string_lossy().to_lowercase();
            if path.ends_with(".exe") { found.push((path, entry.metadata().map_or(0, |data| data.len()))); }
        }
    }
    found
}

fn first_file(places: impl IntoIterator<Item = PathBuf>) -> Option<PathBuf> { places.into_iter().find(|path| path.is_file()) }

// Steam

/// `"key" "value"` lines of the files of Steam. Their nesting is not needed.
fn values(text: &str) -> Vec<(&str, String)> {
    text.lines().filter_map(|line| {
        let parts: Vec<&str> = line.split('"').collect();
        (parts.len() >= 5).then(|| (parts[1], parts[3].replace("\\\\", "\\")))
    }).collect()
}

/// Number, name, folder and the time of the last game from a manifest. `None` for tools and for games that are not installed yet.
fn manifest(text: &str) -> Option<(String, String, String, u64)> {
    let values = values(text);
    let get = |wanted: &str| values.iter().find(|(key, _)| key.eq_ignore_ascii_case(wanted)).map(|(_, value)| value.trim().to_string()).unwrap_or_default();
    let (id, name, folder) = (get("appid"), get("name"), get("installdir"));
    let ready = get("StateFlags").parse::<u32>().is_ok_and(|flags| flags & 4 != 0);
    let known = !id.is_empty() && id.chars().all(|digit| digit.is_ascii_digit()) && !name.is_empty() && !folder.is_empty();
    let lower = name.to_lowercase();
    (ready && known && !STEAM_TOOLS.iter().any(|word| lower.contains(word))).then(|| (id, name, folder, get("LastPlayed").parse().unwrap_or(0)))
}

/// Newer versions of Steam keep the pictures in folders with random names.
fn steam_cover(root: &Path, id: &str) -> Option<PathBuf> {
    let cache = root.join(r"appcache\librarycache");
    let own = cache.join(id);
    let mut folders = vec![own.clone()];
    folders.extend(fs::read_dir(&own).into_iter().flatten().flatten().map(|entry| entry.path()).filter(|path| path.is_dir()));
    let names = ["library_600x900.jpg", "library_capsule.jpg", "library_header.jpg", "header.jpg"];
    first_file(names.iter().flat_map(|name| folders.iter().map(move |folder| folder.join(name))).chain([cache.join(format!("{id}_library_600x900.jpg")), cache.join(format!("{id}_header.jpg"))]))
}

fn steam() -> Vec<Game> {
    let known = text_value(HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath").map(|path| PathBuf::from(path.replace('/', "\\")));
    let Some(root) = known.into_iter().chain(program_folder("Steam")).find(|path| path.join("steamapps").is_dir()) else { return Vec::new() };
    let list = fs::read_to_string(root.join(r"steamapps\libraryfolders.vdf")).unwrap_or_default();
    let mut libraries: Vec<PathBuf> = values(&list).into_iter().filter(|(key, _)| *key == "path").map(|(_, path)| PathBuf::from(path)).collect();
    if libraries.is_empty() { libraries.push(root.clone()); }
    let mut games = Vec::new();
    for library in libraries {
        for entry in fs::read_dir(library.join("steamapps")).into_iter().flatten().flatten() {
            let file = entry.file_name().to_string_lossy().to_string();
            if !file.starts_with("appmanifest_") || !file.ends_with(".acf") { continue; }
            let Some((id, name, folder, played)) = fs::read_to_string(entry.path()).ok().and_then(|text| manifest(&text)) else { continue };
            let folder = library.join(r"steamapps\common").join(folder);
            let program = main_program(&name, &programs_in(&folder));
            games.push(Game { start: format!("steam://rungameid/{id}"), store: "Steam", program, played, cover: steam_cover(&root, &id), folder, name });
        }
    }
    games
}

// Epic

fn epic_game(text: &str) -> Option<Game> {
    let item: serde_json::Value = serde_json::from_str(text).ok()?;
    let get = |key: &str| item[key].as_str().unwrap_or_default().to_string();
    let is_other = item["bIsApplication"] == false || item["AppCategories"].as_array().is_some_and(|kinds| kinds.iter().any(|kind| ["plugins", "engines", "addons"].iter().any(|other| kind == other)));
    let (name, app, folder) = (get("DisplayName"), get("AppName"), get("InstallLocation"));
    if is_other || name.is_empty() || app.is_empty() || folder.is_empty() { return None; }
    let program = get("LaunchExecutable").rsplit(['/', '\\']).next().map(str::to_lowercase).filter(|file| file.ends_with(".exe"));
    let start = format!("com.epicgames.launcher://apps/{}%3A{}%3A{app}?action=launch&silent=true", get("CatalogNamespace"), get("CatalogItemId"));
    Some(Game { name, start, store: "Epic Games", program, played: 0, folder: PathBuf::from(folder), cover: None })
}

fn epic() -> Vec<Game> {
    let Some(folder) = std::env::var_os("ProgramData").map(|data| Path::new(&data).join(r"Epic\EpicGamesLauncher\Data\Manifests")) else { return Vec::new() };
    fs::read_dir(folder).into_iter().flatten().flatten().filter(|entry| entry.path().extension().is_some_and(|kind| kind == "item"))
        .filter_map(|entry| epic_game(&fs::read_to_string(entry.path()).ok()?)).filter(|game| game.folder.is_dir()).collect()
}

// GOG Galaxy

const GOG: &str = r"SOFTWARE\GOG.com\Games";

fn gog() -> Vec<Game> {
    keys_of(GOG).into_iter().filter_map(|id| {
        let get = |name: &str| text_value(HKEY_LOCAL_MACHINE, &format!(r"SOFTWARE\WOW6432Node\GOG.com\Games\{id}"), name).unwrap_or_default();
        let (name, program, folder) = (get("gameName"), get("exe"), get("path"));
        // Additional content depends on its game.
        if name.is_empty() || !get("dependsOn").is_empty() || !Path::new(&program).is_file() { return None; }
        let file = Path::new(&program).file_name()?.to_string_lossy().to_lowercase();
        Some(Game { name, start: program, store: "GOG", program: Some(file), played: 0, folder: PathBuf::from(folder), cover: gog_cover(&id) })
    }).collect()
}

/// Galaxy keeps the pictures for each of its users.
fn gog_cover(id: &str) -> Option<PathBuf> {
    let cache = Path::new(&std::env::var_os("ProgramData")?).join(r"GOG.com\Galaxy\webcache");
    let files: Vec<PathBuf> = fs::read_dir(cache).ok()?.flatten().map(|user| user.path().join("gog").join(id)).flat_map(|folder| fs::read_dir(folder).into_iter().flatten().flatten().map(|entry| entry.path())).collect();
    ["vertical_cover", "square_icon"].iter().find_map(|word| files.iter().find(|path| path.to_string_lossy().contains(word)).cloned())
}

// Xbox

/// Package, program, name and picture from `MicrosoftGame.config`.
fn xbox_config(text: &str) -> Option<(String, Option<String>, String, Option<String>)> {
    let tag = |name: &str| text.split(&format!("<{name} ")).nth(1).and_then(|rest| rest.split('>').next());
    let get = |tag: Option<&str>, name: &str| tag.and_then(|tag| installed::attribute(tag, name)).map(str::to_string);
    let shown = tag("ShellVisuals");
    let picture = ["Square480x480Logo", "Square150x150Logo", "StoreLogo"].iter().find_map(|name| get(shown, name));
    let program = get(tag("Executable"), "Name").and_then(|file| file.rsplit(['/', '\\']).next().map(str::to_lowercase));
    Some((get(tag("Identity"), "Name")?, program, get(shown, "DefaultDisplayName").unwrap_or_default(), picture))
}

fn xbox(again: bool) -> Vec<Game> {
    let folders: Vec<PathBuf> = fixed_drives().iter().flat_map(|drive| fs::read_dir(format!(r"{drive}:\XboxGames")).into_iter().flatten().flatten()).map(|entry| entry.path().join("Content")).filter(|path| path.join("MicrosoftGame.config").is_file()).collect();
    if folders.is_empty() { return Vec::new(); }
    let programs = installed::installed_programs(again).unwrap_or_default();
    folders.into_iter().filter_map(|folder| {
        let (package, program, name, picture) = xbox_config(&fs::read_to_string(folder.join("MicrosoftGame.config")).ok()?)?;
        let entry = format!(r"shell:AppsFolder\{package}_").to_lowercase();
        let found = programs.iter().find(|item| item.start.to_lowercase().starts_with(&entry))?;
        let name = if name.is_empty() || name.starts_with("ms-resource") { found.name.clone() } else { name };
        Some(Game { name, start: found.start.clone(), store: "Xbox", program, played: 0, cover: picture.map(|file| folder.join(file)).filter(|path| path.is_file()), folder })
    }).collect()
}

// Windows

fn fixed_drives() -> Vec<char> {
    // SAFETY: plain calls; the text ends with zero.
    let known = unsafe { GetLogicalDrives() };
    ('A'..='Z').enumerate().filter(|(place, drive)| known >> place & 1 == 1 && unsafe { GetDriveTypeW(&HSTRING::from(format!(r"{drive}:\"))) } == DRIVE_FIXED).map(|(_, drive)| drive).collect()
}

fn program_folder(name: &str) -> Vec<PathBuf> { ["ProgramFiles(x86)", "ProgramFiles"].iter().filter_map(std::env::var_os).map(|folder| Path::new(&folder).join(name)).collect() }

fn text_value(root: HKEY, key: &str, name: &str) -> Option<String> {
    let mut letters = [0u16; 1024];
    let mut size = size_of_val(&letters) as u32;
    // SAFETY: Windows writes at most `size` bytes.
    let read = unsafe { RegGetValueW(root, &HSTRING::from(key), &HSTRING::from(name), RRF_RT_REG_SZ, None, Some(letters.as_mut_ptr().cast()), Some(&mut size)) };
    read.is_ok().then(|| String::from_utf16_lossy(&letters[..(size as usize / 2).saturating_sub(1)])).filter(|text| !text.is_empty())
}

/// Names of the keys below, from the part of the registry for 32-bit programs.
fn keys_of(key: &str) -> Vec<String> {
    let mut names = Vec::new();
    let mut opened = HKEY::default();
    // SAFETY: the opened key is closed, and Windows gets the size of the buffer.
    unsafe {
        if RegOpenKeyExW(HKEY_LOCAL_MACHINE, &HSTRING::from(key), None, KEY_READ | KEY_WOW64_32KEY, &mut opened).is_err() { return names; }
        for place in 0.. {
            let mut letters = [0u16; 256];
            let mut length = letters.len() as u32;
            if RegEnumKeyExW(opened, place, Some(PWSTR(letters.as_mut_ptr())), &mut length, None, None, None, None).is_err() { break; }
            names.push(String::from_utf16_lossy(&letters[..length as usize]));
        }
        let _ = RegCloseKey(opened);
    }
    names
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn games_of_steam_are_read_without_its_tools() {
        let text = |name: &str, flags: &str| format!("\"AppState\"\n{{\n\t\"appid\"\t\t\"42\"\n\t\"name\"\t\t\"{name}\"\n\t\"StateFlags\"\t\t\"{flags}\"\n\t\"installdir\"\t\t\"Space\"\n\t\"LastPlayed\"\t\t\"1700000000\"\n}}\n");
        assert_eq!(manifest(&text("Space Game", "4")), Some(("42".into(), "Space Game".into(), "Space".into(), 1_700_000_000)));
        assert_eq!(manifest(&text("Space Game", "1026")), None, "it is still being downloaded");
        assert_eq!(manifest(&text("Steamworks Common Redistributables", "4")), None);
        assert_eq!(values("\t\"path\"\t\t\"D:\\\\Gry\\\\Steam\""), [("path", r"D:\Gry\Steam".to_string())]);
    }

    #[test]
    fn the_program_of_a_game_is_found_among_others() {
        let choose = |name: &str, files: &[(&str, u64)]| main_program(name, &files.iter().map(|(path, size)| (path.to_string(), *size)).collect::<Vec<_>>());
        assert_eq!(choose("Space Game", &[(r"d:\g\unitycrashhandler64.exe", 900), (r"d:\g\spacegame.exe", 100), (r"d:\g\tools\editor.exe", 500)]).as_deref(), Some("spacegame.exe"));
        assert_eq!(choose("Farm", &[(r"d:\g\farm.exe", 100), (r"d:\g\farm\binaries\win64\farm-win64-shipping.exe", 90)]).as_deref(), Some("farm-win64-shipping.exe"));
        assert_eq!(choose("Odd", &[(r"d:\g\launcher.exe", 900), (r"d:\g\x.exe", 100)]).as_deref(), Some("x.exe"));
        assert_eq!(choose("Odd", &[(r"d:\g\unins000.exe", 900)]), None);
    }

    #[test]
    fn games_of_other_stores_are_read() {
        let game = epic_game(r#"{"DisplayName":"Farm","AppName":"abc","CatalogNamespace":"n","CatalogItemId":"i","InstallLocation":"D:\\Farm","LaunchExecutable":"Bin/Farm.exe","bIsApplication":true,"AppCategories":["games"]}"#).unwrap();
        assert_eq!((game.start.as_str(), game.program.as_deref()), ("com.epicgames.launcher://apps/n%3Ai%3Aabc?action=launch&silent=true", Some("farm.exe")));
        assert!(is_part(&game, r"d:\farm\bin\farm.exe") && !is_part(&game, r"d:\farm\crashreport.exe") && !is_part(&game, r"d:\farmer\other.exe"));
        assert_eq!(epic_game(r#"{"DisplayName":"Engine","AppName":"ue","InstallLocation":"D:\\U","AppCategories":["engines"]}"#), None);
        let config = r#"<Game configVersion="1"><Identity Name="Maker.Farm" Publisher="CN=x"/><ExecutableList><Executable Name="Farm.exe" Id="Game"/></ExecutableList><ShellVisuals DefaultDisplayName="Farm" StoreLogo="Logo.png" Square480x480Logo="Big.png"/></Game>"#;
        assert_eq!(xbox_config(config), Some(("Maker.Farm".into(), Some("farm.exe".into()), "Farm".into(), Some("Big.png".into()))));
    }

    /// Prints only numbers, because the list belongs to the user.
    #[test]
    #[ignore = "reads the games of this computer"]
    fn finds_the_games_of_this_computer() {
        let start = std::time::Instant::now();
        let games = installed_games(true);
        for store in ["Steam", "Epic Games", "GOG", "Xbox"] {
            let of: Vec<_> = games.iter().filter(|game| game.store == store).collect();
            println!("{store}: {}, with a program {}, with a cover {}, played {}", of.len(), of.iter().filter(|game| game.program.is_some()).count(), of.iter().filter(|game| game.cover.is_some()).count(), of.iter().filter(|game| game.played > 0).count());
        }
        println!("{} ms", start.elapsed().as_millis());
    }
}
