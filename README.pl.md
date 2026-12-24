# MasterHUB X

Otwartoźródłowe centrum sterowania modułami Cooler Master MasterHUB dla systemu Windows 11. Działa bez oprogramowania producenta. Technologie: Rust, Tauri 2, React.

[English version](README.md)

![Studio: układ modułów, biblioteka akcji i inspektor](docs/images/studio.png)

> [!NOTE]
> Projekt jest w fazie beta. Sprawdzono go na jednym zestawie modułów. Interfejs jest dostępny po polsku i po angielsku.

## Funkcje

- **Akcje** dla każdego elementu: programy, foldery, strony internetowe, skrypty, skróty klawiszowe, wpisywanie gotowego tekstu, multimedia, wyciszenie mikrofonu, przewijanie, powiększenie, głośność, jasność ekranu, blokada i usypianie komputera.
- **Głośność programu.** Fader lub pokrętło pozostaje przypisane do programu także wtedy, gdy jest on zamknięty. Jeden element może też zmieniać głośność wszystkich pozostałych programów. Podczas zmiany głośności Dial może pokazywać jego nazwę.
- **Wskaźniki, zegar, minutnik i stoper** na dialu i przyciskach: procesor, karta graficzna, pamięć, dyski, sieć i bateria.
- **Dial z wieloma funkcjami**: obrót wybiera funkcję, a naciśnięcie ją uruchamia.
- **Naciśnięcie, dwuklik i przytrzymanie** na przyciskach, pokrętłach i dialu, z regulacją czasu. Dwie akcje mogą działać na jednym przycisku na zmianę.
- **Obrót**, który przy szybkim ruchu działa mocniej albo działa w odwrotnym kierunku, ustawiany dla każdego elementu.
- **Wygodne układanie**: elementy można przeciągać, kopiować i wklejać, a nowa strona może być kopią innej.
- **Foldery i strony przycisków**: przycisk otwiera kolejny układ 15 przycisków. Foldery można zagnieżdżać, a lewy górny przycisk folderu zawsze wraca o poziom wyżej.
- **Wygląd** każdego ekranu niezależny od akcji: obrazki, około 2000 ikon, kolory, czcionki i położenie tekstu.
- **Oświetlenie** bazy oraz każdego pokrętła i fadera osobno: stałe kolory, płynący gradient, kolor fadera zależny od pozycji, kolor pokrętła zależny od głośności i inne efekty, z podglądem na żywo.
- **Makra**: kilka akcji, przerw, poziomów głośności i jasności uruchamianych jednym naciśnięciem, kroki z warunkiem, nagrywanie klawiszy i kliknięć myszy, powtarzanie.
- **Reguły**: akcja albo makro uruchamiane przez program, godzinę, odczyt komputera albo zdarzenie w OBS Studio.
- **Profile** z własnymi akcjami, stronami, obrazkami i oświetleniem. Profil i strona przycisków mogą włączać się razem z używanym programem albo według tytułu okna.
- **OBS Studio**: nagrywanie, stream, wirtualna kamera, sceny, źródła i ich głośność. Ekrany pokazują rzeczywisty stan, także czas nagrania.
- **Żądania HTTP i lokalne API**: przycisk może wywołać webhook, a inne programy na komputerze mogą uruchamiać makra i profile. [API](docs/api.md) jest domyślnie wyłączone.
- **Praca w tle** z ikoną przy zegarze i opcjonalnym startem razem z Windows.
- **Automatyczne kopie zapasowe** z przywracaniem oraz **pliki profili** do przeniesienia na inny komputer.
- **Hot-plug**: moduły można podłączać i odłączać w dowolnym momencie.

Pełna tabela sprzętu i lista ograniczeń znajdują się w [wersji angielskiej](README.md#supported-hardware).

## Instalacja

1. Pobierz plik `setup.exe` z sekcji [Releases](https://github.com/AzureVein/MasterHUB-X/releases).
2. Uruchom go i zezwól na wprowadzenie zmian. Aplikacja zostanie zainstalowana w folderze `C:\Program Files\MasterHUB X`. Instalator nie jest podpisany, dlatego Windows może wyświetlić ostrzeżenie. Wybierz **Więcej informacji**, a następnie **Uruchom mimo to**.
3. Zamknij oprogramowanie Cooler Master. Modułami powinien sterować tylko jeden program.
4. Uruchom MasterHUB X i wybierz **Połącz sprzęt**.

Aby zaktualizować aplikację, uruchom instalator nowszej wersji. Profile zostają zachowane.

## Połączenie z OBS Studio

1. W OBS Studio 28 lub nowszym otwórz **Narzędzia > Ustawienia serwera WebSocket**, zaznacz **Włącz serwer WebSocket** i zastosuj.
2. Wybierz **Pokaż informacje połączenia** i skopiuj hasło serwera.
3. W MasterHUB X otwórz **Integracje > OBS Studio**, włącz połączenie i wklej hasło.

## Uruchomienie ze źródeł

Wymagania: Windows 11, [Rust](https://rustup.rs) (MSVC) i [Node.js](https://nodejs.org) 24 lub nowszy. Przed połączeniem ze sprzętem należy zamknąć oprogramowanie Cooler Master.

```powershell
npm ci
npm run tauri dev
```

Budowanie instalatora:

```powershell
npm run tauri build -- --bundles nsis
```

Wynik znajduje się w katalogu `target/release/bundle/nsis/`.

## Licencja

Autorzy: AzureVein x Entevo. Projekt jest udostępniany na [licencji MIT](LICENSE). Ikony pochodzą z [Font Awesome Free](https://fontawesome.com/license/free) (Fonticons, Inc., [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Okienko głośności i szybkość obrotu oparto na projekcie [HubDeck](https://github.com/Przemotar/hubdeck) ([informacje o licencjach](THIRD_PARTY_NOTICES.md)). Projekt jest niezależny i nie jest powiązany z firmą Cooler Master. Nazwy produktów i znaki towarowe należą do ich właścicieli.
