//! Settings of the actions that arrange, show and picture windows. The same texts are in `src/windows.ts`.

/// Everything is kept in these parts of the width and the height, so that it holds on another screen and for a window of another size.
pub const WHOLE: u16 = 10_000;
/// Places on the screen are counted in these parts, because they divide into halves and thirds.
const PARTS: u16 = 12;

/// Left, top, width and height.
pub type Area = [u16; 4];

/// Where a window goes on its screen.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Place {
    Part(Area),
    /// Keeps its size.
    Middle,
    Maximized,
    NextScreen,
    Away,
}

const PLACES: [(&str, Place); 17] = [
    ("Lewa połowa", Place::Part([0, 0, 6, 12])), ("Prawa połowa", Place::Part([6, 0, 6, 12])), ("Górna połowa", Place::Part([0, 0, 12, 6])), ("Dolna połowa", Place::Part([0, 6, 12, 6])),
    ("Lewa górna ćwiartka", Place::Part([0, 0, 6, 6])), ("Prawa górna ćwiartka", Place::Part([6, 0, 6, 6])), ("Lewa dolna ćwiartka", Place::Part([0, 6, 6, 6])), ("Prawa dolna ćwiartka", Place::Part([6, 6, 6, 6])),
    ("Lewa 1/3", Place::Part([0, 0, 4, 12])), ("Środkowa 1/3", Place::Part([4, 0, 4, 12])), ("Prawa 1/3", Place::Part([8, 0, 4, 12])), ("Lewe 2/3", Place::Part([0, 0, 8, 12])), ("Prawe 2/3", Place::Part([4, 0, 8, 12])),
    ("Środek ekranu", Place::Middle), ("Cały ekran", Place::Maximized), ("Następny ekran", Place::NextScreen), ("Schowaj okno", Place::Away),
];

impl Place {
    pub(crate) fn read(name: &str) -> Result<Self, String> {
        if name.is_empty() { return Ok(PLACES[0].1); }
        PLACES.iter().find(|(known, _)| *known == name).map(|(_, place)| *place).ok_or_else(|| "Wybierz miejsce z listy.".into())
    }

    /// The place in pixels on a free area given as left, top, width and height. Neighbours meet without a gap.
    pub fn area(self, [left, top, width, height]: [i32; 4]) -> Option<[i32; 4]> {
        let Self::Part([x, y, w, h]) = self else { return None };
        let at = |from: i32, size: i32, part: u16| from + size * i32::from(part) / i32::from(PARTS);
        let (x1, y1) = (at(left, width, x), at(top, height, y));
        Some([x1, y1, at(left, width, x + w) - x1, at(top, height, y + h) - y1])
    }
}

/// A window by its number, or the nearest one of a program by its file name in lower case.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum WindowRef { Id(isize), Program(String) }

impl WindowRef {
    /// Lines after the first one are only for the screen of the key.
    pub fn read(param: &str) -> Result<Self, String> {
        let first = param.lines().next().unwrap_or_default().trim().trim_matches('"');
        if let Some(id) = first.strip_prefix('#') { return id.parse().map(Self::Id).map_err(|_| "Nie ma już tego okna.".into()); }
        let name = first.rsplit(['\\', '/']).next().unwrap_or_default().to_lowercase();
        if name.is_empty() { return Err("Wybierz program.".into()); }
        if !name.ends_with(".exe") { return Err("Wybierz plik programu z końcówką .exe.".into()); }
        Ok(Self::Program(name))
    }
}

/// What a live picture shows.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Shape {
    Window(WindowRef),
    /// Counted from 1, the main one first.
    Screen(u8),
}

fn read_area(text: &str) -> Option<Area> {
    let numbers: Vec<u16> = text.split(' ').map(str::parse).collect::<Result<_, _>>().ok()?;
    let area: Area = numbers.try_into().ok()?;
    let [x, y, w, h] = area.map(u32::from);
    (w > 0 && h > 0 && x + w <= WHOLE.into() && y + h <= WHOLE.into()).then_some(area)
}

/// The screen or the program, and in the second line the part of it.
pub fn read_part(param: &str) -> Result<(Shape, Area), String> {
    // The third line is only for the window: when the key warns that nothing changes.
    let mut lines = param.split('\n');
    let (source, area) = (lines.next().unwrap_or_default(), lines.next().ok_or("Wybierz fragment ekranu.")?);
    let shape = match source.trim().parse::<u8>() { Ok(screen) if screen > 0 => Shape::Screen(screen), _ => Shape::Window(WindowRef::read(source)?) };
    Ok((shape, read_area(area.trim()).ok_or("Wybierz fragment ekranu.")?))
}

/// A window of a set.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KeptWindow {
    /// Full path, so that a closed program can be started.
    pub program: String,
    pub screen: u8,
    /// On the free part of the screen.
    pub area: Area,
    pub maximized: bool,
}

const OTHERS_AWAY: &str = "Schowaj pozostałe";
const MAXIMIZED: &str = "max";

impl KeptWindow {
    fn read(line: &str) -> Option<Self> {
        let mut parts = line.split('\t');
        let (program, screen, area) = (parts.next()?.trim(), parts.next()?.parse().ok().filter(|screen| *screen > 0)?, read_area(parts.next()?)?);
        if !program.to_lowercase().ends_with(".exe") { return None; }
        Some(Self { program: program.into(), screen, area, maximized: parts.next() == Some(MAXIMIZED) })
    }

    pub fn line(&self) -> String {
        let [x, y, w, h] = self.area;
        format!("{}\t{}\t{x} {y} {w} {h}\t{}", self.program, self.screen, if self.maximized { MAXIMIZED } else { "" })
    }
}

/// What happens to the other windows, and then a window in each line. The one in front comes first.
pub(crate) fn read_set(param: &str) -> Result<(bool, Vec<KeptWindow>), String> {
    let mut lines = param.lines();
    let others_away = lines.next().is_some_and(|first| first.trim() == OTHERS_AWAY);
    let windows: Vec<_> = lines.filter(|line| !line.trim().is_empty()).map(|line| KeptWindow::read(line).ok_or("Zapamiętaj okna tego zestawu jeszcze raz.")).collect::<Result<_, _>>()?;
    if windows.is_empty() { return Err("Ułóż okna na ekranie i zapamiętaj je w tym zestawie.".into()); }
    Ok((others_away, windows))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn places_fill_the_screen_without_a_gap() {
        let free = [-1919, 40, 1919, 1041];
        let area = |name| Place::read(name).unwrap().area(free).unwrap();
        let ([left, top, width, height], right) = (area("Lewa połowa"), area("Prawa połowa"));
        assert_eq!((left, top, height, left + width, right[0] + right[2]), (-1919, 40, 1041, right[0], 0));
        let thirds = ["Lewa 1/3", "Środkowa 1/3", "Prawa 1/3"].map(area);
        assert!(thirds.windows(2).all(|pair| pair[0][0] + pair[0][2] == pair[1][0]) && thirds[2][0] + thirds[2][2] == 0);
        assert_eq!(area("Prawe 2/3")[0], thirds[1][0]);
        assert_eq!(Place::Middle.area(free), None);
        assert!(Place::read("Gdzieś").is_err() && Place::read("") == Place::read("Lewa połowa"));
    }

    #[test]
    fn a_set_keeps_its_windows() {
        let kept = KeptWindow { program: r"C:\Program Files\OBS\obs64.exe".into(), screen: 2, area: [0, 0, 5000, 10_000], maximized: true };
        let other = KeptWindow { program: "notepad.exe".into(), maximized: false, screen: 1, ..kept.clone() };
        let lines = format!("{}\n{}", kept.line(), other.line());
        assert_eq!(read_set(&format!("Schowaj pozostałe\n{lines}")), Ok((true, vec![kept.clone(), other])));
        assert_eq!(read_set(&format!("Zostaw pozostałe\n{}\n", kept.line())), Ok((false, vec![kept])));
        for wrong in ["", "Schowaj pozostałe", "\nx.exe", "\nx.bat\t1\t0 0 1 1\t", "\nx.exe\t0\t0 0 1 1\t", "\nx.exe\t1\t9000 0 2000 1\t"] { assert!(read_set(wrong).is_err(), "{wrong}"); }
    }

    #[test]
    fn a_part_belongs_to_a_screen_or_a_program() {
        assert_eq!(read_part("1\n0 100 2500 2500"), Ok((Shape::Screen(1), [0, 100, 2500, 2500])));
        assert_eq!(read_part("C:\\x\\OBS64.exe\n0 0 10000 10000"), Ok((Shape::Window(WindowRef::Program("obs64.exe".into())), [0, 0, 10_000, 10_000])));
        assert_eq!(read_part("1\n0 100 2500 2500\n30"), Ok((Shape::Screen(1), [0, 100, 2500, 2500])));
        for wrong in ["", "1", "1\n0 0 0 5", "0\n0 0 5 5", "x\n0 0 5 5", "1\n0 0 5"] { assert!(read_part(wrong).is_err(), "{wrong}"); }
    }
}
