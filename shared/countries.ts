import { OPERATORS } from './operators.ts';

/**
 * Countries the map covers. Poland has the UKE registry; elsewhere stations come only from the
 * community (NetMonster imports and submissions), because the local regulator publishes no
 * station list (Romania: ANCOM shows measured coverage, not sites; Ukraine: the UCRF frequency
 * assignment registries are no longer public; Egypt: the NTRA publishes who holds which band only).
 */
export type CountryCode = 'PL' | 'RO' | 'UA' | 'EG';

export interface CountryOperator { name: string; color: string; mnc?: number[] }

export interface Country {
  code: CountryCode;
  name: { pl: string; en: string };
  mcc: number;
  /** Bounding box; checked in order, so overlapping neighbours never steal a country. */
  bounds: { south: number; north: number; west: number; east: number };
  /** Regulator with a public station registry, if any. */
  registry: string | null;
  operators: CountryOperator[];
  /** Band filter values (MHz). */
  bands: string[];
  provinces: string[];
  /** Technology filter values that have data there. */
  techs: string[];
  /**
   * Map tools backed by Polish sources: SI2PEM (PEM layer, and the antenna parameters the terrain
   * profile needs), UKE radiolines, the audit of the four Polish operators, and the crowdsourced
   * coverage map (measured by BTMap users in every country).
   */
  features: { pem: boolean; radiolines: boolean; areaEvaluation: boolean; terrainProfile: boolean; coverage: boolean };
}

export const ROMANIAN_OPERATORS: CountryOperator[] = [
  { name: 'Orange RO', color: '#ff7900', mnc: [10] },
  { name: 'Vodafone RO', color: '#e60000', mnc: [1] },
  { name: 'Telekom RO', color: '#e20074', mnc: [3] },
  { name: 'Digi RO', color: '#1f6fd1', mnc: [5] },
];

export const UKRAINIAN_OPERATORS: CountryOperator[] = [
  { name: 'Kyivstar', color: '#00a3e0', mnc: [3] },
  // 3Mob (MNC 07) is a virtual operator on Vodafone's network, so its cells are Vodafone's.
  { name: 'Vodafone UA', color: '#e60000', mnc: [1, 7] },
  { name: 'lifecell', color: '#f5b800', mnc: [6] },
];

export const EGYPTIAN_OPERATORS: CountryOperator[] = [
  { name: 'Vodafone EG', color: '#e60000', mnc: [2] },
  { name: 'Orange EG', color: '#ff7900', mnc: [1] },
  // "Etisalat by e&" in full. Its older green, because the red of e& is already Vodafone's on the map.
  { name: 'Etisalat EG', color: '#7ab800', mnc: [3] },
  // Telecom Egypt's network.
  { name: 'WE', color: '#8a4fd0', mnc: [4] },
];

/** Polish networks by MNC (MCC 260); shared-network codes count for the operators that broadcast them. */
export const POLISH_MNC_OPERATORS: Record<number, string> = { 1: 'Plus', 2: 'T-Mobile', 3: 'Orange', 6: 'Play' };

export const COUNTRIES: Record<CountryCode, Country> = {
  PL: {
    code: 'PL',
    name: { pl: 'Polska', en: 'Poland' },
    mcc: 260,
    bounds: { south: 49.0, north: 55.0, west: 14.0, east: 24.5 },
    registry: 'UKE',
    operators: OPERATORS.map(op => ({ name: op.name, color: op.color })),
    bands: ['420', '450', '700', '800', '900', '1800', '2100', '2600', '3500', '3600'],
    techs: ['5G', 'LTE', 'UMTS', 'GSM', 'IOT', 'CDMA'],
    features: { pem: true, radiolines: true, areaEvaluation: true, terrainProfile: true, coverage: true },
    provinces: ['Dolnośląskie', 'Kujawsko-pomorskie', 'Lubelskie', 'Lubuskie', 'Łódzkie', 'Małopolskie', 'Mazowieckie', 'Opolskie', 'Podkarpackie', 'Podlaskie', 'Pomorskie', 'Śląskie', 'Świętokrzyskie', 'Warmińsko-mazurskie', 'Wielkopolskie', 'Zachodniopomorskie'],
  },
  RO: {
    code: 'RO',
    name: { pl: 'Rumunia', en: 'Romania' },
    mcc: 226,
    bounds: { south: 43.6, north: 48.3, west: 20.2, east: 29.8 },
    registry: null,
    operators: [...ROMANIAN_OPERATORS, { name: 'Inne', color: '#788992' }],
    bands: ['700', '800', '900', '1800', '2100', '2600', '3500'],
    provinces: [],
    techs: ['5G', 'LTE', 'UMTS', 'GSM'],
    features: { pem: false, radiolines: false, areaEvaluation: false, terrainProfile: false, coverage: true },
  },
  UA: {
    code: 'UA',
    name: { pl: 'Ukraina', en: 'Ukraine' },
    mcc: 255,
    bounds: { south: 44.3, north: 52.4, west: 22.1, east: 40.3 },
    registry: null,
    operators: [...UKRAINIAN_OPERATORS, { name: 'Inne', color: '#788992' }],
    bands: ['700', '900', '1800', '2100', '2300', '2600', '3500'],
    provinces: [],
    techs: ['5G', 'LTE', 'UMTS', 'GSM'],
    features: { pem: false, radiolines: false, areaEvaluation: false, terrainProfile: false, coverage: true },
  },
  EG: {
    code: 'EG',
    name: { pl: 'Egipt', en: 'Egypt' },
    mcc: 602,
    bounds: { south: 22.0, north: 31.7, west: 24.7, east: 36.9 },
    registry: null,
    operators: [...EGYPTIAN_OPERATORS, { name: 'Inne', color: '#788992' }],
    bands: ['700', '900', '1800', '2100', '2600', '3500'],
    provinces: [],
    techs: ['5G', 'LTE', 'UMTS', 'GSM'],
    features: { pem: false, radiolines: false, areaEvaluation: false, terrainProfile: false, coverage: true },
  },
};

/** Operators of the countries without a registry (their stations come from the community). */
export const COMMUNITY_OPERATORS: CountryOperator[] = [...ROMANIAN_OPERATORS, ...UKRAINIAN_OPERATORS, ...EGYPTIAN_OPERATORS];

/** The country a request asks for; Poland when it names none or one the map does not cover. */
export const countryCode = (value: unknown): CountryCode => (typeof value === 'string' && Object.hasOwn(COUNTRIES, value) ? value as CountryCode : 'PL');

/** Longitude of a border line at [lat], from points (lat, lng) sorted by latitude. */
function borderLng(points: Array<[number, number]>, lat: number): number {
  if (lat <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [la, lo] = points[i - 1], [lb, lob] = points[i];
    if (lat <= lb) return lo + ((lat - la) / (lb - la)) * (lob - lo);
  }
  return points[points.length - 1][1];
}

/** Poland–Ukraine border (Bug river, then south-west to the Slovak tripoint), coarse. */
const PL_UA_BORDER: Array<[number, number]> = [
  [49.08, 22.57], [49.47, 22.70], [49.81, 22.96], [50.26, 23.62], [50.58, 24.05], [50.85, 24.12], [51.17, 23.85], [51.55, 23.62],
];
/** Romania's northern border with Ukraine (lat by lng) and the Prut with Moldova (lng by lat). */
const RO_UA_NORTH: Array<[number, number]> = [[22.9, 48.0], [24.2, 47.95], [24.9, 47.74], [25.4, 47.85], [26.0, 47.97], [26.63, 48.26]];
/** The Danube's Chilia arm, Romania's border with Ukraine near the Black Sea (lat by lng). */
const RO_DANUBE: Array<[number, number]> = [[28.2, 45.47], [28.35, 45.33], [28.6, 45.29], [28.83, 45.32], [29.27, 45.41], [29.6, 45.38], [29.75, 45.2]];
const RO_PRUT: Array<[number, number]> = [[45.47, 28.2], [46.0, 28.12], [46.5, 28.22], [46.9, 28.05], [47.2, 27.8], [47.5, 27.45], [47.9, 27.0], [48.26, 26.63]];

/** Egypt's border with Libya, from the desert to the sea at Sallum. */
const EG_WEST: Array<[number, number]> = [[29.24, 25.0], [30.04, 24.7], [30.66, 24.95], [31.09, 24.8], [31.57, 25.13]];
/** The middle of the Red Sea and of the Gulf of Aqaba, then the land border from Taba to Rafah. */
const EG_EAST: Array<[number, number]> = [
  [22.0, 37.4], [24.0, 36.3], [26.0, 35.2], [27.5, 34.6], [28.0, 34.5], [28.5, 34.65], [29.0, 34.78], [29.35, 34.87], [29.49, 34.905], [31.22, 34.27], [31.33, 34.22], [31.7, 34.0],
];

/** Whether a point inside a country's box is on that country's side of the borders we share. */
function insideBorders(code: CountryCode, lat: number, lng: number): boolean {
  if (code === 'PL') return !(lat < 51.6 && lng > borderLng(PL_UA_BORDER, lat));
  if (code === 'RO') {
    if (lat > 45.47 && lng > borderLng(RO_PRUT, lat)) return false; // Moldova and the Ukrainian Budjak
    if (lat <= 45.47 && lng > 28.2 && lat > borderLng(RO_DANUBE, lng)) return false; // north of the Danube (Chilia arm)
    if (lng < 26.63 && lat > borderLng(RO_UA_NORTH, lng)) return false; // Zakarpattia, Bukovina
    return true;
  }
  if (code === 'EG') return lng >= borderLng(EG_WEST, lat) && lng <= borderLng(EG_EAST, lat);
  return true;
}

export function countryAt(lat: number, lng: number): Country | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  for (const country of Object.values(COUNTRIES)) {
    const b = country.bounds;
    if (lat >= b.south && lat <= b.north && lng >= b.west && lng <= b.east && insideBorders(country.code, lat, lng)) return country;
  }
  return null;
}

export function countryByMcc(mcc: number): Country | null {
  return Object.values(COUNTRIES).find(c => c.mcc === mcc) ?? null;
}

/** Operator of a network in [country] by MNC, or 'Inne'. */
export function operatorByMnc(country: Country, mnc: number): string {
  if (country.code === 'PL') return POLISH_MNC_OPERATORS[mnc] ?? 'Inne';
  return country.operators.find(op => op.mnc?.includes(mnc))?.name ?? 'Inne';
}

/** Main networks of a country (without "Inne"), with their colours. */
export function networksOf(country: Country): CountryOperator[] {
  if (country.code === 'PL') return Object.values(POLISH_MNC_OPERATORS).map(name => country.operators.find(op => op.name === name) ?? { name, color: '#788992' });
  return country.operators.filter(op => op.mnc?.length);
}
