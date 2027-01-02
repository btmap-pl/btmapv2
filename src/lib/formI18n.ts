import type { Lang } from './i18n';

/**
 * Texts of the station submission form, keyed by their Polish wording: [English, Ukrainian].
 * The form renders `tf('Polish text')`; a missing entry falls back to Polish.
 */
const FORM: Record<string, [string, string]> = {
  'Formularz zgłoszenia stacji': ['Station submission form', 'Форма подання станції'],
  'Ścieżka': ['Path', 'Шлях'],
  'Baza BTMap': ['BTMap database', 'База BTMap'],
  'Nowe zgłoszenie stacji': ['New station submission', 'Нове подання станції'],
  'Zgłoszenie stacji': ['Station submission', 'Подання станції'],
  'Edycja stacji': ['Editing station', 'Редагування станції'],
  'do uzupełnienia': ['to fill in', 'заповнити'],
  'Dane kompletne': ['Data complete', 'Дані повні'],
  'Zamknij': ['Close', 'Закрити'],
  'Część formularza': ['Form section', 'Розділ форми'],
  'Stacja': ['Station', 'Станція'],
  'Komórki': ['Cells', 'Соти'],
  'Tryb zgłoszenia': ['Submission type', 'Тип подання'],
  'Nowa stacja': ['New station', 'Нова станція'],
  'Aktualizacja': ['Update', 'Оновлення'],
  'Operator': ['Operator', 'Оператор'],
  'Wybierz operatora sieci': ['Choose the network operator', 'Виберіть оператора мережі'],
  'Kraj wynika z położenia stacji na mapie': ['The country follows the station’s position on the map', 'Країна визначається за розташуванням станції на мапі'],
  'Polska': ['Poland', 'Польща'],
  'Rumunia': ['Romania', 'Румунія'],
  'Ukraina': ['Ukraine', 'Україна'],
  'Egipt': ['Egypt', 'Єгипет'],
  'Położenie i obiekt': ['Location and structure', 'Розташування та споруда'],
  'Punkty z wykazu UKE': ['UKE registry points', 'Точки з реєстру UKE'],
  'Stacje w bazie': ['Stations in the database', 'Станції в базі'],
  'Stacje innych operatorów już dodane do bazy BTMap: kliknij jedną, aby postawić nową stację na tej samej wieży': ['Other operators’ stations already in BTMap: click one to put the new station on the same mast', 'Станції інших операторів, уже додані до BTMap: натисніть, щоб розмістити нову станцію на тій самій вежі'],
  '(szukam…)': ['(searching…)', '(шукаю…)'],
  'BTMap · zobrazowanie Esri World Imagery': ['BTMap · imagery Esri World Imagery', 'BTMap · знімки Esri World Imagery'],
  'Kliknij, aby wybrać i wypełnić stację': ['Click to pick this permit and fill in the station', 'Натисніть, щоб вибрати й заповнити станцію'],
  '✓ Wybrane pozwolenie': ['✓ Permit selected', '✓ Дозвіл вибрано'],
  'Pozwolenie radiowe UKE': ['UKE radio permit', 'Радіодозвіл UKE'],
  'Stacja w bazie': ['Station in the database', 'Станція в базі'],
  '✓ Stacja stoi na tej wieży': ['✓ The station is on this mast', '✓ Станція на цій вежі'],
  'Kliknij, aby postawić stację na tej wieży': ['Click to put the station on this mast', 'Натисніть, щоб розмістити станцію на цій вежі'],
  'Przybliż': ['Zoom in', 'Наблизити'],
  'Oddal': ['Zoom out', 'Віддалити'],
  'Pokaż punkt stacji': ['Show the station’s point', 'Показати точку станції'],
  'Kliknij na mapie miejsce, w którym stoi stacja.': ['Click the place on the map where the station stands.', 'Натисніть на мапі місце, де стоїть станція.'],
  'Na wieży z': ['On the mast with', 'На вежі з'],
  'Położenie, adres i konstrukcja przejęte z tej stacji': ['Position, address and structure taken from this station', 'Розташування, адресу й споруду взято з цієї станції'],
  'Odłącz': ['Detach', 'Від’єднати'],
  'Odłącz tę wieżę (dane zostają)': ['Detach this mast (the data stays)', 'Від’єднати вежу (дані залишаться)'],
  'Odłącz to pozwolenie': ['Detach this permit', 'Від’єднати дозвіл'],
  'Wybrano stację UKE': ['UKE station selected', 'Вибрано станцію UKE'],
  'Edytujesz stację BTMap': ['Editing a BTMap station', 'Ви редагуєте станцію BTMap'],
  'Załadowano pasma i parametry UKE': ['UKE bands and parameters loaded', 'Завантажено діапазони й параметри UKE'],
  'Wczytano obecne pasma i komórki': ['Current bands and cells loaded', 'Завантажено поточні діапазони й соти'],
  'Pobierz adres ze współrzędnych': ['Get the address from the coordinates', 'Отримати адресу за координатами'],
  'Szerokość geogr. (N)': ['Latitude (N)', 'Широта (N)'],
  'Długość geogr. (E)': ['Longitude (E)', 'Довгота (E)'],
  'Miejscowość': ['Town', 'Населений пункт'],
  'np. Poznań': ['e.g. Kraków', 'напр. Київ'],
  'Ulica': ['Street', 'Вулиця'],
  'Województwo': ['Voivodeship', 'Воєводство'],
  'Typ konstrukcji': ['Structure type', 'Тип споруди'],
  'Właściciel konstrukcji': ['Structure owner', 'Власник споруди'],
  'Opis konstrukcji': ['Structure description', 'Опис споруди'],
  'np. wieża rurowa / konstrukcja na dachu': ['e.g. tube mast / rooftop frame', 'напр. трубна вежа / конструкція на даху'],
  'Informacje ogólne o stacji': ['General station information', 'Загальна інформація про станцію'],
  'ID stacji': ['Station ID', 'ID станції'],
  'Nazwa własna': ['Own name', 'Власна назва'],
  'Łącze dosyłowe': ['Backhaul', 'Транспортна мережа'],
  'Światłowód': ['Fibre', 'Оптоволокно'],
  'Radiolinia': ['Radio link', 'Радіорелейна лінія'],
  'Nieznany': ['Unknown', 'Невідомо'],
  'Uwagi': ['Notes', 'Примітки'],
  'Uwagi dotyczące współdzielenia anten, modernizacji itp...': ['Notes on antenna sharing, upgrades and so on…', 'Примітки щодо спільного використання антен, модернізації тощо…'],
  'Układ sektorów': ['Sector layout', 'Розташування секторів'],
  'Pobierz z UKE': ['Take from UKE', 'Взяти з UKE'],
  'Pobierz azymuty z raportu SI2PEM': ['Take azimuths from the SI2PEM report', 'Взяти азимути зі звіту SI2PEM'],
  'Pobierz oficjalny raport pomiarowy SI2PEM i odczytaj azymuty anten': ['Download the official SI2PEM measurement report and read the antenna azimuths', 'Завантажити офіційний звіт SI2PEM і зчитати азимути антен'],
  'Sprawdzanie układu sektorów i pasm w raporcie SI2PEM…': ['Checking the sector and band layout in the SI2PEM report…', 'Перевірка секторів і діапазонів у звіті SI2PEM…'],
  'Brak sprawozdania pomiarowego PDF w rejestrze SI2PEM dla tej stacji.': ['There is no SI2PEM measurement report (PDF) for this station.', 'Для цієї станції немає звіту SI2PEM (PDF).'],
  'W sprawozdaniu SI2PEM nie odnaleziono azymutów anten.': ['No antenna azimuths were found in the SI2PEM report.', 'У звіті SI2PEM не знайдено азимутів антен.'],
  'Najpierw wybierz stację z mapy lub wykazu UKE, aby pobrać dane SI2PEM.': ['First pick a station on the map or from the UKE registry to get SI2PEM data.', 'Спочатку виберіть станцію на мапі або в реєстрі UKE, щоб отримати дані SI2PEM.'],
  'Najpierw wybierz stację z mapy lub wykazu UKE.': ['First pick a station on the map or from the UKE registry.', 'Спочатку виберіть станцію на мапі або в реєстрі UKE.'],
  'Dla tej stacji nie ma znanych azymutów (brak w pozwoleniach UKE i w raportach SI2PEM). Wpisz je ręcznie na podstawie obserwacji w terenie.': ['No azimuths are known for this station (none in UKE permits or SI2PEM reports). Enter them by hand from what you see on site.', 'Азимути цієї станції невідомі (немає в дозволах UKE і звітах SI2PEM). Введіть їх вручну за спостереженнями на місці.'],
  'Kliknij pasma przy danym sektorze, aby określić, które częstotliwości działają na tym kierunku (np. LTE 1800 tylko na 3 z 4 sektorów).': ['Click the bands of a sector to say which frequencies point that way (e.g. LTE 1800 on only 3 of 4 sectors).', 'Натисніть діапазони сектора, щоб указати, які частоти працюють у цьому напрямку (напр. LTE 1800 лише на 3 з 4 секторів).'],
  'Brak zdefiniowanych sektorów': ['No sectors defined', 'Сектори не визначено'],
  'Dodaj sektor': ['Add sector', 'Додати сектор'],
  'Usuń sektor': ['Remove sector', 'Видалити сектор'],
  'Wyczyść sektory': ['Clear sectors', 'Очистити сектори'],
  '3 sektory (0°, 120°, 240°)': ['3 sectors (0°, 120°, 240°)', '3 сектори (0°, 120°, 240°)'],
  '4 sektory (0°, 90°, 180°, 270°)': ['4 sectors (0°, 90°, 180°, 270°)', '4 сектори (0°, 90°, 180°, 270°)'],
  'Azymut': ['Azimuth', 'Азимут'],
  'Azymut 0-359': ['Azimuth 0-359', 'Азимут 0-359'],
  'Systemy radiowe': ['Radio systems', 'Радіосистеми'],
  'Włącz standardy obecne na stacji. Aby wyłączyć system posiadający wpisane komórki, najpierw wyczyść jego tabelę po prawej stronie.': ['Turn on the systems the station has. To turn off one that has cells, clear its table on the right first.', 'Увімкніть системи, які є на станції. Щоб вимкнути систему із сотами, спершу очистьте її таблицю праворуч.'],
  'Usuń komórki tej technologii w tabeli, aby ją wyłączyć': ['Remove this technology’s cells in the table to turn it off', 'Видаліть соти цієї технології в таблиці, щоб її вимкнути'],
  'Dokumentacja zdjęciowa': ['Photos', 'Фото'],
  'Zdjęcia stacji': ['Station photos', 'Фото станції'],
  'zostają bez zmian': ['kept as they are', 'залишаються без змін'],
  'Nowe zdjęcia': ['New photos', 'Нові фото'],
  'Załączniki': ['Attachments', 'Вкладення'],
  'Główne': ['Main', 'Головне'],
  'Zdjęcie stacji': ['Station photo', 'Фото станції'],
  'Brak załączonych zdjęć wieży lub anten': ['No photos of the mast or antennas attached', 'Немає фото вежі чи антен'],
  'Wybierz plik z dysku': ['Choose a file', 'Вибрати файл'],
  'Usuń zdjęcie': ['Remove photo', 'Видалити фото'],
  'Dodaj': ['Add', 'Додати'],
  'Trafią na stację razem ze zgłoszeniem, po akceptacji administratora.': ['They join the station with the submission, once an administrator approves it.', 'Вони з’являться на станції разом із поданням після схвалення адміністратором.'],
  'Do': ['Up to', 'До'],
  'zdjęć.': ['photos.', 'фото.'],
  'Komentarz do zgłoszenia': ['Note for the moderator', 'Коментар до подання'],
  'Źródło danych (np. odczyt z NetMonster, obserwacja w terenie)...': ['Data source (e.g. NetMonster readout, on-site observation)…', 'Джерело даних (напр. NetMonster, спостереження на місці)…'],
  'Przesyłanie zgłoszenia…': ['Sending the submission…', 'Надсилання подання…'],
  'Prześlij do moderacji': ['Send to moderation', 'Надіслати на модерацію'],
  'KONFIGURACJA KOMÓREK (OD NAJNIŻSZEGO PASMA)': ['CELL CONFIGURATION (LOWEST BAND FIRST)', 'НАЛАШТУВАННЯ СОТ (ВІД НАЙНИЖЧОГО ДІАПАЗОНУ)'],
  'Klawisze': ['Keys', 'Клавіші'],
  'przejście do kolejnej kolumny': ['next column', 'наступна колонка'],
  'poprzednia kolumna': ['previous column', 'попередня колонка'],
  'wybór pasma z listy': ['choose a band from the list', 'вибір діапазону зі списку'],
  'Aktywuj system radiowy w panelu po lewej stronie, aby skonfigurować komórki.': ['Turn on a radio system in the left panel to set up its cells.', 'Увімкніть радіосистему на панелі ліворуч, щоб налаштувати соти.'],
  'Brak komórek – kliknij „Dodaj komórkę” lub zaznacz pasmo na sektorze.': ['No cells – click “Add cell” or tick a band on a sector.', 'Немає сот – натисніть «Додати соту» або позначте діапазон у секторі.'],
  'Dodaj komórkę': ['Add cell', 'Додати соту'],
  'Operacje': ['Actions', 'Дії'],
  'Sortuj pasma rosnąco (MHz)': ['Sort bands ascending (MHz)', 'Сортувати діапазони за зростанням (МГц)'],
  'Powiel eNBID z pierwszej komórki': ['Copy the eNBID of the first cell', 'Скопіювати eNBID першої соти'],
  'Przypisz azymuty z sektorów': ['Assign azimuths from the sectors', 'Призначити азимути із секторів'],
  'Wyczyść komórki tej technologii': ['Clear this technology’s cells', 'Очистити соти цієї технології'],
  'Duplikuj komórkę': ['Duplicate cell', 'Дублювати соту'],
  'Usuń komórkę': ['Remove cell', 'Видалити соту'],
  'Pasmo': ['Band', 'Діапазон'],
  'Wybierz pasmo': ['Choose a band', 'Виберіть діапазон'],
  'Wybierz ...': ['Choose…', 'Виберіть…'],
  'Tryb': ['Mode', 'Режим'],
  'Kanał': ['Channel', 'Канал'],
  'Rodzaj': ['Type', 'Тип'],
  'macro – stacja makro, micro – mała komórka zewnętrzna, indoor – instalacja wewnętrzna': ['macro – macro site, micro – small outdoor cell, indoor – indoor system', 'macro – макростанція, micro – мала зовнішня сота, indoor – внутрішня система'],
  'Dodatkowy opis komórki...': ['Extra cell description…', 'Додатковий опис соти…'],
  'w zestawieniu': ['in the list', 'у переліку'],
  'Zgłoszenie zostało wysłane': ['Submission sent', 'Подання надіслано'],
  'Zmiany stacji': ['Changes to station', 'Зміни станції'],
  'trafiła do kolejki moderacji.': ['is waiting for moderation.', 'очікує на модерацію.'],
  'trafiły do kolejki moderacji.': ['are waiting for moderation.', 'очікують на модерацію.'],
  'Gotowe': ['Done', 'Готово'],
  'Podaj miejscowość.': ['Enter the town.', 'Вкажіть населений пункт.'],
  'Stacja musi leżeć w Polsce, w Rumunii, na Ukrainie albo w Egipcie.': ['The station must be in Poland, Romania, Ukraine or Egypt.', 'Станція має бути в Польщі, Румунії, Україні або Єгипті.'],
  'Nie udało się wysłać zgłoszenia.': ['The submission could not be sent.', 'Не вдалося надіслати подання.'],
  'Pasmo: wybierz pasmo z listy.': ['Band: choose a band from the list.', 'Діапазон: виберіть діапазон зі списку.'],
  'Firmy wieżowe': ['Tower companies', 'Вежові компанії'],
  'Operatorzy sieci': ['Network operators', 'Оператори мережі'],
  'Inne': ['Other', 'Інше'],
  // Values stored in Polish (mast types, owners, backhaul), shown translated.
  'Wieża kratowa': ['Lattice tower', 'Ґратчаста вежа'],
  'Wieża rurowa': ['Tube tower', 'Трубна вежа'],
  'Wieża strunobetonowa': ['Concrete pole tower', 'Залізобетонна вежа'],
  'Maszt z odciągami': ['Guyed mast', 'Щогла з відтяжками'],
  'Dach budynku': ['Rooftop', 'Дах будівлі'],
  'Komin': ['Chimney', 'Димар'],
  'Wieża kościoła': ['Church tower', 'Дзвіниця'],
  'Wieża ciśnień': ['Water tower', 'Водонапірна вежа'],
  'Silos / elewator': ['Silo / grain elevator', 'Силос / елеватор'],
  'Obiekt przemysłowy': ['Industrial structure', 'Промисловий об’єкт'],
  'Słup oświetleniowy / energetyczny': ['Lamp / power pole', 'Освітлювальна / електроопора'],
  'Wewnątrz budynku': ['Inside a building', 'Усередині будівлі'],
  'Inny': ['Other', 'Інше'],
  'Wieża': ['Tower', 'Вежа'],
  'Maszt': ['Mast', 'Щогла'],
  'Maszt na dachu': ['Rooftop mast', 'Щогла на даху'],
  'Wieża budynku': ['Building tower', 'Вежа будівлі'],
  'Elewacja': ['Facade', 'Фасад'],
  'Telekomunikacja i kolej': ['Telecom and rail', 'Телеком і залізниця'],
  'Energetyka': ['Power utilities', 'Енергетика'],
  'Technologia': ['Technology', 'Технологія'],
  'IoT': ['IoT', 'IoT'],
  // More form texts.
  'Na wieży stacji': ['On the mast of', 'На вежі станції'],
  'wykryto z GPS': ['detected from GPS', 'визначено за GPS'],
  'Ulica / lokalizacja': ['Street / location', 'Вулиця / місце'],
  'Konstrukcja': ['Structure', 'Споруда'],
  'Dane stacji bazowej': ['Base station details', 'Дані базової станції'],
  'Opcjonalna nazwa obiektu': ['Optional name of the site', 'Необов’язкова назва об’єкта'],
  'Sektory i azymuty': ['Sectors and azimuths', 'Сектори та азимути'],
  'Wczytaj azymuty i sektory z pozwolenia radiowego UKE': ['Load azimuths and sectors from the UKE radio permit', 'Завантажити азимути й сектори з радіодозволу UKE'],
  'Zamknij powiadomienie': ['Close the notice', 'Закрити повідомлення'],
  'Pasma aktywne na tym sektorze': ['Bands active on this sector', 'Діапазони, активні в цьому секторі'],
  'Aktywne systemy radiowe': ['Active radio systems', 'Активні радіосистеми'],
  'Dodatkowy opis konstrukcji': ['Extra structure description', 'Додатковий опис споруди'],
  'Pobieranie danych adresowych…': ['Fetching the address…', 'Отримання адреси…'],
  'Azymut musi mieścić się w zakresie 0-359°.': ['The azimuth must be within 0-359°.', 'Азимут має бути в межах 0-359°.'],
  'Podaj identyfikator stacji.': ['Enter the station ID.', 'Вкажіть ідентифікатор станції.'],
  'Błąd pobierania SI2PEM': ['SI2PEM download failed', 'Помилка завантаження SI2PEM'],
  'Wczytano z raportu SI2PEM': ['Loaded from the SI2PEM report', 'Завантажено зі звіту SI2PEM'],
  'wraz z przypisanymi pasmami.': ['with their bands.', 'разом із призначеними діапазонами.'],
  'Wczytano': ['Loaded', 'Завантажено'],
  'z pozwoleń UKE': ['from UKE permits', 'з дозволів UKE'],
  'z raportu SI2PEM': ['from the SI2PEM report', 'зі звіту SI2PEM'],
  'z danych stacji': ['from the station data', 'з даних станції'],
  'z oficjalnego raportu SI2PEM': ['from the official SI2PEM report', 'з офіційного звіту SI2PEM'],
  'Sektory': ['Sectors', 'Сектори'],
  'Nadane automatycznie: stacja nie ma pozwolenia UKE. Możesz je zmienić.': ['Assigned automatically: the station has no UKE permit. You can change it.', 'Призначено автоматично: станція не має дозволу UKE. Можна змінити.'],
  'Nadane automatycznie: w tym kraju nie ma rejestru stacji. Możesz je zmienić.': ['Assigned automatically: this country has no station registry. You can change it.', 'Призначено автоматично: у цій країні немає реєстру станцій. Можна змінити.'],
  'np. ul. Kolejowa 12': ['e.g. 12 Station Road', 'напр. вул. Залізнична, 12'],
  'np. WAWA001': ['e.g. WAWA001', 'напр. BT_UA0001'],
  'Pobieranie SI2PEM…': ['Fetching SI2PEM…', 'Отримання SI2PEM…'],
  'Pobierz z SI2PEM': ['Take from SI2PEM', 'Взяти з SI2PEM'],
  // Cell checks (shared/cellValidation.ts), which speak Polish.
  'Nieprawidłowa technologia radiowa.': ['Invalid radio technology.', 'Неправильна радіотехнологія.'],
  'Pasmo: nie ma go w planie pasm tego kraju.': ['Band: not in this country’s band plan.', 'Діапазон: його немає в плані діапазонів цієї країни.'],
  'PCI musi być liczbą całkowitą.': ['PCI must be a whole number.', 'PCI має бути цілим числом.'],
  'PCI musi być w zakresie 0-503 (LTE).': ['PCI must be within 0-503 (LTE).', 'PCI має бути в межах 0-503 (LTE).'],
  'PCI musi być w zakresie 0-1007 (5G NR).': ['PCI must be within 0-1007 (5G NR).', 'PCI має бути в межах 0-1007 (5G NR).'],
  'PSC musi być w zakresie 0-511 (UMTS).': ['PSC must be within 0-511 (UMTS).', 'PSC має бути в межах 0-511 (UMTS).'],
  'BSIC musi być w zakresie 0-63 (GSM).': ['BSIC must be within 0-63 (GSM).', 'BSIC має бути в межах 0-63 (GSM).'],
  'Nieprawidłowy CLID dla LTE (dozwolony zakres: 1-255).': ['Invalid LTE CLID (allowed 1-255).', 'Неправильний CLID для LTE (дозволено 1-255).'],
  'Nieprawidłowy CID dla UMTS (dozwolony zakres: 1-65535).': ['Invalid UMTS CID (allowed 1-65535).', 'Неправильний CID для UMTS (дозволено 1-65535).'],
  'Nieprawidłowy CID dla GSM (dozwolony zakres: 1-65535).': ['Invalid GSM CID (allowed 1-65535).', 'Неправильний CID для GSM (дозволено 1-65535).'],
  'Nieprawidłowy NCI dla 5G NR (dozwolony zakres: 1-16383).': ['Invalid 5G NR NCI (allowed 1-16383).', 'Неправильний NCI для 5G NR (дозволено 1-16383).'],
  'ID stacji bazowej (eNB/gNB) musi być dodatnią liczbą całkowitą.': ['The base station ID (eNB/gNB) must be a positive whole number.', 'ID базової станції (eNB/gNB) має бути додатним цілим числом.'],
  'Nieprawidłowy eNBID dla LTE (maksymalnie 1048575).': ['Invalid LTE eNBID (at most 1048575).', 'Неправильний eNBID для LTE (максимум 1048575).'],
  'Azymut musi być wartością w zakresie 0° - 360°.': ['The azimuth must be within 0° - 360°.', 'Азимут має бути в межах 0° - 360°.'],
  'LAC musi być liczbą w zakresie 1-65535.': ['LAC must be a number from 1 to 65535.', 'LAC має бути числом від 1 до 65535.'],
  'TAC musi być liczbą w zakresie 1-65535.': ['TAC must be a number from 1 to 65535.', 'TAC має бути числом від 1 до 65535.'],
};

let current: Lang = 'pl';
/** Set by the form on every render, so its parts (lists, menus, the map) speak the same language. */
export function setFormLang(lang: Lang) { current = lang; }
export function tf(pl: string): string {
  if (current === 'pl') return pl;
  const entry = FORM[pl];
  return entry ? (current === 'uk' ? entry[1] : entry[0]) : pl;
}

/** An inline text in the three languages, for sentences built around values. */
export function tr(pl: string, en: string, uk: string): string {
  return current === 'pl' ? pl : current === 'uk' ? uk : en;
}

/** Slavic plural forms: one, few (2-4), many. */
export function slavic(n: number, [one, few, many]: [string, string, string], ukRules: boolean) {
  const d = n % 10, t = n % 100;
  if (ukRules ? d === 1 && t !== 11 : n === 1) return one;
  if (d >= 2 && d <= 4 && (t < 12 || t > 14)) return few;
  return many;
}
/** A count's noun: Polish and Ukrainian forms (one, few, many), English (one, many). */
export function tp(n: number, pl: [string, string, string], en: [string, string], uk: [string, string, string]): string {
  if (current === 'en') return n === 1 ? en[0] : en[1];
  return current === 'uk' ? slavic(n, uk, true) : slavic(n, pl, false);
}

/** A message from the shared cell checks, in the form's language. */
export function tmsg(msg: string): string {
  if (current === 'pl') return msg;
  const fixed = tf(msg);
  if (fixed !== msg) return fixed;
  const uk = current === 'uk';
  let m = msg.match(/^Pasmo (.+): operator (.+) nie posiada tego pasma (.*)\.$/);
  if (m) return uk ? `Діапазон ${m[1]}: оператор ${m[2]} не має цього діапазону.` : `Band ${m[1]}: operator ${m[2]} does not hold this band.`;
  m = msg.match(/^(\S+) musi być liczbą całkowitą\.$/);
  if (m) return uk ? `${m[1]} має бути цілим числом.` : `${m[1]} must be a whole number.`;
  m = msg.match(/^Nieprawidłowy (\S+) (\S+) dla pasma (.+) u operatora (.+) \(dozwolony zakres: (.+)\)\.$/);
  if (m) return uk ? `Неправильний ${m[1]} ${m[2]} для діапазону ${m[3]} в оператора ${m[4]} (дозволено: ${m[5]}).` : `Invalid ${m[1]} ${m[2]} for band ${m[3]} on ${m[4]} (allowed: ${m[5]}).`;
  return msg;
}

/** A value stored in Polish (structure type, owner group…) in the given language, outside the form. */
export function storedValue(pl: string, lang: Lang): string {
  if (lang === 'pl') return pl;
  const entry = FORM[pl];
  return entry ? (lang === 'uk' ? entry[1] : entry[0]) : pl;
}
