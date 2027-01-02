# Changelog BTMap

## v2.3.3 (2027-01-02)

Do 10 zdjęć naraz w zakładce „Zdjęcia”.

### Nowe
- W zakładce „Zdjęcia” na karcie stacji można wybrać i wysłać do 10 zdjęć za jednym razem. Każde ma własny opis i miesiąc, a to, co wspólne, da się wpisać raz dla wszystkich.

### Zmiany
- Gdy w trakcie wysyłania zerwie się połączenie, wysłane zdjęcia zostają, a resztę można wysłać ponownie bez wybierania od nowa.
- Limit wysyłania zdjęć jest osobny od limitu komentarzy i wynosi 60 zdjęć na 10 minut.

### Poprawki
- Klawisz Escape w formularzu zdjęcia i w podglądzie zamyka tylko to okno, a nie także kartę stacji pod spodem.

## v2.3.2 (2027-01-02)

Punkt stacji rusza się tylko po kliknięciu.

### Zmiany
- W formularzu stacji punkt zmienia miejsce tylko po kliknięciu na małej mapie. Przeciąganie i przybliżanie mapy już go nie przestawia, a podwójne kliknięcie tylko przybliża.
- Przycisk z celownikiem pokazuje punkt stacji, gdy mapa odjechała dalej.
- Pod mapą jest podpowiedź, co zrobić, a po kliknięciu poza obsługiwanymi krajami informacja, dlaczego stacji nie można tam postawić.

## v2.3.1 (2027-01-02)

Egipt na mapie i poprawki zdjęć.

### Nowe
- **Egipt.** Stacje w Egipcie można oglądać i dodawać: Vodafone, Orange, Etisalat i WE, z własnymi kolorami, filtrami, pasmami i statystykami. Egipt nie publikuje wykazu stacji, więc wszystkie dodają użytkownicy, tak jak w Rumunii i na Ukrainie.
- **Miesiąc i rok zdjęcia z pliku.** Data zrobienia jest odczytywana ze zdjęcia w formularzu stacji, w komentarzach i w galerii. Zdjęcie, które jej nie ma zapisanej, zostaje bez daty.

### Zmiany
- Kropki stacji maleją, gdy mapa jest oddalona. Klika się je tak samo łatwo jak wcześniej.

### Poprawki
- Zdjęcia są wczytywane raz, przy wybraniu. Wcześniej na niektórych tabletach wysłanie formularza kończyło się błędem „The requested file could not be read”.
- Punkt stacji w formularzu nie przeskakuje przy przybliżaniu i oddalaniu mapy.
- Komórki 5G na 2600 MHz można dodać niezależnie od tego, czy telefon nazywa pasmo n38, czy n41.
- Karta stacji podaje właściwy numer pasm TDD, na przykład B38 zamiast B7.
- Przycisk CSV i odświeżanie w statystykach mieszczą się na ekranie telefonu.

## v2.3.0 (2027-01-02)

Stacje z twoich tras na mapie, znaczniki z pasmami i profile.

### Nowe
- **Stacje z twoich tras na głównej mapie.** Stacje, które złapał twój telefon, a których nie ma jeszcze w bazie, są na mapie na czerwono, w oszacowanym miejscu. Po kliknięciu widać, jak dokładne jest to miejsce, kierunki sektorów i komórki. Widzisz je tylko ty i możesz je wyłączyć. W Polsce nic nie jest szacowane, bo miejsca stacji są w rejestrze UKE.
- **Czerwone stacje dla moderatorów, za zgodą.** Kto się na to zgodzi w profilu albo przy takiej stacji, pokaże ją też moderatorom: miejsce i komórki, bez nicku i tras.
- **Stacje do dodania.** Na mapie i w filtrach każdy widzi, ile stacji z tras wszystkich użytkowników w danym kraju nie ma jeszcze w bazie.
- **Wybór operatora z logo** w menu nad językiem, a na telefonie nad mapą. Jedno kliknięcie zostawia stacje jednej sieci.
- **Filtr „Potwierdzone” i „Niepotwierdzone”.** Można zaznaczyć jedno albo oba.
- **Dodanie takiej stacji jednym kliknięciem.** „Dodaj tę stację” otwiera zwykły formularz, już wypełniony: operator, miejsce, adres, komórki z eNB, CID, PCI, EARFCN i TAC oraz azymuty. Zostaje wybrać konstrukcję i ewentualnie coś poprawić.
- **Twoje zgłoszenia na mapie.** Stacja wysłana do sprawdzenia ma na mapie znak „Czeka na akceptację”. Widzisz ją ty, a po akceptacji wszyscy.
- **Znaczniki z pasmami.** W Ustawieniach oprócz kółek, pinezek i etykiet można wybrać znacznik z logo sieci, numerem stacji i jej pasmami. Przy kilku sieciach na jednym maszcie każda ma swój wiersz.
- **Kto pomógł przy stacji.** W panelu stacji widać, kto ją dodał, kto dopisał komórki, a kto zdjęcia. Osoby, których telefon zmierzył stację, są na liście tylko wtedy, gdy same się na to zgodzą.
- **Moderatorzy.** Od 1000 punktów za przyjęte stacje, komórki i zdjęcia można w profilu poprosić o rolę moderatora. Nadaje ją administrator. Moderator sprawdza nowe stacje, komórki, zdjęcia i komentarze innych osób. Nie decyduje o własnych zgłoszeniach, nie zmienia i nie usuwa tego, co już jest w bazie, i nie widzi kont ani tras. Każdą jego decyzję administrator może cofnąć.
- **Poprawianie zgłoszeń przed zatwierdzeniem** i **powód odrzucenia**, który autor widzi w swoim profilu.
- **Profile użytkowników:** zdjęcie, zmiana nicku, kraj i linki do mediów społecznościowych. Kliknięcie nicku otwiera profil tej osoby.

### Zmiany
- W tabeli komórek obok 4G i 5G jest **TAC** (w 2G i 3G LAC) zamiast powtórzonego ID stacji.
- Linia zasięgu trzyma się drogi także na zakrętach tam, gdzie pomiary wysłała nowa aplikacja za zgodą użytkownika.
- LTE 700 MHz (B28) jest na liście pasm dla Ukrainy.

### Poprawki
- Zdjęcia JPG, którym brakuje końcówki pliku, a które galeria w telefonie pokazuje normalnie, można już dodawać.
- Nazwy pól komórki w formularzu stacji są przetłumaczone także na tabletach i telefonach.
- Edycja stacji nie gubi TAC komórek 5G.
- Ciemna mapa nie świeci na biało, zanim wczytają się jej fragmenty.
- Po odświeżeniu strony mapa wraca tam, gdzie ją zostawiono.
- Przy logowaniu wielkość liter w adresie e-mail nie ma znaczenia.
- Historia stacji nie pokazuje już komentarzy, które czekają na akceptację.
- Okno ustawień mieści się na ekranie telefonu, a pasek nad mapą na ekranie tabletu.
- Zakładka „Changelog” jest także po angielsku, a wersja 2.3.0 po ukraińsku.

## v2.2.1 (2027-01-01)

Aktualizacja bezpieczeństwa.

### Bezpieczeństwo
- **Zaktualizowane biblioteki serwera i narzędzi** ze znanymi lukami. Najważniejsza z nich (`body-parser`) pozwalała obciążyć serwer odpowiednio przygotowanym zapytaniem.

### Poprawki
- **Strona gotowa dla wyszukiwarek.** Każda zakładka ma własny adres, tytuł i opis (np. `/btmap/stats`), są `sitemap.xml` i `robots.txt`, a nieistniejące adresy zwracają 404. Pozycje menu można otworzyć w nowej karcie, a „wstecz” działa między mapą stacji i mapą zasięgu.
- **Cieńsze linie na mapie zasięgu.** Zamiast plam szerszych niż 200 m zasięg jest linią mniej więcej szerokości ulicy, na stronie i w aplikacji. Pomiary nadal są zapisywane tylko w kwadratach po około 100 m, więc na zakrętach linia może ścinać róg.
- **Zdjęcia z iPhone'a (HEIC)** można dodawać w każdej przeglądarce: w zgłoszeniu stacji, w galerii i w komentarzach. Strona zamienia je na JPG. Zdjęcie, którego nie da się otworzyć, nie blokuje już wysłania stacji, a komunikat mówi, które to i co z nim zrobić.
- Link do btmap.pl udostępniony w mediach społecznościowych pokazuje obrazek mapy.
- Przyciski kodu źródłowego i zgłaszania błędów na stronie „O bazie stacji” prowadzą pod aktualny adres repozytorium.

## v2.2.0 (2027-01-01)

Analizator logów z tras i plików, zdjęcia i komentarze przy stacjach, wspólne maszty, historia komórek, mapa zasięgu według sygnału i technologii oraz język ukraiński.

### Analizator logów
- **Trasy z aplikacji BTMap Mobile**: mapa w kolorze sygnału, wykres RSRP, RSRQ i SNR, lista komórek, eksport CSV i usuwanie. Trasy widzi tylko ich właściciel po zalogowaniu.
- **Stacje na trasie**: komórki są dopasowywane do stacji UKE w Polsce i do stacji BTMap w innych krajach. Orange i T-Mobile rozpoznawane są po wspólnych numerach N!. Gdy dopasowanie nie jest pewne, komórka zostaje na liście bez nazwy stacji.
- **Dwie karty SIM**: trasę można przełączać między operatorami.
- **Pliki z innych aplikacji**: zamiast trasy można otworzyć plik .ntm (NetMonster, BTMap Mobile), .clf w wersji 3 lub 4 albo .csv (Netmonitor, CellMapper, BTMap). Plik zostaje w przeglądarce; do porównania z bazą trafiają numery komórek i ich położenie, nic nie jest zapisywane.
- **Porównanie z bazą**: każda komórka z trasy albo pliku ma stan: nowa na znanej stacji (zgadza się eNB lub gNB), nie ma w bazie, inne PCI, inny kanał lub TAC, w bazie. Listę można filtrować według stanu i sortować po każdej kolumnie, a różnice widać jako „w bazie → w logu”.
- **Zgłoszenia zaznaczonych komórek**: przycisk „Zrób zgłoszenie” wysyła do administracji osobne zgłoszenie dla każdej zaznaczonej komórki. Komórki już zgłoszone nie wysyłają się drugi raz.
- **Szacowanie położenia stacji** (poza Polską, bo tu położenia są w rejestrze UKE): przy komórce bez stacji w bazie można wskazać na mapie okrąg, w którym stoi maszt, i od razu zacząć dodawanie stacji. Liczone tylko z własnych tras użytkownika, w jego przeglądarce. Trasy z nowej wersji aplikacji zawierają odległość od masztu (Timing Advance): wystarczą już trzy, cztery takie pomiary z różnych miejsc. Z jednej prostej drogi wychodzą dwa miejsca, po jednym z każdej strony.
- **Kierunki sektorów**: gdy miejsce masztu jest znane do 300 m, mapa pokazuje, dokąd skierowane są jego anteny, razem z możliwym odchyleniem.

### Mapa zasięgu
- **Trzy sposoby kolorowania**: sieć (kolor operatora, jak dotąd), siła sygnału w dBm i technologia (2G, 3G, 4G, 4G+, 5G), z legendą. 4G+ pokazuje się tam, gdzie telefon łączył kilka pasm LTE; zapisuje to dopiero nowa wersja aplikacji, więc starsze pomiary są pokazane jako 4G.

### Karta stacji, zdjęcia i komentarze
- **Nowy wygląd karty**: logo sieci, adres, konstrukcja i narzędzia na górze, a specyfikacja, azymuty, komentarze i zdjęcia w osobnych zakładkach. Azymuty na tarczy mają kolor operatora i pasma każdego sektora.
- **Galeria zdjęć**: zdjęcie główne, podpis, miesiąc wykonania odczytany z pliku i podgląd na pełnym ekranie.
- **Moderacja**: nowe zdjęcia i komentarze, ich zmiany i usunięcia zatwierdza administrator. Do tego czasu widzi je tylko autor.

### Dodawanie stacji
- **Stacja bez komórek**: wystarczy miejsce i adres, komórki można dodać później. Przy komórce wystarczy samo pasmo.
- **Do 10 zdjęć** w jednym zgłoszeniu.
- **ID stacji nadawane automatycznie** tam, gdzie nie ma numeru z rejestru, np. `BT_UA_…`.
- **Kraj według mapy**: operatorzy, pasma i właściciele konstrukcji dopasowują się do miejsca pinezki. Rumunia i Ukraina mają własne listy właścicieli.
- **Ikony typów konstrukcji** i nowe typy, m.in. maszt na dachu, wieża budynku i elewacja.
- **Układ na telefon**: osobne zakładki Stacja i Komórki oraz przycisk wysyłania zawsze na ekranie.

### Wspólne maszty i historia zmian
- **Jeden maszt, kilka sieci**: stacje na tym samym maszcie mają wspólny znacznik w kolorach operatorów. Łączą się tylko wtedy, gdy autor zgłoszenia wskaże ten maszt.
- **Historia komórek**: widać dodane, usunięte i zmienione komórki oraz poprzednią i nową wartość każdego pola.

### Język, statystyki i konto
- **Ukraiński** obok polskiego i angielskiego. Przy pierwszej wizycie strona wybiera język przeglądarki. Formularz stacji jest przetłumaczony na wszystkie trzy języki.
- **Statystyki krajów** przełączane flagami.
- **Ranking współtwórców**: trasy, pomiary zasięgu i stacje, tylko dla osób, które wyraziły na to zgodę.

### Panel administratora
- **Nowy panel**: przegląd, użytkownicy, decyzje, komentarze, zasięg i synchronizacje.
- **Komórki z logów w moderacji**: karta z porównaniem wartości z bazy i z logu. Zatwierdzenie zmienia tylko tę jedną komórkę. Gdy żadna stacja nie ma tego numeru, administrator wskazuje ją na liście najbliższych albo dodaje nową.
- Zgłoszenia można przeglądać według rodzaju, a rozpatrzenie zgłoszenia nie zatrzymuje już serwera na kilka sekund.

### Poprawki
- Mapa nie przestaje działać, gdy zapytanie o stacje zostanie przerwane, a po pojedynczym błędzie strona sama się odświeża.
- Pasma stacji z UKE nie oznaczają się jako zmienione, gdy w stacji zmieniono tylko jedną komórkę.
- Liczba pasm w karcie stacji liczy pasma, a nie komórki.
- Edycja stacji BTMap otwiera formularz w trybie aktualizacji, z jej komórkami i zdjęciami.
- Mapa zasięgu przyjmuje pomiary z pasma 2 (1900 MHz) z Rumunii.
- Import radiolinii odczytuje znaki specjalne z wykazu UKE tylko raz.

## v2.1.0 (2026-12-19)

Pierwsze publiczne wydanie BTMap v2 pod adresem btmap.pl.

### Aplikacja na telefon (PWA)
- **BTMap na ekranie głównym**: stronę można dodać do ekranu głównego iPhone'a i Androida. Otwiera się wtedy w osobnym oknie bez paska przeglądarki, z ikoną BTMap, i uwzględnia wycięcia ekranu. Szkielet strony jest w pamięci telefonu, więc start jest szybki; dane stacji i mapy zawsze idą z sieci.

### Mapa zasięgu
- **Zasięg z pomiarów użytkowników** aplikacji BTMap Mobile: kwadraty ~100 m w kolorze operatora, z filtrem pasma. Kafelki nie tną już plam na krawędziach, a stacje można na tej mapie ukryć.
- **Statystyki pokrycia**: udział zmierzonego obszaru dla każdego operatora i pasma, osobno dla Polski, Rumunii i Ukrainy.

### Ukraina na mapie
- **Stacje, statystyki i mapa zasięgu Ukrainy**: Kyivstar, Vodafone UA i lifecell w ich kolorach; 3Mob liczy się jako Vodafone UA, bo korzysta z jego sieci. Ukraiński regulator nie publikuje wykazu stacji, więc są tylko dane społeczności.

### Konto
- **Logowanie przez Google**. Konto z tym samym potwierdzonym adresem e-mail zostaje połączone z kontem Google.

### Dodawanie stacji
- **Ten sam maszt**: przy dodawaniu stacji z UKE można wskazać na mapie stację z bazy BTMap na tym samym maszcie, a nowa stacja przejmie jej położenie.

### Rumunia na mapie
- **Stacje z Rumunii**: ponad 700 stacji Orange RO, Vodafone RO, Telekom RO i Digi RO z bazy NetMonstera użytkownika z Rumunii (za jego zgodą). Komórki wpisane pod kilkoma sieciami (współdzielenie RAN) trafiają do operatora, pod którym widziano je najczęściej.
- **Filtry dopasowują się do kraju** na środku mapy: w Rumunii operatorzy RO i rumuńskie pasma, bez województw; wybory, których nie ma w nowym kraju, same się czyszczą.
- **Dodawanie stacji w Rumunii**: formularz startuje w miejscu, które oglądasz, operatorzy i plan pasm zależą od kraju pinezki, walidacja sprawdza pasmo zamiast polskich zakresów operatorów.
- **Wyszukiwarka**: prefiks `226 10` wskazuje Orange RO (`226 01` Vodafone, `226 03` Telekom, `226 05` Digi).
- Rumuński regulator (ANCOM) nie publikuje wykazu stacji, więc w Rumunii są tylko dane społeczności.

### Statystyki Rumunii
- **Nowa sekcja „Rumunia”** w statystykach: liczba stacji i komórek, operatorzy RO w ich kolorach, technologie, pasma z podziałem na operatorów i stacje w każdym okręgu (județ, z kodu w nazwie stacji, np. „MM” → Maramureș). Statystyki Polski liczą tylko stacje w Polsce.
- Komórki z bazy BTMap liczą się w statystykach jako pojedyncze komórki (a nie 3 sektory), a pasma „1800 (b3)” trafiają do „1800”.

### Komórki w karcie stacji
- **Tabela jak w logu NetMonstera**: komórki z bazy BTMap w kolumnach Pasmo, Azymut, eNBID/gNBID, CLID, ECI/NCI, PCI, EARFCN (z częstotliwością MHz) i Notatki; w nagłówku technologii TAC/LAC.
- **Nowe komórki na zielono, zmienione na żółto** przez 30 dni, z datą dodania lub zmiany. Daty zapisują się przy każdej zmianie stacji; nowe pozwolenia UKE też podświetlają się na zielono.
- **Edycja stacji z bazy BTMap** zmienia ją na miejscu zamiast tworzyć kopię.

### Opcje tylko tam, gdzie działają
- Poza Polską pasek mapy, filtry i karta stacji pokazują tylko to, co ma dane: bez mapy zasięgu, warstw PEM i radiolinii, wyboru źródła UKE, CDMA/IoT, audytu operatorów i profilu terenu (wymaga parametrów anten z SI2PEM).

### Poprawki
- **Filtr pasm** obejmuje komórki z bazy BTMap zapisane jako „1800 (b3)”.
- **Karta stacji**: dla komórek społeczności zamiast pustego pola pozwolenia widać eNB:CID, PCI i EARFCN; raporty SI2PEM tylko dla stacji w Polsce.
- **Statystyki** liczą tylko stacje w Polsce.

## v2.0.4 (2026-11-15)

Wyszukiwanie komórek 5G SA prosto z NetMonstera, odnajdywanie stacji Play po gNB/eNB, rzeczywiste wysokości anten z Rejestru Urządzeń UKE, odświeżone statystyki i formularz zgłoszeń oraz seria poprawek synchronizacji, bezpieczeństwa i mapy.

### Wyszukiwarka komórek 5G SA i LTE
- **Zapytania wklejone z NetMonstera**: wyszukiwarka rozumie `gNB:CID 56680:35`, NCI/CI (np. `14510115`), prefiks PLMN (`260 06`) oraz pola `ARFCN`, `PCI`, `TAC`, `RSRP` – zbędne pola są pomijane, a numer stacji zostaje.
- **Operator i pasmo z ARFCN**: NR-ARFCN i EARFCN przeliczane są na częstotliwość i pasmo; w paśmie C (3,4–3,8 GHz) wyszukiwarka sama rozpoznaje operatora z bloku aukcyjnego (Plus, Play, Orange, T-Mobile).
- **Lepsza kolejność wyników**: najpierw stacje operatora z PLMN/ARFCN i stacje z 5G, a przy niejednoznacznym numerze podpowiedź „eNodeB / gNodeB”.
- **Poprawione zakresy n78**: zakresy NR-ARFCN operatorów w paśmie 3,6 GHz zgodne z rzeczywistym podziałem bloków.

### Stacje Play po numerze gNB / eNB
- **Przypisywanie gNB/eNB do stacji**: w karcie stacji można przypisać numer gNB lub eNB odczytany z NetMonstera; zgłoszenia przechodzą moderację (administrator zapisuje od razu, autor dostaje punkty).
- **Trwałe powiązania**: przypisanie podąża za identyfikatorem stacji operatora, więc przetrwa kolejne synchronizacje rejestru.
- **Najbliższe stacje**: gdy numer nie jest jeszcze przypisany, wyszukiwarka pokazuje najbliższe stacje Play/Plus z daną technologią i pasmem wraz z odległością, a karta stacji podpowiada przypisanie numeru.

### Rejestr Urządzeń UKE i mapa
- **Import Rejestru Urządzeń (wpisy REJ)** w ramach synchronizacji rejestru oraz **rzeczywiste wysokości anten** zamiast wartości zakładanych.
- **Azymuty anten tylko z prawdziwych źródeł** – z pozwoleń UKE, bez zgadywania.
- **Usuwanie stacji, których nie ma już w rejestrze**, synchronizacja „wszystko albo nic” z prawidłową datą wykazu oraz odczyt współrzędnych sieci prywatnych w formacie DDMMSS.
- **Radiolinie**: wszystkie linie na tej samej trasie w jednym okienku; kropki stacji pozostają klikalne pod radioliniami.
- **Limit 1000 stacji i radiolinii w widoku** oraz spokojniejsze sektory anten na mapie.
- **Natychmiastowe podpowiedzi wyszukiwarki**: stacje, ulice i miejscowości; nowy wygląd paska wyszukiwania.

### Statystyki, audyt i analiza
- **Nowe widoki statystyk**: przyrost sieci, rejestr UKE, radiolinie, baza BTMap i jakość danych; raporty przyrostu liczone z migawek rejestru.
- **Audyt pokrycia** ocenia każdą stację UKE (pomiary SI2PEM jako dodatkowy atut) i nie ocenia operatorów bez pomiarów.
- **Profil terenu i analiza** bez zgadywania terenu, sektorów i widoczności; nowy, zwarty układ panelu.
- **Okno SI2PEM**: czytelniejsza tarcza kierunków anten w kolorach operatora.

### Zgłaszanie stacji i historia
- **Nowy formularz zgłoszenia stacji**: zaokrąglony wygląd, ostylowane listy wyboru, logotypy operatorów i właścicieli konstrukcji (m.in. Cellnex / On Tower Poland, PKP PLK, Energa).
- **Historia zmian** tylko dla stacji BTMap i tylko ich zmian w BTMap; wpisy bez daty oznaczone jako nieznane.
- **Zatwierdzone zgłoszenia** publikowane jako rekordy BTMap; zdjęcia stacji do 15 MB.

### Bezpieczeństwo i stabilność
- Limit prób logowania na adres IP klienta za proxy nginx oraz limit zapisów w API.
- Błędy wewnętrzne nie trafiają do odpowiedzi API; serwer kończy pracę po nieobsłużonym wyjątku.
- Kompresja i cache plików statycznych, lżejszy obraz API, bezpieczniejsze stronicowanie harmonogramu SI2PEM.
- Standardy społeczności GitHub, polityka bezpieczeństwa, OpenSSF Scorecard, metadane cytowania i rozbudowane testy.

---

## v2.0.3 (2026-11-08)

Najnowsze wykazy Rejestru Urządzeń BIP UKE (stan na 06.11.2026), kompletna baza stacji i komórek Plusa (Polkomtel), 22 wykazy pozwoleń radiowych UKE, linie radiowe z 26.10.2026, precyzyjne azymuty sektorów anten oraz nowy moduł ODU Manager.

### Rejestr Urządzeń i pozwolenia radiowe BIP UKE (listopad 2026)
- **Oficjalne rejestry urządzeń operatorów (06.11.2026)**: zaimportowano najnowsze pliki Rejestru Urządzeń UKE: `2026-11-06_orange.xlsx`, `2026-11-06_t-mobile.xlsx`, `2026-11-04_p4.xlsx` oraz `2026-10-28_polkomtel.xlsx` – ponad 768 tys. aktywnych sektorów i komórek.
- **Kompletna baza Plusa (Polkomtel)**: włączenie do ogólnopolskiej bazy 10 962 fizycznych stacji bazowych Plusa oraz ponad 300 tys. sektorów we wszystkich pasmach (GSM, UMTS, LTE i 5G).
- **22 pliki pasmowe pozwoleń radiowych (26.10.2026 / 04.11.2026)**: zaimportowano 197 289 pozwoleń radiowych (GSM, UMTS, LTE, 5G C-Band 3.5 GHz, sieci prywatne 5G 3.8–4.2 GHz).
- **Precyzyjne azymuty sektorów**: odczyt i prezentacja rzeczywistych azymutów promieniowania anten (np. `50° / 170° / 290°`) bezpośrednio w karcie stacji i tabeli pasm.
- **Daty wpisów UKE**: wyświetlanie dokładnej daty rejestracji (`Wpis UKE: YYYY-MM-DD`) oraz odznaki nowego pozwolenia dla stacji dodanych w październiku i listopadzie 2026 r.

### Zaktualizowane statystyki i wykazy przyrostu sieci
- **Nowe okresy w raportach miesięcznych**:
  - `Listopad / Październik 2026 (stan 06.11.2026)`
  - `Wykaz z 06.11.2026 (Orange, T-Mobile)`
  - `Wykaz z 04.11.2026 (Play / P4 + 5G)`
  - `Wykaz z 28.10.2026 (Plus / Polkomtel)`
  - `Wykaz z 26.10.2026 (Pozwolenia + Radiolinie)`
- **Korekta zliczania sektorów w 15 kartach pasm**: zliczanie rzeczywistych sektorów i komórek z pełnym uwzględnieniem infrastruktury Plusa.
- **Automatyczna aktualizacja wykazu linii radiowych**: baza powiększona do 38 896 linii radiowych (102 842 kanały mikrofalowe) ze stanem na 26.10.2026.

### Nowy podprojekt ODU Manager
- **Dedykowany moduł `odumanager/`**: przygotowanie struktury pod narzędzie diagnostyczno-zarządcze dla jednostek zewnętrznych LTE/5G (ZTE MC889, ZTE MC7010, Huawei B2368, Zyxel, Nokia FastMile, MikroTik).
- **Integracja z BTMap**: planowane wymuszanie pasm (Band Locking), blokowanie komórek (PCI Locking) oraz asystent precyzyjnego nakierowania anteny na maszt.

---

## v2.0.2 (2026-11-01)

Aktualizacja rejestru UKE (26.10.2026), warstwa 38,5 tys. linii radiowych, rozbudowane statystyki telekomunikacyjne i jakość danych, gotowe archiwa KMZ dla Google Earth oraz nowa oś czasu stacji.

### Synchronizacja rejestru UKE i pomiarów SI2PEM
- **Oficjalny wykaz UKE (26.10.2026)**: zaimportowano 61 321 stacji bazowych oraz 516 965 pozwoleń radiowych (GSM, UMTS, LTE, 5G).
- **Dynamiczny parser BIP UKE**: automatyczne dopasowywanie zmieniających się ścieżek plików XLSX na stronach Biuletynu Informacji Publicznej UKE z wykluczeniem zbędnych archiwów tekstowych/CSV.
- **Prawidłowe przypisanie województw**: dekodowanie 100% lokalizacji na podstawie prefiksów TERYT oraz koordynatów GPS.
- **Optymalizacja synchronizacji SI2PEM**: pobieranie harmonogramu i planów pomiarów z inteligentnym filtrem dat i paginacją (`pageSize: 100`).
- **Narzędzia CLI**: zoptymalizowane polecenia `pnpm sync:uke` oraz `pnpm sync:si2pem` z automatycznym inwalidowaniem pamięci podręcznej statystyk.

### Radiolinie UKE (łącza mikrofalowe punkt–punkt)
- **Warstwa radiolinii**: 38 518 oficjalnych linii radiowych UKE w pasmach od 7 GHz do 86 GHz (E-Band) z filtrowaniem według operatora.
- **Szczegółowa karta techniczna przęsła**: częstotliwość, szerokość kanału, polaryzacja (V/H), moc nadajnika (TX), zysk anteny oraz dane decyzji UKE.
- **Wektorowe logotypy i barwy operatorów**: Orange, Play, Plus / Towerlink, T-Mobile, EmiTel, Netia, EXATEL, PGE, Tauron.
- **Automatyczna aktualizacja**: comiesięczna synchronizacja linii radiowych z portalu Dane.gov.pl.

### Rozbudowane statystyki telekomunikacyjne i jakość danych
- **Rozwijane podmenu w nawigacji bocznej**: Rejestr UKE, Radiolinie UKE, Wewnętrzna baza oraz Jakość danych.
- **Matematyczna korekta wykresów udziału**: jednoznaczny podział 100% pozwoleń z równoległym wskaźnikiem penetracji stacji bazowych.
- **Wskaźniki modernizacji sieci**: stacje z agregacją LTE-Advanced (≥3 oraz ≥4 pasma), wdrożenia 5G C-Band 3.6 GHz (n78) vs 5G DSS oraz kolokacje masztów w promieniu 60 m.
- **Analityka radiolinii**: podział pasm ITU, średnie i maksymalne długości przęseł oraz rozkład geograficzny w 16 województwach.
- **Dynamiczne podsumowania**: zasilane bezpośrednio z bazy danych SQLite bez zahardkodowanych wartości.

### Gotowe archiwa KMZ dla Google Earth
- **Dedykowany moduł pobieralni**: pregenerowane paczki stacji bazowych oraz radiolinii gotowe do importu do Google Earth.
- **Podział regionalny**: 16 województw, nowo dodane obiekty oraz paczki ogólnopolskie z rzeczywistymi datami generowania i rozmiarem plików.
- **Wysoka wydajność**: natychmiastowe pobieranie gotowych plików KMZ bez obciążania procesora i bazy serwera w czasie rzeczywistym.

### Historia stacji bazowej i diagramy SI2PEM
- **Oś czasu stacji**: chronologiczna prezentacja rzeczywistych zdarzeń dodania i modyfikacji stacji oraz komórek radiowych.
- **Róża wiatrów SI2PEM**: wyeliminowanie nakładania się etykiet azymutów przy zbliżonych kątach wiązek antenowych.
- **Identyfikator NetWorkS!**: odświeżona stylistyka i zoptymalizowany kontrast odznaki stacji współdzielonych w obu motywach (Dark i Light).
- **Uporządkowanie panelu**: usunięcie zbędnego boksu identyfikatorów komórkowych na rzecz czytelniejszej karty technicznej.

---

## v2.0.1 (2026-10-25)

Pełna lokalizacja w języku angielskim, audyt i ocena operatorów w terenie, stożki azymutów anten, profil terenu DEM ze strefami Fresnela oraz nowy interfejs Dark Modern.

### Dodawanie stacji i komórek dla 4 operatorów
- Przebudowany interfejs formularza dodawania i edycji stacji bazowych zgodny ze standardem frontend-design (Dark Modern, typografia Manrope, precyzyjne tabelaryczne dane RF).
- Dotykowy selektor operatora z autentyczną kolorystyką marek: Orange, Play, Plus i T-Mobile z subtelnym podświetleniem glow i wskaźnikiem wyboru.
- Pełna weryfikacja parametrów komórek radiowych dla wszystkich 4 sieci (sprawdzanie wyłączności pasm np. B38 Plus, sugerowanie standardowych nośnych EARFCN/NR-ARFCN, walidacja PCI, CID i CLID w czasie rzeczywistym).
- Wygodny przycisk „Dodaj stację” w pasku narzędzi i HUDzie mapy umożliwiający szybkie otwarcie kreatora z dowolnego miejsca.

### Audyt i ocena operatorów w terenie
- Narzędzie oceny zasięgu i infrastruktury 4 głównych operatorów (Orange, Play, Plus, T-Mobile) w promieniu do 3 km².
- Obiektywna punktacja oparta na rzeczywistych parametrach: odległość od stacji, pasma pojemnościowe i zasięgowe, 5G NR/C-band, wysokość zawieszenia anten oraz ukształtowanie terenu.
- Pełne uwzględnienie współpracy NetworkS! – stacje i maszty współdzielone pomiędzy Orange a T-Mobile są poprawnie zaliczane dla obu sieci.
- Szczegółowa, rozwijana lista plusów i minusów każdego operatora wraz z rekomendacją najlepszego wyboru w danej lokalizacji.

### Azymuty i sektory anten na mapie
- Nowa warstwa „Azymuty” dostępna w panelu filtrów mapy.
- Wizualizacja kierunków promieniowania anten w postaci eleganckich stożków sektorowych z centralną linią celowania.
- Precyzyjne etykiety kątów w stopniach (np. 30°, 120°, 240°) umieszczone centralnie wewnątrz wiązki każdego sektora.
- Priorytetyzacja rzeczywistych azymutów odczytanych z laboratoryjnych sprawozdań pomiarowych SI2PEM (PDF).

### Profil terenu i propagacja radiowa
- Interaktywne narzędzie profilu wysokościowego (DEM) pomiędzy stacją bazową a dowolnie wybranym punktem na mapie.
- Wizualizacja linii bezpośredniej widoczności (Line of Sight) oraz pierwszej strefy Fresnela (60% i 100%) dla wybranej częstotliwości.
- Dokładne obliczenia tłumienia propagacyjnego w wolnej przestrzeni (FSPL) oraz tłumienia wstecznego listka anteny (28 dB Front-to-Back attenuation).

### Interfejs i lokalizacja
- Przełącznik języka (PL / ENG) w dolnym panelu bocznym z pełnym tłumaczeniem wszystkich widoków, dialogów i narzędzi.
- Inteligentny pasek wyszukiwania rozszerzający się płynnie podczas wpisywania adresu.
- Neutralny czarny motyw ciemny oraz dopracowany jasny motyw z zapamiętywaniem wyboru.

---

## v2.0.0 (2026-10-20)

Zbiorcze zestawienie zmian w premierowej wersji BTMap v2.

### Nowy interfejs WWW
- Przebudowany układ z mapą na pierwszym planie, boczną nawigacją i wyszukiwaniem nad mapą.
- Neutralny czarny motyw ciemny oraz jasny motyw. Zapamiętywanie wybranego wyglądu.
- Zaokrąglone panele, spójne ikony i czytelna typografia.
- Układ dostosowany do komputera, tabletu i telefonu. Zwijana nawigacja na komputerze i wysuwane menu na telefonie.
- Czytelne stany ładowania, błędów i pustych wyników, obsługa klawiaturą i ograniczenie animacji zgodnie z ustawieniami urządzenia.
- Podstrona Changelog z zestawieniem zmian w v2 i bezpośrednim adresem do udostępnienia.

### Mapa i podkłady
- Wyłącznie stacje z pozwoleń UKE w mapie, wyszukiwaniu, bazie i statystykach. Usunięte źródło BTMap.
- Pojedyncze znaczniki zamiast kółek grupujących stacje. Maksymalnie 1000 stacji w widocznym obszarze na każdym poziomie przybliżenia.
- Filtrowanie przed ograniczeniem wyników. Licznik pokazuje pełną liczbę pasujących lokalizacji, a przybliżenie i filtry pozwalają zobaczyć kolejne.
- Podkłady OpenStreetMap, Satelita Esri i Mapa terenowa. Zapamiętywanie wyboru, skala mapy i oznaczenie dostawcy.
- Google Satellite dodane do wyboru podkładów. Bez skonfigurowanego klucza opcja jest wyłączona z opisem „Chwilowo niedostępne”.
- Satelita i topografia zachowują naturalne kolory także w ciemnym motywie.
- Przybliżanie, lokalizacja użytkownika i pełny ekran mapy na obsługiwanych urządzeniach. Wyszukiwanie miejscowości, adresów, ID i współrzędnych.

### Filtry i kolory operatorów
- Zwarty rozwijany panel z wyborem operatorów, technologii, pasm i województwa, licznikiem wyników i czyszczeniem ustawień.
- Wspólne kryteria mapy i bazy stacji. Operator, technologia i pasmo są sprawdzane łącznie.
- Panel bez filtrów statusu stacji, uplinku i przełącznika źródeł.
- Spójne kolory operatorów: pomarańczowy Orange, magenta T-Mobile, fioletowy Play i zielony Plus.
- Powiązanie P4 i On Tower Poland z Play oraz Polkomtelu, Aero2 i Towerlink z Plusem w kolorach i filtrach. Nazwy podmiotów ze źródła pozostają widoczne.

### Szczegóły stacji
- Nowy szeroki panel z adresem, operatorami, ID, pochodzeniem UKE, współrzędnymi GPS i województwem.
- Najważniejsze informacje o obiekcie pojawiają się tylko wtedy, gdy są dostępne.
- Raporty SI2PEM są rozdzielone według operatora. Liczba i dokumenty każdego operatora są pokazywane osobno.
- Kopiowanie współrzędnych i bezpośredniego linku do stacji z potwierdzeniem wykonania.
- Usunięte zapisane stacje oraz przyciski „Zapisz” i „Dojazd”.
- Usunięte komentarze i „Zgłoś uwagę” z panelu stacji. Specyfikacja i raporty SI2PEM pozostają na pierwszym planie.
- Wyraźna informacja, że pozwolenie UKE nie potwierdza uruchomienia stacji ani rzeczywistego zasięgu.

### Raporty i anteny SI2PEM
- Dokumenty SI2PEM powiązane ze stacją przez identyfikator i lokalizację.
- Rozwijana lista według lat, z datą, typem dokumentu, publikującym i oznaczeniem najnowszego raportu PDF.
- Raporty PDF SI2PEM otwierają osobny panel anten. Formularze zgłoszenia, również w PDF, wyszukiwarka i inne odnośniki otwierają się bezpośrednio w przeglądarce.
- Odczyt z obsługiwanych tabel PDF: modele i producenci anten, wysokości, azymuty, pasma, pochylenia, zakresy regulacji i EIRP. Schemat kierunków, zestawienie wysokości i wskazanie strony źródłowej.
- Identyczne ustawienia anten są pokazane wspólnie, a różnice między pasmami pozostają widoczne. Dostępne punkty pomiarowe można rozwinąć pod tabelą.
- Licznik obejmuje różne dostępne adresy raportów PDF, bez formularzy i wyszukiwarki. Potwierdzony brak to 0; ładowanie, błąd i niepełne dane mają odrębne oznaczenia.
- Skany i nierozpoznane układy PDF mają jawny komunikat oraz dostęp do dokumentu źródłowego. Brakujących parametrów nie zastępują przykładowe dane.

### Pomiary PEM na mapie
- Opcjonalna warstwa „Pomiary PEM” w filtrach, oparta na oficjalnym harmonogramie SI2PEM.
- Kwadratowe znaczniki w kolorze operatora. Po kliknięciu widoczne są wykonawca, planowany termin od–do, lokalizacja i dostępny odnośnik do źródła lub raportu.
- Pomijanie anulowanych wpisów. Pomiary znikają z warstwy po 2 dniach kalendarzowych od daty zakończenia. Błąd źródła zachowuje ostatnie poprawne dane.
- Filtr operatora obejmuje także pomiary PEM. Pozostałe kryteria opisują stacje UKE.

### Baza, statystyki i konta
- Wyszukiwanie w bazie bez konieczności wpisywania polskich znaków, paginacja, przejście do stacji na mapie i eksport bieżącej strony do CSV.
- Statystyki lokalizacji, operatorów, technologii i województw na podstawie pozwoleń UKE.
- Konta i profil użytkownika oraz historia wcześniejszych zgłoszeń. Dostęp do moderacji zależy od uprawnień konta.
- Usprawnione logowanie, profil użytkownika i moderacja dostępna zgodnie z uprawnieniami konta.
- Zgłoszenia użytkowników nie zmieniają treści pozwoleń UKE.

### Większa niezawodność
- Czytelniejsze komunikaty, gdy dane są wczytywane, niedostępne albo nie znaleziono wyników.
- Poprawione działanie mapy, filtrów, podkładów oraz listy dokumentów SI2PEM.
- Dostosowanie interfejsu do węższych ekranów i obsługi klawiaturą.
