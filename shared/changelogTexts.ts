/**
 * The releases in other languages, by version. Sections and items follow the Polish ones in `changelog.ts` in order.
 * A release without a Ukrainian text is shown in English.
 */
export interface ReleaseText {
  title: string;
  summary: string;
  sections: { title: string; items: string[] }[];
}

export const english: Record<string, ReleaseText> = {
  '2.3.3': {
    title: 'Up to 10 photos at once',
    summary: 'The Photos tab of a station takes several photos at once, for example of the same mast from different sides.',
    sections: [
      { title: 'Station photos', items: [
        'Up to 10 photos can be chosen and sent to a station at once. Each has its own caption and month, and what they share can be entered once for all of them.',
        'If the connection breaks while sending, the sent photos stay and the rest can be sent again without choosing them anew.',
      ] },
    ],
  },
  '2.3.2': {
    title: 'The station’s point moves only when you click',
    summary: 'In the station form the small map and the station’s point are now independent: move the map freely, and the station stays where it was put.',
    sections: [
      { title: 'Station form', items: [
        'The station’s point changes place only when you click the map. Dragging and zooming no longer move it, and a double click only zooms in.',
        'The target button shows the station’s point when the map has moved away from it.',
        'A hint under the map says what to do, and after a click outside the supported countries, why the station cannot be put there.',
      ] },
    ],
  },
  '2.3.1': {
    title: 'Egypt on the map and photo fixes',
    summary: 'The map now covers Egypt. Photos can also be sent from tablets that showed an error before, and the map is clearer when zoomed out.',
    sections: [
      { title: 'Egypt', items: [
        'Stations in Egypt can be viewed and added: Vodafone, Orange, Etisalat and WE, with their own colours, filters and statistics.',
        'Bands to choose from: LTE 700, 900, 1800, 2100 and 2600 TDD (B41), 5G 2600 (n41) and 3500 (n78), and 3G and 2G.',
        'Egypt publishes no list of stations, so users add all of them, as in Romania and Ukraine.',
      ] },
      { title: 'Photos', items: [
        'The month and year a photo was taken are read from the file: in the station form, in comments and in the gallery. A photo that does not have them stays without a date.',
        'Adding many photos no longer ends with “The requested file could not be read” on devices that take back access to a file after a while.',
      ] },
      { title: 'Map and form', items: [
        'Station dots get smaller as you zoom the map out. They are as easy to click as before.',
        'In the form, the station’s point stays in place when you zoom the map. Only dragging the map or clicking moves it.',
        '5G cells on 2600 MHz can be added whether the phone calls the band n38 or n41.',
        'The station card gives the right number of TDD bands, for example B38 instead of B7.',
      ] },
    ],
  },
  '2.3.0': {
    title: 'Stations from your routes on the map, markers with bands and profiles',
    summary: 'Stations your phone picked up are on the main map, and one click adds them. A new marker shows the logo, number and bands at a glance, and the station panel says who helped with it.',
    sections: [
      { title: 'Stations from your routes', items: [
        'Stations from your routes that are not in the database yet are on the main map in red, at their estimated place. Only you see them, and you can turn them off.',
        'If you agree to it, moderators see these stations too: the place and the cells, without your nick or the routes. You turn this on and off in your profile.',
        'On the map and in the filters everyone sees how many stations of all users’ routes in that country are still to be added.',
        'Click one to see how exact the place is, which way the sectors point and its cells.',
        '“Add this station” opens the usual form already filled in: operator, place, address, cells and azimuths. What is left is to pick the structure and correct anything that is off.',
        'Nothing is estimated in Poland, because station locations there are in the UKE registry.',
      ] },
      { title: 'Map and station panel', items: [
        'The operator is chosen by its logo in the menu above the language, and over the map on a phone. One click leaves the stations of one network.',
        'A filter for “Confirmed” and “Unconfirmed” stations. Choose one or both.',
        'A new marker to choose in Settings: the network’s logo, the station number and its bands. Where several networks share a mast, each has its own row.',
        'A station you sent for checking is on the map as “Waiting for approval”. You see it at once, and everyone else after it is approved.',
        'The station panel shows who added the station, who added cells and who added photos. People whose phone measured it are listed only if they agreed to it.',
        'In the cell table, 4G and 5G show the TAC (2G and 3G the LAC) instead of repeating the station ID.',
        'The coverage line stays on the road on bends too, where the measurements came from the new app with the user’s consent.',
        'LTE 700 MHz (B28) is on the band list for Ukraine.',
      ] },
      { title: 'Submissions and profiles', items: [
        'Moderators: with 1000 points for accepted stations, cells and photos you can ask for the moderator role in your profile. An administrator grants it.',
        'Moderators check new stations, cells, photos and comments from other people. They do not decide on their own submissions, do not change or delete what is already in the database, and do not see accounts or routes. An administrator can take back any of their decisions.',
        'An administrator can correct a submitted station before approving it. When something is rejected, the author sees the reason in their profile.',
        'Profiles: photo, nick change, country and social media links. A new photo is shown after an administrator approves it.',
        'Clicking a nick in comments, next to photos and in the ranking opens that person’s profile.',
      ] },
      { title: 'Fixes', items: [
        'After a reload the map returns to where you left it.',
        'Signing in ignores the letter case of the e-mail address.',
        'The settings window fits on a phone screen.',
        'JPG photos with a missing end of the file, which the phone’s gallery shows normally, can be added.',
        'The names of the cell fields in the station form are translated on tablets and phones too.',
        'Editing a station no longer loses the TAC of its 5G cells.',
        'The dark map no longer flashes white before its tiles load.',
      ] },
    ],
  },
  '2.2.1': {
    title: 'Security update',
    summary: 'Updated libraries with known vulnerabilities, a picture of the map when a link is shared, and the current addresses of the repository.',
    sections: [
      { title: 'Security and fixes', items: [
        'Updated server and tooling libraries with known vulnerabilities.',
        'The site is ready for search engines: every tab has its own address, title and description.',
        'Menu items can be opened in a new tab, and “back” works between the station map and the coverage map.',
        'Thinner lines on the coverage map: about the width of a street, on the website and in the app.',
        'iPhone photos (HEIC) can be added in any browser: in a station submission, in the gallery and in comments.',
        'A btmap.pl link shared on social media shows a picture of the map.',
        'The source code and bug report buttons lead to the current address of the repository.',
      ] },
    ],
  },
  '2.2.0': {
    title: 'Log analyser, station photos, shared masts, coverage by signal and the Ukrainian language',
    summary: 'Routes from the app and files from NetMonster, CellMapper and Netmonitor can be compared with the database, and cells can be submitted from them. Stations have photos, comments and a history of cells, the coverage map shows signal strength and technology, and the site also works in Ukrainian.',
    sections: [
      { title: 'Log analyser', items: [
        'Routes from BTMap Mobile on the map: signal colours, a chart of RSRP, RSRQ and SNR, a list of cells and CSV export. Only the owner sees their routes.',
        '.ntm, .clf (versions 3 and 4) and .csv files from NetMonster, CellMapper, Netmonitor and BTMap Mobile; the file stays in the browser.',
        'Comparison with the database: new cells, missing from the database, a different PCI, a different channel or TAC. The list can be filtered and sorted.',
        'Selected cells can be submitted with one button; an administrator looks at each one separately.',
        'Cells are matched to stations, and when a match is not certain they stay on the list without a name.',
        'Outside Poland: an estimate of the mast’s place and sector directions from your own routes.',
      ] },
      { title: 'Coverage map by signal and technology', items: [
        'Three ways of colouring with a legend: network, signal strength in dBm and technology (2G, 3G, 4G, 4G+, 5G).',
      ] },
      { title: 'Station card, photos and comments', items: [
        'A new station card with the network’s logo and tabs: details, azimuths, comments and photos.',
        'A gallery with a main photo, a caption and the month the photo was taken.',
        'Photos and comments are approved by an administrator; until then only their author sees them.',
      ] },
      { title: 'Adding stations and shared masts', items: [
        'A station can be added without cells, with up to 10 photos; for a cell the band alone is enough.',
        'Station IDs are given automatically where there is no number from a registry.',
        'Operators, bands and structure owners follow the country of the pin.',
        'Stations on the same mast share one marker in the colours of their operators.',
        'The history shows added, removed and changed cells and their previous values.',
      ] },
      { title: 'Ukrainian language, statistics and ranking', items: [
        'The site in Polish, English and Ukrainian; on the first visit it picks the browser’s language.',
        'Statistics of Poland, Romania and Ukraine switched with flags.',
        'A ranking of contributors for people who agreed to it.',
      ] },
      { title: 'Fixes', items: [
        'The map keeps working after an interrupted request for stations, and after a single error the page reloads by itself.',
        'Editing a station opens the form with its cells and photos; on a phone the form fits the screen.',
        'Bands from UKE are not marked as changed when only one cell was changed.',
      ] },
    ],
  },
  '2.1.0': {
    title: 'First public release: coverage map, Romania and Ukraine, Google sign-in and BTMap on the phone’s home screen',
    summary: 'BTMap v2 starts at btmap.pl. New are a coverage map made from BTMap Mobile measurements with coverage statistics, stations and statistics of Romania and Ukraine, signing in with Google, picking the mast when adding a station, and adding BTMap to the phone’s home screen.',
    sections: [
      { title: 'BTMap on the phone’s home screen', items: [
        'The site can be added to the home screen of an iPhone or Android phone: it opens in its own window with the BTMap icon, without the browser bar.',
        'It starts quickly because the frame of the page is cached; station and map data always come from the network.',
      ] },
      { title: 'Coverage map from users’ measurements', items: [
        'Squares of about 100 m in the operator’s colour from BTMap Mobile measurements, with a band filter.',
        'Coverage statistics: the share of the measured area by operator and band in Poland, Romania and Ukraine.',
      ] },
      { title: 'Romania and Ukraine', items: [
        'Over 700 stations of Orange RO, Vodafone RO, Telekom RO and Digi RO, and separate statistics of Romania by county.',
        'Ukraine on the map, in the statistics and on the coverage map: Kyivstar, Vodafone UA (with 3Mob) and lifecell.',
        'Filters, the station form and the search follow the country in the middle of the map.',
      ] },
      { title: 'Account and stations', items: [
        'Signing in with Google, linked to the account with the same confirmed e-mail address.',
        'When adding a station from UKE you can point to a BTMap station on the same mast.',
        'Cells in the station card in a table like in NetMonster; new ones in green and changed ones in yellow for 30 days.',
      ] },
    ],
  },
  '2.0.4': {
    title: '5G SA search from NetMonster, Play stations by gNB/eNB and antenna heights from the UKE device register',
    summary: 'The search understands 5G SA and LTE cells pasted from NetMonster, Play stations can be found by their gNB/eNB number, antenna heights come from the UKE device register, and the statistics and the submission form have a new look.',
    sections: [
      { title: 'Search for 5G SA and LTE cells', items: [
        'Queries pasted from NetMonster: gNB:CID 56680:35, NCI/CI (e.g. 14510115), the PLMN prefix (260 06) and the ARFCN, PCI, TAC and RSRP fields.',
        'Operator and band from the ARFCN: in the C band (3.4–3.8 GHz) the search recognises the operator from the auction block (Plus, Play, Orange, T-Mobile).',
        'Better order of results: stations of the operator from the PLMN/ARFCN and stations with 5G come first; corrected NR-ARFCN ranges of the operators in n78.',
      ] },
      { title: 'Play stations by gNB / eNB number', items: [
        'The gNB or eNB number from NetMonster can be assigned in the station card, with moderation and points for the author.',
        'The assignment follows the operator’s station identifier, so it survives later synchronisations of the registry.',
        'When a number is not assigned yet, the search shows the nearest Play/Plus stations with the given technology and band and their distance.',
      ] },
      { title: 'UKE device register and the map', items: [
        'Import of the UKE device register (REJ entries) and real antenna heights instead of assumed ones; azimuths only from UKE permits.',
        'Stations that are no longer in the registry are removed, and the synchronisation is all-or-nothing with the right date of the list.',
        'All microwave links on the same path in one window, clickable station dots under the links and a limit of 1000 objects in view.',
        'Instant search suggestions (stations, streets, towns) and a new search bar.',
      ] },
      { title: 'Statistics, audit and submissions', items: [
        'New statistics views: network growth, UKE registry, microwave links, BTMap database and data quality, counted from snapshots of the registry.',
        'The coverage audit rates every UKE station; the terrain profile does not guess the terrain or visibility.',
        'A new station form with the logos of operators and structure owners (Cellnex / On Tower Poland, PKP PLK, Energa and others).',
        'Change history only for BTMap stations; approved submissions are published as BTMap records.',
      ] },
      { title: 'Security and stability', items: [
        'A limit of sign-in attempts per client IP address and a limit of writes in the API; internal errors are not sent in responses.',
        'Compression and caching of static files, a lighter API image and a safer SI2PEM synchronisation.',
      ] },
    ],
  },
  '2.0.3': {
    title: 'The latest BIP UKE lists (November 2026), the full Plus database, sector azimuths and ODU Manager',
    summary: 'The latest official lists of the BIP UKE device register as of 6 November 2026, a complete database of 10.9 thousand stations and 300 thousand sectors of Plus (Polkomtel), 22 lists of UKE radio permits, 38.8 thousand microwave links, exact sector azimuths and the new ODU Manager module.',
    sections: [
      { title: 'BIP UKE device register and radio permits (November 2026)', items: [
        'Official BIP UKE device registers as of 6 November 2026: updated sets for Orange, T-Mobile, Play (4 November 2026) and Plus (28 October 2026), over 768 thousand active sectors and cells.',
        'The full database of Plus (Polkomtel) base stations: 10,962 stations and over 300 thousand cells in all bands (GSM 900/1800, UMTS 900/2100, LTE 900/1800/2100/2600 FDD & TDD and 5G 700/1800/2100/2600 TDD/3500 TDD).',
        'All 22 band files of UKE radio permits (as of 26 October 2026 and 4 November 2026): 197,289 radio permits imported, including private 5G networks at 3.8–4.2 GHz.',
        'Real azimuths of antenna sectors: beam directions (e.g. 50° / 170° / 290°) directly in the station card and the band table.',
        'Exact dates of UKE entries: the date of the entry is shown (UKE entry: YYYY-MM-DD), and entries from October and November 2026 are marked as new.',
      ] },
      { title: 'Updated statistics and network growth lists', items: [
        'New periods in the reports: “November / October 2026 (as of 6 November 2026)”, “List of 6 November 2026 (Orange, T-Mobile)”, “List of 4 November 2026 (Play / P4 + 5G)”, “List of 28 October 2026 (Plus / Polkomtel)” and “List of 26 October 2026 (Permits + Microwave links)”.',
        'Corrected counting of sectors in 15 band cards: complete bars and growth for all 4 operators.',
        'The latest state of UKE microwave links: 38,896 links (102,842 transmission channels) as of 26 October 2026.',
      ] },
      { title: 'New ODU Manager module (Outdoor Unit Companion)', items: [
        'A dedicated subproject “odumanager/” for LTE/5G outdoor units (e.g. ZTE MC889, ZTE MC7010, Huawei B2368, Zyxel NR7101, Nokia FastMile, MikroTik).',
        'Planned integration with BTMap: reading RF signal parameters in real time, band locking, cell locking (PCI locking) and an assistant for pointing the antenna at a mast.',
      ] },
    ],
  },
  '2.0.2': {
    title: 'UKE list update, microwave links, network analytics and interface improvements',
    summary: 'The latest official UKE list (26 October 2026), over 38.5 thousand microwave links on the map, larger telecom statistics with an expandable menu, ready KMZ archives for Google Earth and an exact station history.',
    sections: [
      { title: 'Synchronisation of the UKE registry and SI2PEM measurements', items: [
        'A new list of UKE radio permits as of 26 October 2026 with 61,321 base stations and 516,965 GSM, UMTS, LTE and 5G permits.',
        'A dynamic parser of BIP UKE sheets that follows the changing publication paths on the Office’s portal, so no release is missed.',
        'Provinces read from TERYT code prefixes and GPS coordinates: every station in the database has the right province.',
        'A faster SI2PEM schedule synchronisation: a date filter fetches current and upcoming measurements without hundreds of archived pages.',
        'The “pnpm sync:uke” and “pnpm sync:si2pem” command-line scripts work the same way and refresh the statistics cache at once.',
      ] },
      { title: 'UKE microwave links (point to point)', items: [
        'A new map layer with 38,518 official microwave links in bands from 7 GHz to 86 GHz (E-Band), filtered by operator.',
        'A detailed card of a link: frequency, channel width, antenna polarisation, transmitter power (TX), antenna gain and the data of the UKE decision.',
        'Vector logos and real colours of transmission operators (Orange, Play, Plus / Towerlink, T-Mobile, EmiTel, Netia, EXATEL, PGE, Tauron).',
        'Automatic monthly synchronisation of links from the government open data portal Dane.gov.pl.',
      ] },
      { title: 'Larger telecom statistics and data quality', items: [
        'A new expandable tree in the side menu: UKE registry, UKE microwave links, own database and data quality.',
        'Corrected pie charts: a clear share of all permits (100%) next to the share of stations.',
        'Network modernisation indicators: stations with LTE-Advanced aggregation (≥3 and ≥4 bands), 5G C-Band 3.6 GHz (n78) against 5G DSS, and masts standing within 60 m of each other.',
        'Full analytics of microwave links in Poland: ITU bands, average and longest spans and the spread over 16 provinces.',
        'A live summary of the SQLite database without fixed numbers in the footer.',
      ] },
      { title: 'Ready KMZ archives for Google Earth', items: [
        'A “KMZ files” module with ready packages of base stations and microwave links for Google Earth.',
        'Split into 16 provinces, newly added stations and nationwide packages, with the real dates and sizes of files on the server.',
        'Smaller KMZ archives that download at once without loading the database.',
      ] },
      { title: 'Base station history and SI2PEM diagrams', items: [
        'A rebuilt timeline of station history based on real events of adding and editing cells.',
        'Azimuth labels no longer overlap in the SI2PEM diagram when antenna angles are close to each other.',
        'A new, readable identifier of shared NetWorkS! stations with good contrast in the Dark and Light Modern themes.',
        'The unneeded cell identifier calculator was removed, which tidied up the station panel.',
      ] },
    ],
  },
  '2.0.1': {
    title: 'BTMap station database, operator audit, azimuths and terrain profiles',
    summary: 'The new Dark Modern interface, a station form, an audit of 4 operators in the field, antenna azimuth cones and a terrain profile with Fresnel zones.',
    sections: [
      { title: 'Adding stations and cells for 4 operators', items: [
        'A rebuilt form for adding and editing base stations (Dark Modern, Manrope typeface, exact RF data in tables).',
        'An operator picker with the real colours of the brands: Orange, Play, Plus and T-Mobile.',
        'Full checking of cell parameters for all 4 networks: bands of a single operator such as B38 of Plus, suggested standard EARFCN/NR-ARFCN carriers, and PCI, CID and CLID checked as you type.',
        'An “Add station” button in the toolbar and on the map that opens the form from anywhere.',
      ] },
      { title: 'Audit and rating of operators in the field', items: [
        'A new tool that rates the coverage and infrastructure of the 4 main operators (Orange, Play, Plus, T-Mobile) within an area of up to 3 km².',
        'Scores based on real parameters: distance from the station, capacity and coverage bands, 5G NR/C-band, antenna height and the shape of the terrain.',
        'NetworkS! cooperation is taken into account: stations and masts shared by Orange and T-Mobile count for both networks.',
        'An expandable list of pros and cons of each operator with a recommendation for the given place.',
      ] },
      { title: 'Azimuths and antenna sectors on the map', items: [
        'A new “Azimuths” layer in the map’s filter panel.',
        'Antenna directions drawn as sector cones with a centre line.',
        'Exact angle labels in degrees (e.g. 30°, 120°, 240°) in the middle of each sector’s beam.',
        'Real azimuths read from SI2PEM laboratory measurement reports (PDF) take priority.',
      ] },
      { title: 'Terrain profile and radio propagation', items: [
        'An interactive elevation profile (DEM) between a base station and any point on the map.',
        'The line of sight and the first Fresnel zone (60% and 100%) for the chosen frequency.',
        'Exact calculations of free-space path loss (FSPL) and of the antenna’s back lobe (28 dB front-to-back attenuation).',
      ] },
      { title: 'Interface, search and themes', items: [
        'A search bar that widens smoothly while you type an address.',
        'A neutral black dark theme and a polished light theme; your choice is remembered.',
        'Works on computers, tablets and phones.',
        'Strict checking of radio parameters for the Polish telecom market.',
      ] },
    ],
  },
};

export const ukrainian: Record<string, ReleaseText> = {
  '2.3.3': {
    title: 'До 10 фото за раз',
    summary: 'У вкладці «Фото» на картці станції можна додати кілька фото за раз, наприклад тієї самої вежі з різних боків.',
    sections: [
      { title: 'Фото станції', items: [
        'До станції можна вибрати й надіслати до 10 фото за раз. Кожне має власний опис і місяць, а спільне можна вписати один раз для всіх.',
        'Якщо під час надсилання зникне зв’язок, надіслані фото залишаться, а решту можна надіслати ще раз, не вибираючи заново.',
      ] },
    ],
  },
  '2.3.2': {
    title: 'Точка станції рухається лише після натискання',
    summary: 'У формі станції мала мапа й точка станції тепер незалежні: мапу можна вільно пересувати, а станція залишається там, де її поставили.',
    sections: [
      { title: 'Форма станції', items: [
        'Точка станції змінює місце лише після натискання на мапі. Перетягування й масштабування більше її не переставляють, а подвійне натискання лише наближає.',
        'Кнопка з прицілом показує точку станції, якщо мапа від’їхала далі.',
        'Під мапою є підказка, що зробити, а після натискання поза підтримуваними країнами — пояснення, чому станцію не можна там поставити.',
      ] },
    ],
  },
  '2.3.1': {
    title: 'Єгипет на мапі та виправлення фото',
    summary: 'Мапа тепер охоплює Єгипет. Фото надсилаються й з планшетів, які раніше показували помилку, а віддалена мапа стала чіткішою.',
    sections: [
      { title: 'Єгипет', items: [
        'Станції в Єгипті можна переглядати й додавати: Vodafone, Orange, Etisalat і WE, з власними кольорами, фільтрами та статистикою.',
        'Діапазони на вибір: LTE 700, 900, 1800, 2100 і 2600 TDD (B41), 5G 2600 (n41) і 3500 (n78), а також 3G і 2G.',
        'Єгипет не публікує переліку станцій, тому всі додають користувачі, як у Румунії та Україні.',
      ] },
      { title: 'Фото', items: [
        'Місяць і рік зйомки зчитуються з файлу: у формі станції, у коментарях і в галереї. Фото, у якому їх не записано, залишається без дати.',
        'Додавання багатьох фото більше не закінчується помилкою «The requested file could not be read» на пристроях, які згодом забирають доступ до файлу.',
      ] },
      { title: 'Мапа та форма', items: [
        'Крапки станцій зменшуються, коли ви віддаляєте мапу. Натискати на них так само легко, як і раніше.',
        'У формі точка станції залишається на місці, коли ви наближаєте й віддаляєте мапу. Її переміщує лише перетягування мапи або натискання.',
        'Соти 5G на 2600 МГц можна додати незалежно від того, чи телефон називає діапазон n38, чи n41.',
        'Картка станції показує правильний номер діапазонів TDD, наприклад B38 замість B7.',
      ] },
    ],
  },
  '2.3.0': {
    title: 'Станції з ваших маршрутів на мапі, позначки з діапазонами та профілі',
    summary: 'Станції, які зловив ваш телефон, видно на головній мапі, і їх можна додати одним натисканням. Нова позначка одразу показує логотип, номер і діапазони, а в панелі станції видно, хто з нею допоміг.',
    sections: [
      { title: 'Станції з ваших маршрутів', items: [
        'Станції з ваших маршрутів, яких ще немає в базі, показано на головній мапі червоним, в оціненому місці. Бачите їх лише ви, і їх можна вимкнути.',
        'Якщо ви на це погодитеся, такі станції побачать і модератори: місце й соти, без вашого ніка та маршрутів. Згоду можна ввімкнути й вимкнути у профілі.',
        'На мапі та у фільтрах кожен бачить, скільки станцій з маршрутів усіх користувачів у цій країні ще треба додати.',
        'Після натискання видно, наскільки точне це місце, напрямки секторів і соти.',
        '«Додати цю станцію» відкриває звичайну форму, вже заповнену: оператор, місце, адреса, соти й азимути. Залишається вибрати конструкцію і, якщо треба, щось виправити.',
        'У Польщі нічого не оцінюється, бо місця станцій є в реєстрі UKE.',
      ] },
      { title: 'Мапа і панель станції', items: [
        'Вибір оператора з логотипом у меню над мовою, а на телефоні над мапою. Одне натискання залишає станції однієї мережі.',
        'Фільтр «Підтверджені» та «Непідтверджені». Можна вибрати одне або обидва.',
        'Нова позначка на вибір у налаштуваннях: логотип мережі, номер станції та її діапазони. Якщо на одній щоглі кілька мереж, кожна має свій рядок.',
        'Станцію, надіслану на перевірку, видно на мапі з написом «Очікує на схвалення». Ви бачите її одразу, а решта після схвалення.',
        'У панелі станції видно, хто її додав, хто дописав соти, а хто додав фото. Люди, чий телефон виміряв станцію, є у списку, лише якщо самі на це погодилися.',
        'У таблиці сот біля 4G і 5G показано TAC (у 2G і 3G — LAC) замість повторення ID станції.',
        'Лінія покриття тримається дороги й на поворотах там, де вимірювання надіслав новий застосунок за згодою користувача.',
        'LTE 700 MHz (B28) є у списку діапазонів для України.',
      ] },
      { title: 'Заявки та профілі', items: [
        'Модератори: від 1000 балів за прийняті станції, соти та фото можна у профілі попросити роль модератора. Її надає адміністратор.',
        'Модератор перевіряє нові станції, соти, фото та коментарі інших людей. Він не вирішує щодо власних заявок, не змінює й не видаляє того, що вже є в базі, і не бачить облікових записів чи маршрутів. Кожне його рішення адміністратор може скасувати.',
        'Адміністратор може виправити надіслану станцію перед схваленням. Якщо заявку відхилено, автор бачить причину у своєму профілі.',
        'Профілі: фото, зміна ніка, країна та посилання на соцмережі. Нове фото видно після схвалення адміністратором.',
        'Натискання на нік у коментарях, біля фото та в рейтингу відкриває профіль цієї людини.',
      ] },
      { title: 'Виправлення', items: [
        'Після перезавантаження мапа повертається туди, де ви її залишили.',
        'Під час входу великі й малі літери в адресі e-mail не мають значення.',
        'Вікно налаштувань поміщається на екрані телефона.',
        'Можна додавати фото JPG без кінця файлу, які галерея телефона показує нормально.',
        'Назви полів соти у формі станції перекладено також на планшетах і телефонах.',
        'Редагування станції більше не губить TAC сот 5G.',
        'Темна мапа не блимає білим, поки завантажуються її фрагменти.',
      ] },
    ],
  },
};
