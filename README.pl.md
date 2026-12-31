<p align="center">
  <img src="docs/images/logo.svg" width="96" height="96" alt="">
</p>

<h1 align="center">MasterHUB X</h1>

<p align="center">
  <b>Darmowe, otwartoźródłowe centrum sterowania Cooler Master MasterHUB dla Windows 11.</b><br>
  Zastępuje oprogramowanie producenta. Konto nie jest potrzebne i nic nie zbiera danych.
</p>

<p align="center">
  <a href="https://github.com/AzureVein/MasterHUB-X/releases/latest"><img alt="Najnowsza wersja" src="https://img.shields.io/github/v/release/AzureVein/MasterHUB-X?include_prereleases&label=release&color=8b5cf6"></a>
  <a href="https://github.com/AzureVein/MasterHUB-X/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/AzureVein/MasterHUB-X/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="Windows 11" src="https://img.shields.io/badge/platform-Windows%2011-555">
</p>

<h3 align="center"><a href="https://github.com/AzureVein/MasterHUB-X/releases/latest">⬇ Pobierz dla Windows</a></h3>

<p align="center">
  <a href="https://apps.microsoft.com/detail/9PN8BLC4H584"><img src="https://get.microsoft.com/images/pl%20dark.svg" width="161" alt="Pobierz z Microsoft Store"></a><br>
  <sub>Wkrótce w Microsoft Store. Link zadziała, gdy aplikacja zostanie zatwierdzona.</sub>
</p>

<p align="center"><a href="#szybki-start">Szybki start</a> · <a href="#co-potrafi">Funkcje</a> · <a href="#najczęstsze-pytania">Pytania</a> · <a href="docs/roadmap.md">Plany</a> · <a href="CHANGELOG.md">Lista zmian</a> · <a href="README.md">English version</a></p>

<p align="center">
  <img src="docs/images/clips/film.webp" width="900" alt="Cały hub: rozmowa wyciszana Dialem, otwarte okna na przyciskach, głośność programu pod przytrzymanym przyciskiem, pytanie od Claude Code z odpowiedzią na Dialu oraz strony z własnym wyglądem i światłem.">
</p>

> [!NOTE]
> Projekt jest w fazie beta. Sprawdził go autor i inni posiadacze MasterHUB. Interfejs jest dostępny po polsku i po angielsku.

**Bezpiecznie wypróbujesz.** MasterHUB X nigdy nie zapisuje oprogramowania modułów i nic w nich nie przechowuje. Oryginalny program może zostać: żeby do niego wrócić, zamknij MasterHUB X i uruchom go ponownie.

## Co potrafi

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/clips/call.webp" width="100%" alt="Zaczyna się rozmowa, a Dial wycisza mikrofon"><br>
      <b>Zaczyna się rozmowa, a Dial wycisza mikrofon</b><br>
      Jedno naciśnięcie wyłącza mikrofon, a Dial pokazuje, jak długo trwa rozmowa.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/clips/folder.webp" width="100%" alt="Przycisk otwiera kolejne przyciski"><br>
      <b>Przycisk otwiera kolejne przyciski</b><br>
      Foldery i strony, każda może mieć własny wygląd.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/clips/windows.webp" width="100%" alt="Otwarte okna na przyciskach"><br>
      <b>Otwarte okna na przyciskach</b><br>
      Z żywym obrazem. Naciśnij, a przejdziesz do okna.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/clips/hold.webp" width="100%" alt="Przytrzymaj przycisk, obróć Dial"><br>
      <b>Przytrzymaj przycisk, obróć Dial</b><br>
      Masz pod ręką głośność tego programu. Puść, a Dial wróci do swojej funkcji.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/clips/everyday.webp" width="100%" alt="Dzień w skrócie"><br>
      <b>Dzień w skrócie</b><br>
      Pogoda, najbliższe spotkanie, minutnik, zegar, stan komputera i dowolna liczba z internetu.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/clips/song.webp" width="100%" alt="Co teraz gra"><br>
      <b>Co teraz gra</b><br>
      Okładka, tytuł i czas na Dialu, na przycisku albo na kilku naraz.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/clips/obs-record.webp" width="100%" alt="OBS Studio z prawdziwym stanem"><br>
      <b>OBS Studio z prawdziwym stanem</b><br>
      Przyciski pokazują, co się nagrywa, która scena jest na wizji i który mikrofon jest wyciszony.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/clips/claude-question.webp" width="100%" alt="Odpowiadaj Claude Code z biurka"><br>
      <b>Odpowiadaj Claude Code z biurka</b><br>
      Pytanie pojawia się na Dialu. Obrót wybiera, naciśnięcie odpowiada.
    </td>
  </tr>
</table>

<p align="center"><b><a href="docs/features.pl.md">Zobacz wszystkie 157 funkcji, każdą z animacją</a></b><br><sub>Nagrane z programu na przykładowych danych. Okna obok modułów są narysowane.</sub></p>

<details>
<summary><b>Wszystko, co potrafi</b></summary>

![Studio: układ modułów, biblioteka akcji i ustawienia elementu](docs/images/studio.png)

### Sterowanie

- **Akcje** dla każdego elementu: programy, foldery, strony internetowe, skrypty, skróty klawiszowe, multimedia, zrzuty ekranu, gotowe teksty, pulpity, blokada komputera i inne.
- **Naciśnięcie, dwuklik i przytrzymanie** na przyciskach, pokrętłach i dialu. Dwie akcje mogą działać na jednym przycisku na zmianę.
- **Foldery i strony przycisków.** Przycisk otwiera kolejny układ 15 przycisków, a foldery można zagnieżdżać.
- **Dial z wieloma funkcjami**: obrót wybiera funkcję, a naciśnięcie ją uruchamia.
- **Korba**: to, co raz zrobisz na klawiaturze, powtarza każdy krok Diala, a obrót w drugą stronę to cofa.
- **Strony obrotem**: pokrętło, rolka albo Dial przechodzi po stronach, a ich zakładki można przeciągać w dowolnej kolejności.
- **Dwie strony klawisza**: dwuklik lub przytrzymanie odwraca przycisk na inny obrazek, zegar albo wskaźnik.
- **Zapamiętanie miejsca**: przytrzymany pusty przycisk dostaje stronę, folder albo program, który masz przed sobą. Strona, która nadal jest otwarta, wraca we własnej karcie.
- **Profile, które same pasują**: osobny na czas rozmowy, gotowe dla zainstalowanych programów i z galerii. Każdy można dopasować do posiadanych modułów.
- **Podpowiedzi akcji** i wypełnianie nimi wolnych przycisków, a na życzenie ramka na przycisku, który zwykle naciskasz jako następny.
- **Tryb nocny**: ciemniejsze moduły i osobny motyw, z przycisku albo o stałych godzinach.
- **Zapis w chmurze**: profile, makra, motywy, reguły i ustawienia na Twoim koncie Dysku Google, OneDrive albo Dropboksa po jednym logowaniu, takie same na wszystkich komputerach.
- **Wygodne układanie**: elementy można przeciągać, kopiować i wklejać między stronami i profilami.
- **Funkcje programów po nazwie**: 379 funkcji 21 programów, na przykład Excela, Teams, Photoshopa i DaVinci Resolve, oraz gotowe profile dla nich.
- **Jedna wyszukiwarka** (Ctrl+F) przycisków, akcji, makr i ustawień.

### Dźwięk

- **Głośność programu.** Fader lub pokrętło pozostaje przypisane do programu także wtedy, gdy jest on zamknięty.
- **Urządzenia**: przycisk zmienia głośniki lub mikrofon. Mikrofon może też działać tylko podczas trzymania przycisku.
- **Aktualny utwór** z okładką na przycisku lub dialu.

### Moduły, które same pomagają

Wszystko jest opcjonalne i domyślnie wyłączone.

- Gdy zaczyna się rozmowa, dial staje się przyciskiem wyciszenia. Jedno naciśnięcie wkleja zrzut ekranu albo otwiera pobrany plik.
- Wolne pokrętło przejmuje głośność grającego programu.
- Przytrzymany przycisk oddaje dialowi swoją wartość, na przykład głośność programu.
- Przycisk „Ktoś przyszedł” wycisza dźwięk i mikrofon oraz chowa okna. Drugie naciśnięcie przywraca okna i dźwięk.

### Ekrany i światła

- **Wygląd** każdego ekranu niezależny od akcji: obrazki, także animowane, około 2000 ikon, kolory, tła, ramki i napisy w wielu liniach. Włączona funkcja może mieć własny wygląd.
- **Motywy**: tło, styl przycisków, Dial i światło w jednym. Czterdzieści dwa są gotowe, a własne można tworzyć i przekazywać w plikach. Każda strona i każdy folder może mieć swój, a moduły pokazują motyw, zanim go użyjesz.
- **Pogoda, kalendarz i Pomodoro** na przyciskach i na Dialu, a do tego zegary innych stref czasowych i wartości spod dowolnego adresu.
- **Wskaźniki, zegar, minutnik i stoper**: procesor, karta graficzna, pamięć, dyski, sieć i bateria.
- **Oświetlenie** bazy oraz każdego pokrętła i fadera, z podglądem na żywo. Baza może ostrzegać o nagrywaniu, rozmowie lub wyciszonym mikrofonie.
- **Wygaszanie**: moduły gasną, gdy nikt nie używa komputera.

### Okna

- **Otwarte okna na przyciskach** z żywym obrazem: naciśnięcie przechodzi do okna, a przytrzymanie tylko je podgląda.
- **Karty przeglądarki** na przyciskach i na Dialu, w Chrome, Edge, Firefoksie, Operze i podobnych: naciśnięcie przechodzi do karty, a przytrzymanie ją zamyka. Okna prywatne są pomijane.
- **Układanie okien** jednym przyciskiem oraz zestawy okien, które wracają na swoje miejsca na jednym lub kilku ekranach.
- **Żywy wycinek ekranu** na przycisku, na przykład licznik albo pasek postępu.
- **Ostatnio skopiowane rzeczy** na przyciskach, wklejane jednym naciśnięciem i przypinane przytrzymaniem.
- **Wyłączanie, ponowne uruchamianie i wylogowanie** z odliczaniem, które można zatrzymać.

### Automatyzacje

- **Makra**: kilka akcji, przerw, poziomów i warunków, nagrane klawisze i kliknięcia myszy, powtarzanie.
- **Reguły**: akcja albo makro uruchamiane przez program, godzinę, odczyt komputera albo zdarzenie w OBS Studio.
- **Profile**, które zmieniają się razem z używanym programem albo tytułem jego okna.

### Integracje

- **Gry**: zainstalowane gry z okładkami na przyciskach (Steam, Epic Games, GOG i Xbox) oraz gotowe profile, które włączają się razem z grą.
- **OBS Studio**: nagrywanie, stream, bufor powtórek, wirtualna kamera, sceny, źródła i ich głośność. Przyciski pokazują rzeczywisty stan.
- **Home Assistant**: urządzenia, sceny, skrypty i czujniki na przyciskach, pokrętłach, suwakach i Dialu.
- **Twitch**: widzowie, czas transmisji i obserwujący na przyciskach, wiadomości i tryby czatu, znaczniki, klipy, reklamy oraz tytuł z kategorią jednym naciśnięciem.
- **Streamlabs Desktop**: transmisja, nagrywanie, bufor powtórek, tryb studia, sceny, źródła i ich głośność.
- **Kamera internetowa**: zoom, jasność, ostrość i ciepło na pokrętłach, z podglądem na Dialu podczas kręcenia, oraz zapamiętane ustawienia na przycisku.
- **Spotify**: polubienia, playlisty z okładkami, kolejka i urządzenia.
- **Claude, ChatGPT i Gemini**, każde jako osobna integracja: stan sesji Claude Code, Codex i Antigravity na ekranach, odpowiadanie z przycisków i Dialu, gotowe polecenia, nowe sesje i przerywanie na przyciskach, limity Claude i ChatGPT, układanie profili przez Claude i asystent w oknie, którego dostawcę zmienisz też pokrętłem. Domyślnie wyłączone. Działa przez oficjalne programy dostawców na tym komputerze i Twoje konta w nich. Awatar z aplikacji Muse może się poruszać na Dialu.
- **WhatsApp**: czat z wybranym numerem i gotową wiadomością, skróty aplikacji i liczba nieprzeczytanych czatów na przycisku. Działa z aplikacją WhatsApp dla Windows, bez logowania.
- **Żądania HTTP** z przycisku oraz [lokalne API](docs/api.md) dla innych programów. API jest domyślnie wyłączone.
- **Profile z oryginalnego MasterHUB** (pliki `.mhz`): akcje, foldery, obrazki i oświetlenie.

### Spokój

- **Automatyczne kopie zapasowe** z przywracaniem oraz pliki profili do przeniesienia na inny komputer.
- **Moduły jak na bazie**: aplikacja pokazuje każdy moduł tam, gdzie stoi, także obrócony. Moduły można podłączać i odłączać w dowolnym momencie.
- **Aktualizacje** instalowane dopiero po potwierdzeniu, z listą zmian. Można wrócić do poprzedniej wersji.
- **Powrót do pracy** po awarii programu, odłączeniu modułu i wybudzeniu komputera.
- **Praca w tle** z ikoną przy zegarze i opcjonalnym startem razem z Windows.

| Motywy | Oświetlenie |
|---|---|
| ![Motywy](docs/images/look.png) | ![Oświetlenie](docs/images/lighting.png) |
| **Makra** | **OBS Studio** |
| ![Makra](docs/images/macros.png) | ![OBS Studio](docs/images/obs.png) |

</details>

Tabela sprzętu i lista ograniczeń znajdują się w [wersji angielskiej](README.md#supported-hardware).

## Szybki start

1. **[Pobierz](https://github.com/AzureVein/MasterHUB-X/releases/latest)** plik `setup.exe` i uruchom go. Instalator nie jest podpisany, dlatego Windows może wyświetlić ostrzeżenie. Wybierz **Więcej informacji**, a następnie **Uruchom mimo to**.
2. **Zamknij oprogramowanie Cooler Master.** Modułami powinien sterować tylko jeden program.
3. **Uruchom MasterHUB X** i wybierz **Połącz sprzęt**. Następnie kliknij dowolny element na ekranie i wybierz jego akcję.

## Podstawka do druku 3D

[![Podstawka z hubem w interaktywnym projekcie](docs/images/stand.png)](https://claude.ai/artifact/7eT5PZXhYBLt4RprnjJpxB)

Podstawka na biurko z dwóch części, z czterema kątami ustawienia i bez śrub.

**[▶ Otwórz interaktywny projekt](https://claude.ai/artifact/7eT5PZXhYBLt4RprnjJpxB)**

- **Biurko do wypróbowania**: ustaw hub, naciskaj klawisze i popchnij go, żeby zobaczyć, kiedy się przechyli.
- **Próby obciążeniowe**: gdzie pracują ramka, zaczepy i podstawka.
- **Druk**: jak powstaje każda część, warstwa po warstwie.

Pliki do druku: [próbka pasowania](https://github.com/AzureVein/MasterHUB-X/raw/main/stand/1-fit-test.3mf) · [ramka](https://github.com/AzureVein/MasterHUB-X/raw/main/stand/2-frame.3mf) · [podstawka](https://github.com/AzureVein/MasterHUB-X/raw/main/stand/3-base.3mf) · [STEP](https://github.com/AzureVein/MasterHUB-X/raw/main/stand/stand.step) · [instrukcja po angielsku](stand/README.md)

Odnośniki zawsze prowadzą do najnowszej wersji. Cała podstawka została wydrukowana i jest używana. Wytrzymałość i stabilność są obliczone, a nie zmierzone, dlatego najpierw przeczytaj instrukcję.

## Połączenie z OBS Studio

1. W OBS Studio 28 lub nowszym otwórz **Narzędzia > Ustawienia serwera WebSocket**, zaznacz **Włącz serwer WebSocket** i zastosuj.
2. Wybierz **Pokaż informacje połączenia** i skopiuj hasło serwera.
3. W MasterHUB X otwórz **Integracje > OBS Studio**, włącz połączenie i wklej hasło.

## Połączenie z Twitchem

Otwórz **Integracje > Twitch**, wybierz **Zaloguj kontem Twitch** i potwierdź w przeglądarce. Strona pokazuje ten sam kod co MasterHUB X. Przycisk **Odłącz** w tym samym miejscu usuwa logowanie z komputera.

## Połączenie ze Streamlabs Desktop

1. W Streamlabs Desktop otwórz **Ustawienia > Remote Control**, pokaż kod QR, a potem szczegóły połączenia pod nim. Skopiuj **API Token**.
2. W MasterHUB X otwórz **Integracje > Streamlabs Desktop**, włącz połączenie i wklej token.

## Najczęstsze pytania

**Czy muszę odinstalować oprogramowanie Cooler Master?**
Nie. Wystarczy je zamknąć przed uruchomieniem MasterHUB X. Aby wrócić, zakończ MasterHUB X i uruchom oryginalny program.

**Czy program może uszkodzić moduły?**
MasterHUB X nie zapisuje firmware ani żadnych ustawień w modułach. Polecenia, które mogłyby to zrobić, są zabronione i opisane w [notatkach o protokole](docs/protocol.md).

**Czy mogę przenieść profile z oryginalnego programu?**
Tak. Wyeksportuj je do pliku `.mhz` i wczytaj w **Ustawieniach**. Aplikacja wypisze, co trzeba ustawić ponownie.

**Czy program wysyła jakieś dane?**
Nie ma telemetrii ani konta. Aplikacja łączy się tylko ze stroną umieszczoną na przycisku, by pobrać jej ikonę, z adresami wpisanymi w żądaniu HTTP oraz z GitHubem, by sprawdzić nową wersję i pokazać galerię, gdy ją otworzysz. Po zalogowaniu do Dysku Google, OneDrive albo Dropboksa trzyma na tym koncie Twoje profile, makra, motywy, reguły i ustawienia. Ma tam dostęp tylko do własnych plików, a nie do reszty dysku. Po połączeniu ze Spotify łączy się też ze Spotify. Po połączeniu z Twitchem pyta Twitcha o Twój kanał, tylko o to, co jest na ekranach, i wysyła to, co naciśniesz. Ze Streamlabs Desktop łączy się wyłącznie na tym komputerze. Obraz z kamery widać na Dialu, nie jest zapisywany ani wysyłany. Funkcje WhatsApp tylko otwierają odnośniki aplikacji, naciskają jej skróty i odczytują liczbę z jej ikony na pasku zadań. Numer i wiadomość z przycisku są zapisane w profilu. W integracji z Claude stan sesji i limity subskrypcji zostają na tym komputerze, a układanie profili i asystent przekazują do Claude nazwy i zawartość profili przez Twoje Claude Code, bez wpisywanych tekstów i żądań HTTP. Pobieranie ikon i sprawdzanie wersji można wyłączyć. Szczegóły są w [polityce prywatności](docs/privacy.md) (po angielsku).

**Dlaczego Windows pokazuje ostrzeżenie podczas instalacji?**
Instalator nie jest podpisany płatnym certyfikatem. Powstaje z tego repozytorium w [GitHub Actions](https://github.com/AzureVein/MasterHUB-X/actions/workflows/release.yml).

**Jak zgłosić problem?**
Wybierz **Ustawienia > Zgłoś problem**. Formularz otworzy się z wpisaną wersją i stanem modułów.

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

Autorzy: AzureVein x Entevo. Projekt jest udostępniany na [licencji MIT](LICENSE). Ikony pochodzą z [Font Awesome Free](https://fontawesome.com/license/free) (Fonticons, Inc., [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Część rozwiązań oparto na projekcie [HubDeck](https://github.com/Przemotar/hubdeck) ([informacje o licencjach](THIRD_PARTY_NOTICES.md)). Projekt jest niezależny i nie jest powiązany z firmą Cooler Master. Nazwy produktów i znaki towarowe należą do ich właścicieli.
