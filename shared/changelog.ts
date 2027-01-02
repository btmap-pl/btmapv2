import { english, ukrainian } from './changelogTexts.ts';

export interface ChangelogSection {
  id: string;
  title: string;
  items: string[];
}

export interface ChangelogRelease {
  version: string;
  isLatest?: boolean;
  from: string;
  to: string;
  title: string;
  summary: string;
  sections: ChangelogSection[];
}

export const releases: ChangelogRelease[] = [
  {
    version: '2.3.3',
    isLatest: true,
    from: '2027-01-02',
    to: '2027-01-02',
    title: 'Do 10 zdjęć naraz',
    summary: 'W zakładce „Zdjęcia” na karcie stacji można dodać kilka zdjęć za jednym razem, na przykład tej samej wieży z różnych stron.',
    sections: [
      {
        id: 'zdjecia',
        title: 'Zdjęcia stacji',
        items: [
          'Do stacji można wybrać i wysłać do 10 zdjęć naraz. Każde ma własny opis i miesiąc, a to, co wspólne, da się wpisać raz dla wszystkich.',
          'Gdy w trakcie wysyłania zerwie się połączenie, wysłane zdjęcia zostają, a resztę można wysłać ponownie bez wybierania od nowa.',
        ],
      },
    ],
  },
  {
    version: '2.3.2',
    from: '2027-01-02',
    to: '2027-01-02',
    title: 'Punkt stacji rusza się tylko po kliknięciu',
    summary: 'W formularzu stacji mała mapa i punkt stacji są teraz od siebie niezależne: mapę można dowolnie przesuwać, a stacja zostaje tam, gdzie ją postawiono.',
    sections: [
      {
        id: 'formularz',
        title: 'Formularz stacji',
        items: [
          'Punkt stacji zmienia miejsce tylko po kliknięciu na mapie. Przeciąganie i przybliżanie mapy już go nie przestawia, a podwójne kliknięcie tylko przybliża.',
          'Przycisk z celownikiem pokazuje punkt stacji, gdy mapa odjechała dalej.',
          'Pod mapą jest podpowiedź, co zrobić, a po kliknięciu poza obsługiwanymi krajami informacja, dlaczego stacji nie można tam postawić.',
        ],
      },
    ],
  },
  {
    version: '2.3.1',
    from: '2027-01-02',
    to: '2027-01-02',
    title: 'Egipt na mapie i poprawki zdjęć',
    summary: 'Mapa obejmuje Egipt. Zdjęcia wysyłają się także z tabletów, które wcześniej pokazywały błąd, a oddalona mapa jest czytelniejsza.',
    sections: [
      {
        id: 'egipt',
        title: 'Egipt',
        items: [
          'Stacje w Egipcie można oglądać i dodawać: Vodafone, Orange, Etisalat i WE, z własnymi kolorami, filtrami i statystykami.',
          'Pasma do wyboru: LTE 700, 900, 1800, 2100 i 2600 TDD (B41), 5G 2600 (n41) i 3500 (n78) oraz 3G i 2G.',
          'Egipt nie publikuje wykazu stacji, więc wszystkie dodają użytkownicy, tak jak w Rumunii i na Ukrainie.',
        ],
      },
      {
        id: 'zdjecia',
        title: 'Zdjęcia',
        items: [
          'Miesiąc i rok zrobienia zdjęcia są odczytywane z pliku: w formularzu stacji, w komentarzach i w galerii. Zdjęcie, które ich nie ma zapisanych, zostaje bez daty.',
          'Dodanie wielu zdjęć nie kończy się już błędem „The requested file could not be read” na urządzeniach, które po chwili odbierają dostęp do pliku.',
        ],
      },
      {
        id: 'mapa',
        title: 'Mapa i formularz',
        items: [
          'Kropki stacji maleją, gdy oddalasz mapę. Klika się je tak samo łatwo jak wcześniej.',
          'W formularzu punkt stacji zostaje na miejscu, gdy przybliżasz i oddalasz mapę. Przesuwa go tylko przeciągnięcie mapy albo kliknięcie.',
          'Komórki 5G na 2600 MHz można dodać niezależnie od tego, czy telefon nazywa pasmo n38, czy n41.',
          'Karta stacji podaje właściwy numer pasm TDD, na przykład B38 zamiast B7.',
        ],
      },
    ],
  },
  {
    version: '2.3.0',
    from: '2027-01-01',
    to: '2027-01-02',
    title: 'Stacje z twoich tras na mapie, znaczniki z pasmami i profile',
    summary: 'Stacje złapane przez twój telefon widać na głównej mapie i można je dodać jednym kliknięciem. Nowy znacznik od razu pokazuje logo, numer i pasma, a w panelu stacji widać, kto przy niej pomógł.',
    sections: [
      {
        id: 'stacje-z-tras',
        title: 'Stacje z twoich tras',
        items: [
          'Stacje z twoich tras, których nie ma jeszcze w bazie, są na głównej mapie na czerwono, w oszacowanym miejscu. Widzisz je tylko ty i możesz je wyłączyć.',
          'Jeśli się na to zgodzisz, takie stacje zobaczą też moderatorzy: miejsce i komórki, bez twojego nicku i tras. Zgodę włączysz i wyłączysz w profilu.',
          'Na mapie i w filtrach każdy widzi, ile stacji z tras wszystkich użytkowników w danym kraju czeka na dodanie.',
          'Po kliknięciu widać, jak dokładne jest to miejsce, kierunki sektorów i komórki.',
          '„Dodaj tę stację” otwiera zwykły formularz, już wypełniony: operator, miejsce, adres, komórki i azymuty. Zostaje wybrać konstrukcję i ewentualnie coś poprawić.',
          'W Polsce nic nie jest szacowane, bo miejsca stacji są w rejestrze UKE.',
        ],
      },
      {
        id: 'mapa-i-panel',
        title: 'Mapa i panel stacji',
        items: [
          'Wybór operatora z logo w menu nad językiem, a na telefonie nad mapą. Jedno kliknięcie zostawia stacje jednej sieci.',
          'Filtr „Potwierdzone” i „Niepotwierdzone”. Można zaznaczyć jedno albo oba.',
          'Nowy znacznik do wyboru w Ustawieniach: logo sieci, numer stacji i jej pasma. Przy kilku sieciach na jednym maszcie każda ma swój wiersz.',
          'Stacja wysłana do sprawdzenia jest na mapie ze znakiem „Czeka na akceptację”. Widzisz ją od razu, a po akceptacji wszyscy.',
          'W panelu stacji widać, kto ją dodał, kto dopisał komórki, a kto zdjęcia. Osoby, których telefon ją zmierzył, są na liście tylko wtedy, gdy się na to zgodziły.',
          'W tabeli komórek obok 4G i 5G jest TAC (w 2G i 3G LAC) zamiast powtórzonego ID stacji.',
          'Linia zasięgu trzyma się drogi także na zakrętach tam, gdzie pomiary wysłała nowa aplikacja, za zgodą użytkownika.',
          'LTE 700 MHz (B28) na liście pasm dla Ukrainy.',
        ],
      },
      {
        id: 'zgloszenia-i-profile',
        title: 'Zgłoszenia i profile',
        items: [
          'Moderatorzy: od 1000 punktów za przyjęte stacje, komórki i zdjęcia można w profilu poprosić o rolę moderatora. Nadaje ją administrator.',
          'Moderator sprawdza nowe stacje, komórki, zdjęcia i komentarze innych osób. Nie decyduje o własnych zgłoszeniach, nie zmienia i nie usuwa tego, co już jest w bazie, i nie widzi kont ani tras. Każdą jego decyzję administrator może cofnąć.',
          'Administrator może poprawić zgłoszoną stację przed zatwierdzeniem. Gdy coś odrzuci, autor widzi powód w swoim profilu.',
          'Profile: zdjęcie, zmiana nicku, kraj i linki do mediów społecznościowych. Nowe zdjęcie widać po akceptacji administratora.',
          'Kliknięcie nicku w komentarzach, przy zdjęciach i w rankingu otwiera profil tej osoby.',
        ],
      },
      {
        id: 'poprawki-2-3',
        title: 'Poprawki',
        items: [
          'Po odświeżeniu strony mapa wraca tam, gdzie ją zostawiono.',
          'Przy logowaniu wielkość liter w adresie e-mail nie ma znaczenia.',
          'Okno ustawień mieści się na ekranie telefonu.',
          'Zdjęcia JPG bez końcówki pliku, które galeria w telefonie pokazuje normalnie, można już dodawać.',
          'Nazwy pól komórki w formularzu stacji są przetłumaczone także na tabletach i telefonach.',
          'Edycja stacji nie gubi już TAC komórek 5G.',
          'Ciemna mapa nie świeci już na biało, zanim wczytają się jej fragmenty.',
        ],
      },
    ],
  },
  {
    version: '2.2.1',
    from: '2027-01-01',
    to: '2027-01-01',
    title: 'Aktualizacja bezpieczeństwa',
    summary: 'Zaktualizowane biblioteki ze znanymi lukami, obrazek mapy przy udostępnianiu linku i aktualne adresy repozytorium.',
    sections: [
      {
        id: 'bezpieczenstwo-2-2-1',
        title: 'Bezpieczeństwo i poprawki',
        items: [
          'Zaktualizowane biblioteki serwera i narzędzi ze znanymi lukami.',
          'Strona gotowa dla wyszukiwarek: każda zakładka ma własny adres, tytuł i opis.',
          'Pozycje menu można otworzyć w nowej karcie, a „wstecz” działa między mapą stacji i mapą zasięgu.',
          'Cieńsze linie na mapie zasięgu: mniej więcej szerokości ulicy, na stronie i w aplikacji.',
          'Zdjęcia z iPhone’a (HEIC) można dodawać w każdej przeglądarce: w zgłoszeniu stacji, w galerii i w komentarzach.',
          'Link do btmap.pl udostępniony w mediach społecznościowych pokazuje obrazek mapy.',
          'Przyciski kodu źródłowego i zgłaszania błędów prowadzą pod aktualny adres repozytorium.',
        ],
      },
    ],
  },
  {
    version: '2.2.0',
    from: '2026-12-19',
    to: '2027-01-01',
    title: 'Analizator logów, zdjęcia stacji, wspólne maszty, zasięg według sygnału i język ukraiński',
    summary: 'Trasy z aplikacji i pliki z NetMonstera, CellMappera i Netmonitora można porównać z bazą i zgłosić z nich komórki. Stacje mają zdjęcia, komentarze i historię komórek, mapa zasięgu pokazuje siłę sygnału i technologię, a strona działa też po ukraińsku.',
    sections: [
      {
        id: 'analizator-logow',
        title: 'Analizator logów',
        items: [
          'Trasy z aplikacji BTMap Mobile na mapie: kolor sygnału, wykres RSRP, RSRQ i SNR, lista komórek, eksport CSV. Trasy widzi tylko ich właściciel.',
          'Pliki .ntm, .clf (wersja 3 i 4) i .csv z NetMonstera, CellMappera, Netmonitora i BTMap Mobile; plik zostaje w przeglądarce.',
          'Porównanie z bazą: nowe komórki, brak w bazie, inne PCI, inny kanał lub TAC. Listę można filtrować i sortować.',
          'Zaznaczone komórki można zgłosić jednym przyciskiem; administrator rozpatruje każdą osobno.',
          'Komórki są dopasowywane do stacji, a gdy dopasowanie nie jest pewne, zostają na liście bez nazwy.',
          'Poza Polską: szacowanie miejsca masztu i kierunków sektorów z własnych tras.',
        ],
      },
      {
        id: 'zasieg-sygnal',
        title: 'Mapa zasięgu według sygnału i technologii',
        items: [
          'Trzy sposoby kolorowania z legendą: sieć, siła sygnału w dBm i technologia (2G, 3G, 4G, 4G+, 5G).',
        ],
      },
      {
        id: 'karta-zdjecia',
        title: 'Karta stacji, zdjęcia i komentarze',
        items: [
          'Nowa karta stacji z logo sieci i zakładkami: specyfikacja, azymuty, komentarze i zdjęcia.',
          'Galeria ze zdjęciem głównym, podpisem i miesiącem wykonania.',
          'Zdjęcia i komentarze zatwierdza administrator; do tego czasu widzi je tylko autor.',
        ],
      },
      {
        id: 'dodawanie-stacji',
        title: 'Dodawanie stacji i wspólne maszty',
        items: [
          'Stację można dodać bez komórek, z maksymalnie 10 zdjęciami; przy komórce wystarczy samo pasmo.',
          'ID stacji nadawane automatycznie tam, gdzie nie ma numeru z rejestru.',
          'Operatorzy, pasma i właściciele konstrukcji dopasowują się do kraju pinezki.',
          'Stacje na tym samym maszcie mają jeden znacznik w kolorach operatorów.',
          'Historia pokazuje dodane, usunięte i zmienione komórki oraz ich poprzednie wartości.',
        ],
      },
      {
        id: 'jezyk-statystyki',
        title: 'Język ukraiński, statystyki i ranking',
        items: [
          'Strona po polsku, angielsku i ukraińsku; przy pierwszej wizycie wybiera język przeglądarki.',
          'Statystyki Polski, Rumunii i Ukrainy przełączane flagami.',
          'Ranking współtwórców dla osób, które wyraziły na to zgodę.',
        ],
      },
      {
        id: 'poprawki-2-2',
        title: 'Poprawki',
        items: [
          'Mapa nie przestaje działać po przerwanym zapytaniu o stacje, a po pojedynczym błędzie strona sama się odświeża.',
          'Edycja stacji otwiera formularz z jej komórkami i zdjęciami; na telefonie formularz mieści się na ekranie.',
          'Pasma z UKE nie oznaczają się jako zmienione, gdy zmieniono tylko jedną komórkę.',
        ],
      },
    ],
  },
  {
    version: '2.1.0',
    from: '2026-11-16',
    to: '2026-12-19',
    title: 'Pierwsze publiczne wydanie: mapa zasięgu, Rumunia i Ukraina, logowanie Google i BTMap na ekranie telefonu',
    summary: 'BTMap v2 startuje pod adresem btmap.pl. Doszła mapa zasięgu z pomiarów aplikacji BTMap Mobile ze statystykami pokrycia, stacje i statystyki Rumunii i Ukrainy, logowanie przez Google, wskazywanie masztu przy dodawaniu stacji oraz możliwość dodania BTMap do ekranu głównego telefonu.',
    sections: [
      {
        id: 'pwa',
        title: 'BTMap na ekranie głównym telefonu',
        items: [
          'Stronę można dodać do ekranu głównego iPhone\'a i Androida: otwiera się w osobnym oknie z ikoną BTMap, bez paska przeglądarki.',
          'Szybki start dzięki pamięci podręcznej szkieletu strony; dane stacji i mapy zawsze pochodzą z sieci.',
        ],
      },
      {
        id: 'mapa-zasiegu',
        title: 'Mapa zasięgu z pomiarów użytkowników',
        items: [
          'Kwadraty ~100 m w kolorze operatora z pomiarów aplikacji BTMap Mobile, z filtrem pasma.',
          'Statystyki pokrycia: udział zmierzonego obszaru dla operatora i pasma w Polsce, Rumunii i na Ukrainie.',
        ],
      },
      {
        id: 'rumunia-ukraina',
        title: 'Rumunia i Ukraina',
        items: [
          'Ponad 700 stacji Orange RO, Vodafone RO, Telekom RO i Digi RO oraz osobne statystyki Rumunii z podziałem na okręgi.',
          'Ukraina na mapie, w statystykach i na mapie zasięgu: Kyivstar, Vodafone UA (z 3Mob) i lifecell.',
          'Filtry, formularz dodawania stacji i wyszukiwarka dopasowują się do kraju na środku mapy.',
        ],
      },
      {
        id: 'konto-stacje',
        title: 'Konto i stacje',
        items: [
          'Logowanie przez Google, łączone z kontem o tym samym potwierdzonym adresie e-mail.',
          'Przy dodawaniu stacji z UKE można wskazać stację z bazy BTMap na tym samym maszcie.',
          'Komórki w karcie stacji w tabeli jak w NetMonsterze; nowe na zielono, zmienione na żółto przez 30 dni.',
        ],
      },
    ],
  },
  {
    version: '2.0.4',
    from: '2026-11-08',
    to: '2026-11-15',
    title: 'Wyszukiwanie 5G SA z NetMonstera, stacje Play po gNB/eNB i wysokości anten z Rejestru UKE',
    summary: 'Wyszukiwarka rozumie komórki 5G SA i LTE wklejone z NetMonstera, stacje Play można odnaleźć po numerze gNB/eNB, wysokości anten pochodzą z Rejestru Urządzeń UKE, a statystyki i formularz zgłoszeń zyskały nowy wygląd.',
    sections: [
      {
        id: 'wyszukiwarka-5g-sa',
        title: 'Wyszukiwarka komórek 5G SA i LTE',
        items: [
          'Zapytania wklejone z NetMonstera: gNB:CID 56680:35, NCI/CI (np. 14510115), prefiks PLMN (260 06) oraz pola ARFCN, PCI, TAC i RSRP.',
          'Operator i pasmo z ARFCN: w paśmie C (3,4–3,8 GHz) wyszukiwarka sama rozpoznaje operatora z bloku aukcyjnego (Plus, Play, Orange, T-Mobile).',
          'Lepsza kolejność wyników: najpierw stacje operatora z PLMN/ARFCN i stacje z 5G; poprawione zakresy NR-ARFCN operatorów w paśmie n78.',
        ],
      },
      {
        id: 'play-gnb-enb',
        title: 'Stacje Play po numerze gNB / eNB',
        items: [
          'Przypisywanie numeru gNB lub eNB z NetMonstera w karcie stacji, z moderacją zgłoszeń i punktami dla autora.',
          'Przypisanie podąża za identyfikatorem stacji operatora, więc przetrwa kolejne synchronizacje rejestru.',
          'Gdy numer nie jest jeszcze przypisany, wyszukiwarka pokazuje najbliższe stacje Play/Plus z daną technologią i pasmem wraz z odległością.',
        ],
      },
      {
        id: 'rejestr-urzadzen-mapa',
        title: 'Rejestr Urządzeń UKE i mapa',
        items: [
          'Import Rejestru Urządzeń UKE (wpisy REJ) i rzeczywiste wysokości anten zamiast wartości zakładanych; azymuty tylko z pozwoleń UKE.',
          'Usuwanie stacji, których nie ma już w rejestrze, oraz synchronizacja „wszystko albo nic” z prawidłową datą wykazu.',
          'Wszystkie radiolinie na tej samej trasie w jednym okienku, klikalne kropki stacji pod radioliniami i limit 1000 obiektów w widoku.',
          'Natychmiastowe podpowiedzi wyszukiwarki (stacje, ulice, miejscowości) i nowy pasek wyszukiwania.',
        ],
      },
      {
        id: 'statystyki-zgloszenia',
        title: 'Statystyki, audyt i zgłoszenia',
        items: [
          'Nowe widoki statystyk: przyrost sieci, rejestr UKE, radiolinie, baza BTMap i jakość danych, liczone z migawek rejestru.',
          'Audyt pokrycia ocenia każdą stację UKE; profil terenu bez zgadywania terenu i widoczności.',
          'Nowy formularz zgłoszenia stacji z logotypami operatorów i właścicieli konstrukcji (m.in. Cellnex / On Tower Poland, PKP PLK, Energa).',
          'Historia zmian tylko dla stacji BTMap; zatwierdzone zgłoszenia publikowane jako rekordy BTMap.',
        ],
      },
      {
        id: 'bezpieczenstwo-stabilnosc',
        title: 'Bezpieczeństwo i stabilność',
        items: [
          'Limit prób logowania na adres IP klienta i limit zapisów w API; błędy wewnętrzne nie trafiają do odpowiedzi.',
          'Kompresja i cache plików statycznych, lżejszy obraz API i bezpieczniejsza synchronizacja SI2PEM.',
        ],
      },
    ],
  },
  {
    version: '2.0.3',
    from: '2026-11-01',
    to: '2026-11-08',
    title: 'Najnowsze wykazy BIP UKE (listopad 2026), pełna baza Plusa, azymuty sektorów i ODU Manager',
    summary: 'Najnowsze oficjalne wykazy Rejestru Urządzeń BIP UKE ze stanem na 06.11.2026, kompletna baza 10,9 tys. stacji i 300 tys. sektorów Plusa (Polkomtel), 22 wykazy pozwoleń radiowych UKE, 38,8 tys. linii radiowych, precyzyjne azymuty sektorów oraz nowy moduł ODU Manager.',
    sections: [
      {
        id: 'bip-uke-rejestr-urzadzen-listopad',
        title: 'Rejestr Urządzeń i pozwolenia radiowe BIP UKE (listopad 2026)',
        items: [
          'Oficjalne rejestry urządzeń BIP UKE ze stanem na 6 listopada 2026 r.: zaimportowano zaktualizowane zbiory dla Orange, T-Mobile, Play (04.11.2026) oraz Plusa (28.10.2026) – ponad 768 tys. aktywnych sektorów i komórek.',
          'Pełna baza stacji bazowych Plusa (Polkomtel): włączenie 10 962 stacji i ponad 300 tys. komórek we wszystkich pasmach (GSM 900/1800, UMTS 900/2100, LTE 900/1800/2100/2600 FDD & TDD oraz 5G 700/1800/2100/2600 TDD/3500 TDD).',
          'Wszystkie 22 pliki pasmowe pozwoleń radiowych UKE (stan 26.10.2026 oraz 04.11.2026): zaimportowano 197 289 pozwoleń radiowych (w tym sieci prywatne 5G 3.8–4.2 GHz).',
          'Rzeczywiste azymuty sektorów anten: odczyt i prezentacja kątów promieniowania wiązek antenowych (np. 50° / 170° / 290°) bezpośrednio w karcie stacji i tabeli pasm.',
          'Precyzyjne daty wpisów UKE: wyświetlanie dokładnej daty dokonania wpisu (Wpis UKE: YYYY-MM-DD) z oznaczeniem nowości dla wpisów z października i listopada 2026 r.',
        ],
      },
      {
        id: 'statystyki-przyrostu-listopad',
        title: 'Zaktualizowane statystyki i wykazy przyrostu sieci',
        items: [
          'Nowe okresy w raportach wykazów: „Listopad / Październik 2026 (stan 06.11.2026)”, „Wykaz z 06.11.2026 (Orange, T-Mobile)”, „Wykaz z 04.11.2026 (Play / P4 + 5G)”, „Wykaz z 28.10.2026 (Plus / Polkomtel)” oraz „Wykaz z 26.10.2026 (Pozwolenia + Radiolinie)”.',
          'Pełna korekta zliczania sektorów w 15 kartach pasmowych: kompletne słupki i przyrosty dla wszystkich 4 operatorów.',
          'Najnowszy stan linii radiowych UKE: 38 896 linii radiowych (102 842 kanały transmisyjne) ze stanem na 26.10.2026.',
        ],
      },
      {
        id: 'odu-manager-companion',
        title: 'Nowy moduł ODU Manager (Outdoor Unit Companion)',
        items: [
          'Przygotowanie dedykowanego podprojektu „odumanager/” dla jednostek zewnętrznych LTE/5G (np. ZTE MC889, ZTE MC7010, Huawei B2368, Zyxel NR7101, Nokia FastMile, MikroTik).',
          'Planowana integracja z BTMap: odczyt parametrów sygnału RF w czasie rzeczywistym, wymuszanie pasm (Band Locking), blokowanie komórek (PCI Locking) oraz asystent nakierowania anteny na maszt.',
        ],
      },
    ],
  },
  {
    version: '2.0.2',
    from: '2026-10-24',
    to: '2026-11-01',
    title: 'Aktualizacja wykazu UKE, radiolinie, analityka sieci i ulepszenia interfejsu',
    summary: 'Najnowszy oficjalny wykaz UKE (26.10.2026), ponad 38,5 tys. linii radiowych na mapie, rozbudowane statystyki telekomunikacyjne z rozwijanym menu, pregenerowane archiwa KMZ dla Google Earth oraz precyzyjna historia stacji.',
    sections: [
      {
        id: 'synchronizacja-uke-si2pem',
        title: 'Synchronizacja rejestru UKE i pomiarów SI2PEM',
        items: [
          'Nowy wykaz pozwoleń radiowych UKE ze stanem na 26 października 2026 r. obejmujący 61 321 stacji bazowych oraz 516 965 pozwoleń GSM, UMTS, LTE i 5G.',
          'Dynamiczny parser arkuszy BIP UKE – automatyczna obsługa zmieniających się ścieżek publikacji w portalu Urzędu bez ryzyka pominięcia kolejnych wydań.',
          'Pełne dekodowanie województw z prefiksów kodów TERYT oraz koordynatów GPS – 100% stacji w bazie posiada prawidłowo przypisane województwo.',
          'Zoptymalizowana synchronizacja harmonogramu SI2PEM – inteligentny filtr dat pobiera aktualne i nadchodzące pomiary bez zbędnego pobierania setek archiwalnych stron.',
          'Ujednolicona integracja skryptów CLI „pnpm sync:uke” oraz „pnpm sync:si2pem” z natychmiastowym odświeżaniem pamięci podręcznej statystyk.',
        ],
      },
      {
        id: 'radiolinie-uke',
        title: 'Radiolinie UKE (łącza mikrofalowe punkt–punkt)',
        items: [
          'Nowa, dedykowana warstwa mapy zawierająca 38 518 oficjalnych linii radiowych w pasmach od 7 GHz do 86 GHz (E-Band) z filtrowaniem według operatora.',
          'Szczegółowa karta techniczna łącza mikrofalowego: częstotliwość, szerokość kanału, polaryzacja anteny, moc nadajnika (TX), zysk zysku energetycznego oraz dane decyzji UKE.',
          'Wektorowe logotypy i autentyczne barwy operatorów infrastruktury transmisyjnej (Orange, Play, Plus / Towerlink, T-Mobile, EmiTel, Netia, EXATEL, PGE, Tauron).',
          'Automatyczna comiesięczna synchronizacja linii radiowych z rządowego portalu otwartych danych Dane.gov.pl.',
        ],
      },
      {
        id: 'statystyki-jakosc',
        title: 'Rozbudowane statystyki telekomunikacyjne i jakość danych',
        items: [
          'Nowe rozwijane drzewko w bocznym menu nawigacyjnym: Rejestr UKE, Radiolinie UKE, Wewnętrzna baza oraz Jakość danych.',
          'Korekta matematyczna wykresów kołowych – jednoznaczny podział udziału w ogólnej puli pozwoleń (100%) z równoległą prezentacją penetracji stacji.',
          'Zaawansowane wskaźniki modernizacji sieci: stacje z agregacją LTE-Advanced (≥3 oraz ≥4 pasma), wdrożenia 5G C-Band 3.6 GHz (n78) vs 5G DSS oraz kolokacje masztów w promieniu 60 m.',
          'Pełna analityka infrastruktury radioliniowej w Polsce: podział pasm ITU, średnie i maksymalne długości przęseł oraz rozkład w 16 województwach.',
          'Dynamiczne podsumowanie bazy SQLite bez wpisanych na sztywno liczb w stopce.',
        ],
      },
      {
        id: 'pliki-kmz',
        title: 'Gotowe archiwa KMZ dla Google Earth',
        items: [
          'Dedykowany moduł „Pliki KMZ” z pregenerowanymi paczkami stacji bazowych oraz radiolinii dla aplikacji Google Earth.',
          'Wygodny podział na 16 województw, stacje nowo dodane oraz paczki ogólnopolskie z rzeczywistymi datami i rozmiarami plików na serwerze.',
          'Zoptymalizowany rozmiar archiwów KMZ z natychmiastowym pobieraniem bez obciążania bazy w czasie rzeczywistym.',
        ],
      },
      {
        id: 'historia-i-pem',
        title: 'Historia stacji bazowej i diagramy SI2PEM',
        items: [
          'Przebudowane okno osi czasu historii stacji – elegancka chronologia oparta na rzeczywistych zdarzeniach dodania i edycji komórek radiowych.',
          'Wyeliminowanie nakładania się etykiet azymutów w diagramie róży wiatrów SI2PEM przy zbliżonych kątach promieniowania anten.',
          'Nowy, czytelny identyfikator stacji współdzielonych NetWorkS! zoptymalizowany pod kątem kontrastu w motywach Dark i Light Modern.',
          'Usunięcie zbędnego boksu kalkulatora identyfikatorów komórkowych, co uporządkowało panel szczegółów stacji.',
        ],
      },
    ],
  },
  {
    version: '2.0.1',
    from: '2026-10-11',
    to: '2026-10-23',
    title: 'Baza stacji BTMap, audyt operatorów, azymuty i profile terenu',
    summary: 'Nowy interfejs Dark Modern, formularz dodawania stacji, audyt 4 operatorów w terenie, stożki azymutów anten i profil terenu ze strefami Fresnela.',
    sections: [
      {
        id: 'v201-stacje',
        title: 'Dodawanie stacji i komórek dla 4 operatorów',
        items: [
          'Przebudowany interfejs formularza dodawania i edycji stacji bazowych zgodny ze standardem frontend-design (Dark Modern, typografia Manrope, precyzyjne tabelaryczne dane RF).',
          'Dotykowy, bespoke selektor operatora z autentyczną kolorystyką marek: Orange, Play, Plus i T-Mobile z subtelnym podświetleniem glow i wskaźnikiem wyboru.',
          'Pełna weryfikacja parametrów komórek radiowych dla wszystkich 4 sieci (sprawdzanie wyłączności pasm np. B38 Plus, sugerowanie standardowych nośnych EARFCN/NR-ARFCN, walidacja PCI, CID i CLID w czasie rzeczywistym).',
          'Wygodny przycisk „Dodaj stację” w pasku narzędzi i HUDzie mapy umożliwiający szybkie otwarcie kreatora z dowolnego miejsca.',
        ],
      },
      {
        id: 'v201-audyt',
        title: 'Audyt i ocena operatorów w terenie',
        items: [
          'Nowe narzędzie oceny zasięgu i infrastruktury 4 głównych operatorów (Orange, Play, Plus, T-Mobile) w promieniu do 3 km².',
          'Obiektywna punktacja oparta na rzeczywistych parametrach: odległość od stacji, pasma pojemnościowe i zasięgowe, 5G NR/C-band, wysokość zawieszenia anten oraz ukształtowanie terenu.',
          'Pełne uwzględnienie współpracy NetworkS! – stacje i maszty współdzielone pomiędzy Orange a T-Mobile są poprawnie zaliczane dla obu sieci.',
          'Szczegółowa, rozwijana lista plusów i minusów każdego operatora wraz z rekomendacją najlepszego wyboru w danej lokalizacji.',
        ],
      },
      {
        id: 'v201-azymuty',
        title: 'Azymuty i sektory anten na mapie',
        items: [
          'Nowa warstwa „Azymuty” dostępna w panelu filtrów mapy.',
          'Wizualizacja kierunków promieniowania anten w postaci eleganckich stożków sektorowych z centralną linią celowania.',
          'Precyzyjne etykiety kątów w stopniach (np. 30°, 120°, 240°) umieszczone centralnie wewnątrz wiązki każdego sektora.',
          'Priorytetyzacja rzeczywistych azymutów odczytanych z laboratoryjnych sprawozdań pomiarowych SI2PEM (PDF).',
        ],
      },
      {
        id: 'v201-profil',
        title: 'Profil terenu i propagacja radiowa',
        items: [
          'Interaktywne narzędzie profilu wysokościowego (DEM) pomiędzy stacją bazową a dowolnie wybranym punktem na mapie.',
          'Wizualizacja linii bezpośredniej widoczności (Line of Sight) oraz pierwszej strefy Fresnela (60% i 100%) dla wybranej częstotliwości.',
          'Dokładne obliczenia tłumienia propagacyjnego w wolnej przestrzeni (FSPL) oraz tłumienia wstecznego listka anteny (28 dB Front-to-Back attenuation).',
        ],
      },
      {
        id: 'v201-interfejs',
        title: 'Interfejs, wyszukiwanie i motywy',
        items: [
          'Inteligentny pasek wyszukiwania rozszerzający się płynnie podczas wpisywania adresu.',
          'Neutralny czarny motyw ciemny oraz dopracowany jasny motyw z zapamiętywaniem wyboru.',
          'Pełna responsywność dla komputerów, tabletów i smartfonów.',
          'Rygorystyczny silnik walidacji parametrów radiowych zgodny z polskim rynkiem telekomunikacyjnym.',
        ],
      },
    ],
  },
];

/** A release in the chosen language. Links to its sections stay the same. */
export function releaseIn(release: ChangelogRelease, lang: string): ChangelogRelease {
  const text = lang === 'pl' ? undefined : (lang === 'uk' ? ukrainian[release.version] : undefined) ?? english[release.version];
  return text ? { ...release, title: text.title, summary: text.summary, sections: release.sections.map((s, i) => ({ id: s.id, ...text.sections[i] })) } : release;
}

// Backwards compatibility alias for components importing v2Changes
export const v2Changes = releases[0];
