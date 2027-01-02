/**
 * Pages of the site that have an address of their own. The app uses the list for its links and window
 * titles, and the build for the HTML, sitemap and robots.txt that search engines read (pageHtml.ts).
 * The texts are in Polish, the language the site is published in.
 */
export const SITE_URL = 'https://btmap.pl';

export type PageId = 'map' | 'coverage' | 'database' | 'stats' | 'logs' | 'kmz' | 'guides' | 'changelog';

export interface Page {
  id: PageId;
  path: string;
  /** Window title and the headline in search results (about 60 characters are shown). */
  title: string;
  /** Text under the headline in search results (about 155 characters are shown). */
  description: string;
  /** Short name for links between the pages. */
  name: string;
}

export const PAGES: readonly Page[] = [
  {
    id: 'map', path: '/', name: 'Mapa stacji bazowych',
    title: 'BTMap — mapa stacji bazowych Play, Plus, Orange i T-Mobile',
    description: 'Otwarta mapa stacji bazowych (BTS) w Polsce, Rumunii, Egipcie i na Ukrainie. Sprawdź, gdzie stoją nadajniki 5G, LTE i GSM, jakie mają pasma i pozwolenia.',
  },
  {
    id: 'coverage', path: '/btmap/coverage', name: 'Mapa zasięgu',
    title: 'Mapa zasięgu 5G i LTE z pomiarów użytkowników — BTMap',
    description: 'Zasięg sieci komórkowych zmierzony telefonami użytkowników, a nie wyliczony. Wybierz operatora i pasmo i zobacz siłę sygnału lub technologię.',
  },
  {
    id: 'database', path: '/btmap/database', name: 'Baza stacji',
    title: 'Baza stacji bazowych BTS — wyszukiwarka — BTMap',
    description: 'Wyszukaj stację bazową po adresie, miejscowości lub numerze. Operatorzy, technologie i pasma z wykazów pozwoleń UKE oraz stacje dodane przez społeczność.',
  },
  {
    id: 'stats', path: '/btmap/stats', name: 'Statystyki',
    title: 'Statystyki stacji bazowych w Polsce: 5G, LTE, operatorzy — BTMap',
    description: 'Ile stacji bazowych mają Play, Plus, Orange i T-Mobile, na jakich pasmach nadają i gdzie przybywa 5G. Liczby z wykazów pozwoleń radiowych UKE.',
  },
  {
    id: 'logs', path: '/btmap/logs', name: 'Analizator logów',
    title: 'Analizator logów NetMonster, Netmonitor i CellMapper — BTMap',
    description: 'Otwórz plik .ntm, .clf lub .csv, porównaj zapisane komórki z bazą stacji i zgłoś te, których brakuje. Trasy z aplikacji BTMap zobaczysz na mapie.',
  },
  {
    id: 'kmz', path: '/btmap/kmz', name: 'Pliki KMZ',
    title: 'Stacje bazowe i radiolinie w KMZ do Google Earth — BTMap',
    description: 'Pobierz stacje bazowe i radiolinie z wykazów UKE jako pliki KMZ do Google Earth: cała Polska, jedno województwo albo same nowości.',
  },
  {
    id: 'guides', path: '/btmap/about', name: 'O bazie stacji',
    title: 'O BTMap: skąd są dane i jak znaleźć nadajnik w okolicy',
    description: 'Jak sprawdzić, gdzie stoi najbliższa stacja bazowa, co oznaczają pasma w MHz i skąd BTMap ma dane o nadajnikach sieci komórkowych.',
  },
  {
    id: 'changelog', path: '/btmap/changelog', name: 'Changelog',
    title: 'Co nowego w BTMap — changelog',
    description: 'Lista zmian w kolejnych wersjach BTMap, otwartej mapy stacji bazowych, zasięgu i radiolinii.',
  },
];

export const pageById = (id: string): Page | undefined => PAGES.find(page => page.id === id);

/** The page at an address, with or without a slash at the end. */
export const pageAt = (pathname: string): Page | undefined => {
  const path = pathname.replace(/\/+$/, '') || '/';
  return PAGES.find(page => page.path === path);
};
