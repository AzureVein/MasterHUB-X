//! Reads `.mhz` files, the profiles exported by the original MasterHUB program: ZIP archives with one JSON file per profile.

use miniz_oxide::inflate::decompress_to_vec_with_limit;

/// Of all unpacked profiles together, so that a small file cannot fill the memory.
const UNPACKED_LIMIT: usize = 256 * 1024 * 1024;
const PROFILE_LIMIT: usize = 100;
/// The same name is in src/masterhub.ts.
const FORMAT: &str = "masterhub-original";

const LOCAL: [u8; 4] = *b"PK\x03\x04";
const CENTRAL: [u8; 4] = *b"PK\x01\x02";
const END: [u8; 4] = *b"PK\x05\x06";
const END_LENGTH: usize = 22;
const LONGEST_COMMENT: usize = 65535;

pub fn is_archive(bytes: &[u8]) -> bool { bytes.starts_with(&LOCAL) }

/// All profiles of the archive as one JSON text for the UI.
pub fn read(bytes: &[u8]) -> Result<String, String> {
    let mut left = UNPACKED_LIMIT;
    let mut profiles = Vec::new();
    for entry in entries(bytes).ok_or("plik jest uszkodzony")? {
        let unpacked = match entry.method {
            0 => entry.data.to_vec(),
            8 => decompress_to_vec_with_limit(entry.data, left).map_err(|_| "plik jest uszkodzony lub za duży")?,
            _ => return Err("nieznany sposób kompresji".into()),
        };
        left = left.checked_sub(unpacked.len()).ok_or("plik jest za duży")?;
        let text = String::from_utf8(unpacked).map_err(|_| "to nie jest profil MasterHUB")?;
        // Checked but not rebuilt, because the profiles are large.
        serde_json::from_str::<serde::de::IgnoredAny>(&text).map_err(|_| "to nie jest profil MasterHUB")?;
        profiles.push(text);
    }
    if profiles.is_empty() { return Err("w pliku nie ma żadnego profilu".into()); }
    Ok(format!(r#"{{"format":"{FORMAT}","profiles":[{}]}}"#, profiles.join(",")))
}

struct Entry<'a> { method: u16, data: &'a [u8] }

/// `None` when any part of the archive does not make sense.
fn entries(bytes: &[u8]) -> Option<Vec<Entry<'_>>> {
    let part = |start: usize, length: usize| bytes.get(start..start.checked_add(length)?);
    let number = |start: usize| part(start, 2).map(|two| usize::from(u16::from_le_bytes([two[0], two[1]])));
    let long = |start: usize| part(start, 4).and_then(|four| usize::try_from(u32::from_le_bytes([four[0], four[1], four[2], four[3]])).ok());

    let last = bytes.len().checked_sub(END_LENGTH)?;
    let end = (last.saturating_sub(LONGEST_COMMENT)..=last).rev().find(|start| bytes[*start..].starts_with(&END))?;
    let count = number(end + 10)?;
    if count > PROFILE_LIMIT { return None; }
    let mut at = long(end + 16)?;
    let mut found = Vec::new();
    for _ in 0..count {
        if part(at, 4)? != CENTRAL { return None; }
        let (method, packed, local) = (number(at + 10)?, long(at + 20)?, long(at + 42)?);
        let name = number(at + 28)?;
        // Folders have a name that ends with a slash.
        let folder = part(at + 46, name)?.ends_with(b"/");
        at += 46 + name + number(at + 30)? + number(at + 32)?;
        if folder { continue; }
        if part(local, 4)? != LOCAL { return None; }
        let data = local + 30 + number(local + 26)? + number(local + 28)?;
        found.push(Entry { method: method as u16, data: part(data, packed)? });
    }
    Some(found)
}

#[cfg(test)]
mod tests {
    use super::*;
    use miniz_oxide::deflate::compress_to_vec;

    /// A ZIP file as other programs write it. The checksums are left out, because they are not read.
    fn archive(files: &[(&str, &str, bool)]) -> Vec<u8> {
        let (mut bytes, mut central) = (Vec::new(), Vec::new());
        for (name, text, packed) in files {
            let data = if *packed { compress_to_vec(text.as_bytes(), 6) } else { text.as_bytes().to_vec() };
            let sizes = [(data.len() as u32).to_le_bytes(), (text.len() as u32).to_le_bytes()].concat();
            let method = [if *packed { 8 } else { 0 }, 0];
            let (offset, name_length) = ((bytes.len() as u32).to_le_bytes(), (name.len() as u16).to_le_bytes());
            bytes.extend([&LOCAL[..], &[20, 0, 0, 0], &method, &[0; 8], &sizes, &name_length, &[0; 2], name.as_bytes(), &data].concat());
            central.extend([&CENTRAL[..], &[20, 0, 20, 0, 0, 0], &method, &[0; 8], &sizes, &name_length, &[0; 12], &offset, name.as_bytes()].concat());
        }
        let count = (files.len() as u16).to_le_bytes();
        let end = [&END[..], &[0; 4], &count, &count, &(central.len() as u32).to_le_bytes(), &(bytes.len() as u32).to_le_bytes(), &[0; 2]].concat();
        [bytes, central, end].concat()
    }

    #[test]
    fn profiles_are_unpacked_into_one_text() {
        let file = archive(&[("profile1_X", r#"{"profileName":"Dom ąę"}"#, true), ("folder/", "", false), ("profile2_X", r#"{"profileName":"B"}"#, false)]);
        assert!(is_archive(&file));
        assert_eq!(read(&file).unwrap(), r#"{"format":"masterhub-original","profiles":[{"profileName":"Dom ąę"},{"profileName":"B"}]}"#);
    }

    /// Run with the path of a file exported by the original program in `MASTERHUBX_MHZ_PATH`.
    #[test]
    #[ignore = "needs an exported profile"]
    fn an_exported_file_can_be_read() {
        let text = read(&std::fs::read(std::env::var("MASTERHUBX_MHZ_PATH").unwrap()).unwrap()).unwrap();
        let value: serde_json::Value = serde_json::from_str(&text).unwrap();
        println!("{} profiles, {} bytes", value["profiles"].as_array().unwrap().len(), text.len());
    }

    #[test]
    fn a_comment_at_the_end_does_not_matter() {
        let mut file = archive(&[("a", "{}", true)]);
        let length = file.len();
        file[length - 2] = 3;
        file.extend(b"abc");
        assert!(read(&file).is_ok());
    }

    #[test]
    fn a_damaged_file_is_refused() {
        let file = archive(&[("a", r#"{"profileName":"A"}"#, true)]);
        for end in [0, 4, 30, file.len() - 1] { assert!(read(&file[..end]).is_err(), "{end}"); }
        for at in 0..file.len() {
            let mut changed = file.clone();
            changed[at] ^= 0xFF;
            // Any answer is fine as long as nothing breaks.
            let _ = read(&changed);
        }
        assert!(read(&archive(&[("a", "to nie json", true)])).is_err());
        assert!(read(&archive(&[])).is_err());
    }
}
