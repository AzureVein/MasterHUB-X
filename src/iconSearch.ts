/** The names in the icon library are in English. Beginnings of Polish words lead to them. Without Polish letters. */
const WORDS: Record<string, string> = {
  aparat: 'camera', auto: 'car', bateri: 'battery', bezpiecz: 'shield lock', bluetooth: 'bluetooth', blyskawic: 'bolt', bomb: 'bomb', chmur: 'cloud', cisz: 'volume-xmark bell-slash',
  czapk: 'hat', czas: 'clock hourglass stopwatch', czat: 'comment message', dalej: 'forward arrow-right', deszcz: 'cloud-rain umbrella', dlon: 'hand', dodaj: 'plus', dokument: 'file', dom: 'house', drukark: 'print', druk: 'print',
  drzewo: 'tree', drzwi: 'door', dysk: 'hard-drive floppy', dzwiek: 'volume music', dzwon: 'bell phone', edyt: 'pen', ekran: 'display desktop', film: 'film video clapperboard', filtr: 'filter', flag: 'flag', folder: 'folder',
  fotel: 'couch chair', galeri: 'images', glosnik: 'volume', glosnosc: 'volume', gra: 'gamepad', gwiazd: 'star', haslo: 'key lock', ikon: 'icons', internet: 'globe wifi', jedzen: 'utensils burger', kalendarz: 'calendar', kalkulator: 'calculator',
  kamera: 'camera video', karta: 'credit-card', kaw: 'mug coffee', kciuk: 'thumbs', klawiatur: 'keyboard', klodk: 'lock', klucz: 'key wrench', kod: 'code', kolo: 'circle', komentarz: 'comment', kompas: 'compass', komputer: 'computer desktop laptop',
  kon: 'horse', koniec: 'stop flag-checkered', kopi: 'copy clone', koron: 'crown', kosz: 'trash basket', kot: 'cat', krzyz: 'xmark', ksiazk: 'book', ksiezyc: 'moon', kwiat: 'seedling leaf', lampk: 'lightbulb', list: 'list envelope', lis: 'leaf',
  lup: 'magnifying', ludz: 'users people', mail: 'envelope', map: 'map', mikrofon: 'microphone', minus: 'minus', minutnik: 'stopwatch hourglass', monitor: 'display desktop', motyw: 'palette', mysz: 'mouse', muzyk: 'music headphones', nagr: 'record video microphone circle-dot',
  napoj: 'mug bottle glass', narzedz: 'wrench screwdriver hammer toolbox', noc: 'moon', notat: 'note book clipboard', nozycz: 'scissors', nuta: 'music', obraz: 'image', obrot: 'rotate', odswiez: 'rotate arrows', odtw: 'play', ogien: 'fire', okn: 'window', oko: 'eye', olowek: 'pencil pen',
  osob: 'user person', palet: 'palette', pamiec: 'memory sd-card', pauz: 'pause', pedzel: 'paintbrush brush', petl: 'repeat', pieniad: 'money coins sack dollar', pies: 'dog', pilk: 'futbol football basketball', piorun: 'bolt', pioro: 'pen feather', plik: 'file', plus: 'plus', pobier: 'download', poczt: 'envelope inbox',
  pogod: 'cloud sun', pokoj: 'door bed', pomoc: 'question life-ring', powiadom: 'bell', prad: 'plug bolt', prawo: 'right scale', prezent: 'gift', procesor: 'microchip', program: 'window code', projekt: 'diagram', przewin: 'forward backward', pulp: 'desktop', punkt: 'location circle', puchar: 'trophy',
  pytan: 'question', rakiet: 'rocket', robot: 'robot', rower: 'bicycle', ryb: 'fish', samochod: 'car', samolot: 'plane', serc: 'heart', serwer: 'server', siec: 'network wifi', skrzyn: 'box inbox', skrypt: 'terminal code scroll', sluchawk: 'headphones headset', slonc: 'sun', smiech: 'face-laugh', smiec: 'trash', sniezyn: 'snowflake', snieg: 'snowflake',
  sprzedaz: 'cart shop tag', start: 'play power', statek: 'ship', stop: 'stop hand', stoper: 'stopwatch', strzalk: 'arrow', suwak: 'sliders', swiat: 'globe earth', swiatlo: 'lightbulb', szuk: 'magnifying', tabel: 'table', tabliczk: 'sign', tarcz: 'shield', tekst: 'font text', telefon: 'phone mobile', telewizor: 'tv', temperatur: 'temperature', termometr: 'temperature',
  toz: 'user', transmis: 'broadcast', twarz: 'face', udostepn: 'share', usmiech: 'face-smile', ustaw: 'gear sliders', usun: 'trash xmark', uwag: 'triangle-exclamation', uzytkownik: 'user', wag: 'scale weight', walizk: 'suitcase briefcase', wideo: 'video film', wiadomosc: 'message envelope comment', wiatr: 'wind fan', wiatrak: 'fan', winyl: 'record-vinyl', wlacz: 'power toggle-on', wod: 'water droplet',
  wroc: 'left arrow-left', wstecz: 'backward arrow-left', wycisz: 'volume-xmark microphone-slash', wykres: 'chart', wysl: 'paper-plane upload', wylacz: 'power toggle-off', zakup: 'cart bag', zamek: 'lock', zamknij: 'xmark', zapis: 'floppy', zarowk: 'lightbulb', zatwierdz: 'check', zdjec: 'image camera', zegar: 'clock', zembat: 'gear', zwierz: 'paw', zycie: 'heart',
};

const plain = (text: string) => text.toLowerCase().replaceAll('ł', 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

/** Tells whether an icon with these English words fits what the user typed in Polish or in English. */
export function iconFilter(search: string): (words: string) => boolean {
  const query = plain(search);
  if (!query) return () => true;
  const english = Object.entries(WORDS).filter(([word]) => query.length >= 3 && (query.startsWith(word) || word.startsWith(query))).flatMap(([, words]) => words.split(' '));
  return (words) => words.includes(query.replaceAll(' ', '-')) || english.some((term) => ` ${words}`.includes(` ${term}`) || words.includes(`-${term}`));
}
