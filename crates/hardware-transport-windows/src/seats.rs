//! Numbers of the connected modules. Two modules of one kind differ only in their numbers, so a number has to stay with its module.

use std::collections::HashMap;

/// More than this many modules of one kind would not fit into the numbers of the keys.
const LIMIT: usize = 8;

/// The same module has the same key after it is connected again, also in another place. It does not show the serial number.
pub fn key_of(product_id: u16, identity: &str) -> String {
    // FNV-1a, because the result has to be the same in every version of the program.
    let hash = format!("{product_id:04x}{identity}").bytes().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3));
    format!("{hash:016x}")
}

/// The modules of each kind in the order of their numbers.
#[derive(Default)]
pub struct Seats(HashMap<u16, Vec<String>>);

impl Seats {
    /// Gives a number to each new module. It takes the one of a module that is gone, so a replaced module works like the old one.
    pub fn seat(&mut self, product_id: u16, present: &[String]) {
        let seats = self.0.entry(product_id).or_default();
        for key in present {
            if seats.contains(key) { continue; }
            match seats.iter().position(|old| !present.contains(old)) {
                Some(free) => seats[free] = key.clone(),
                None if seats.len() < LIMIT => seats.push(key.clone()),
                None => {}
            }
        }
    }

    pub fn of(&self, product_id: u16, key: &str) -> Option<u8> { self.keys(product_id).iter().position(|own| own == key).and_then(|seat| u8::try_from(seat).ok()) }

    pub fn keys(&self, product_id: u16) -> &[String] { self.0.get(&product_id).map_or(&[], Vec::as_slice) }
}

/// `keys` for the first module of its kind, `keys.2` for the next one.
pub fn device_name(kind: &str, seat: u8) -> String { if seat == 0 { kind.into() } else { format!("{kind}.{}", u16::from(seat) + 1) } }

pub fn read_name(name: &str) -> Option<(&str, u8)> {
    let Some((kind, number)) = name.split_once('.') else { return Some((name, 0)) };
    let number: usize = number.parse().ok()?;
    (2..=LIMIT).contains(&number).then_some((kind, (number - 1) as u8))
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEYS: u16 = 0x01FE;
    fn present(seats: &mut Seats, keys: &[&str]) -> Vec<Option<u8>> {
        seats.seat(KEYS, &keys.iter().map(|key| key.to_string()).collect::<Vec<_>>());
        ["a", "b", "c"].map(|key| seats.of(KEYS, key)).to_vec()
    }

    #[test]
    fn a_module_keeps_its_number_while_another_one_is_away() {
        let mut seats = Seats::default();
        assert_eq!(present(&mut seats, &["a", "b"]), [Some(0), Some(1), None]);
        assert_eq!(present(&mut seats, &["b"]), [Some(0), Some(1), None]);
        assert_eq!(present(&mut seats, &["b", "a"]), [Some(0), Some(1), None]);
        assert_eq!(present(&mut seats, &["b", "c"]), [None, Some(1), Some(0)]);
        assert_eq!(present(&mut seats, &["b", "c", "a"]), [Some(2), Some(1), Some(0)]);
    }

    #[test]
    fn a_key_is_steady_and_hides_the_serial_number() {
        let key = key_of(KEYS, "ABCD15AA431251603100");
        assert_eq!((key.len(), key.contains("3100"), key == key_of(KEYS, "ABCD15AA431251603100"), key == key_of(0x0200, "ABCD15AA431251603100")), (16, false, true, false));
    }

    #[test]
    fn names_go_both_ways() {
        for (name, seat) in [("keys", 0), ("keys.2", 1), ("dial.8", 7)] { let (kind, read) = read_name(name).unwrap(); assert_eq!((read, device_name(kind, read).as_str()), (seat, name)); }
        for wrong in ["keys.1", "keys.9", "keys.x", "keys."] { assert_eq!(read_name(wrong), None, "{wrong}"); }
    }
}
