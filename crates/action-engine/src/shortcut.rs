/// Windows virtual-key codes of a shortcut such as `Ctrl + Shift + Z`, in the order to press them.
pub fn parse_shortcut(text: &str) -> Result<Vec<u16>, String> {
    let names: Vec<&str> = text.split('+').map(str::trim).collect();
    if names.iter().all(|name| name.is_empty()) { return Err("Ustaw skrót klawiszowy.".into()); }
    let mut keys = Vec::new();
    for (index, name) in names.iter().enumerate() {
        let key = virtual_key(name).ok_or_else(|| format!("Nieznany klawisz w skrócie: „{name}”."))?;
        if keys.contains(&key) { return Err(format!("Klawisz „{name}” powtarza się w skrócie.")); }
        if index + 1 < names.len() && !is_modifier(key) {
            return Err("W skrócie może być tylko jeden zwykły klawisz, na końcu.".into());
        }
        keys.push(key);
    }
    Ok(keys)
}

const CTRL: u16 = 0x11;
const SHIFT: u16 = 0x10;
const ALT: u16 = 0x12;
const WIN: u16 = 0x5B;

fn is_modifier(key: u16) -> bool {
    matches!(key, CTRL | SHIFT | ALT | WIN)
}

fn virtual_key(name: &str) -> Option<u16> {
    let name = name.to_uppercase();
    if let [byte @ (b'A'..=b'Z' | b'0'..=b'9')] = name.as_bytes() { return Some(u16::from(*byte)); }
    if let Some(number) = name.strip_prefix('F').and_then(|number| number.parse::<u16>().ok()) {
        return (1..=24).contains(&number).then_some(0x6F + number);
    }
    Some(match name.as_str() {
        "CTRL" | "CONTROL" => CTRL,
        "SHIFT" => SHIFT,
        "ALT" => ALT,
        "WIN" => WIN,
        "BACKSPACE" => 0x08,
        "TAB" => 0x09,
        "ENTER" => 0x0D,
        "ESC" | "ESCAPE" => 0x1B,
        "SPACJA" | "SPACE" => 0x20,
        "PAGEUP" => 0x21,
        "PAGEDOWN" => 0x22,
        "END" => 0x23,
        "HOME" => 0x24,
        "LEWO" | "LEFT" => 0x25,
        "GÓRA" | "UP" => 0x26,
        "PRAWO" | "RIGHT" => 0x27,
        "DÓŁ" | "DOWN" => 0x28,
        "PRINTSCREEN" => 0x2C,
        "INSERT" => 0x2D,
        "DELETE" => 0x2E,
        ";" => 0xBA,
        "PLUS" | "=" => 0xBB,
        "," => 0xBC,
        "MINUS" | "-" => 0xBD,
        "VOLUMEMUTE" => 0xAD,
        "VOLUMEDOWN" => 0xAE,
        "VOLUMEUP" => 0xAF,
        "." => 0xBE,
        "/" => 0xBF,
        "`" => 0xC0,
        "[" => 0xDB,
        "\\" => 0xDC,
        "]" => 0xDD,
        "'" => 0xDE,
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_common_shortcuts() {
        assert_eq!(parse_shortcut("Ctrl + Z"), Ok(vec![CTRL, 0x5A]));
        assert_eq!(parse_shortcut("VolumeUp"), Ok(vec![0xAF]));
        assert_eq!(parse_shortcut("ctrl+shift+s"), Ok(vec![CTRL, SHIFT, 0x53]));
        assert_eq!(parse_shortcut("F13"), Ok(vec![0x7C]));
        assert_eq!(parse_shortcut("Alt + F4"), Ok(vec![ALT, 0x73]));
        assert_eq!(parse_shortcut("Ctrl + Plus"), Ok(vec![CTRL, 0xBB]));
        assert_eq!(parse_shortcut("Ctrl + Dół"), Ok(vec![CTRL, 0x28]));
        assert_eq!(parse_shortcut("Win"), Ok(vec![WIN]));
    }

    #[test]
    fn understands_every_key_name_of_the_ui() {
        let names: Vec<String> = serde_json::from_str(include_str!("../../../tests/shortcut-keys.json")).unwrap();
        for name in names { assert!(parse_shortcut(&format!("Ctrl + {name}")).is_ok(), "{name}"); }
    }

    #[test]
    fn rejects_what_it_cannot_press() {
        for text in ["", " + ", "Ctrl +", "Ctrl + Foo", "Z + Ctrl", "A + B", "Ctrl + Ctrl", "F25", "F0"] {
            assert!(parse_shortcut(text).is_err(), "{text}");
        }
    }
}
