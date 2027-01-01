export type MarkerShape = 'dots' | 'pins' | 'badges' | 'signs';
export type MarkerSize = 'compact' | 'normal' | 'large';
export type StationLabelsMode = 'none' | 'id' | 'full';
export type CoordFormat = 'DD' | 'DMS';
export type AzimuthOpacity = 0.2 | 0.45 | 0.75;
export type AzimuthLength = 'short' | 'normal' | 'long';

export interface AppSettings {
  markerShape: MarkerShape;
  markerSize: MarkerSize;
  showStationLabels: StationLabelsMode;
  highContrastMarkers: boolean;
  /** What a sign shows: the network's logo or the colour of the station's state, then the plate's lines. */
  signIcon: 'logo' | 'status';
  signNumber: boolean;
  signBands: boolean;
  signState: boolean;
  azimuthOpacity: AzimuthOpacity;
  azimuthLength: AzimuthLength;
  coordFormat: CoordFormat;
  smoothFlyTo: boolean;
  rememberMapLocation: boolean;
  autoShowAzimuthsOnSelect: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  markerShape: 'dots',
  markerSize: 'normal',
  showStationLabels: 'none',
  highContrastMarkers: false,
  signIcon: 'logo',
  signNumber: true,
  signBands: true,
  signState: true,
  azimuthOpacity: 0.45,
  azimuthLength: 'normal',
  coordFormat: 'DD',
  smoothFlyTo: true,
  rememberMapLocation: true,
  autoShowAzimuthsOnSelect: true,
};

export const SETTINGS_STORAGE_KEY = 'btmap.settings';

export function readSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export const MAP_VIEW_KEY = 'btmap.mapCenter';
export interface MapPlace { center: [number, number]; zoom: number }

/** Where the map opens: the place it was left at, if the user wants that remembered, else Warsaw. */
export function startPlace(settings?: Pick<AppSettings, 'rememberMapLocation'>): MapPlace {
  try {
    const saved = settings?.rememberMapLocation ? JSON.parse(localStorage.getItem(MAP_VIEW_KEY) || 'null') : null;
    if (saved && [saved.lat, saved.lng, saved.zoom].every(Number.isFinite)) return { center: [saved.lat, saved.lng], zoom: saved.zoom };
  } catch {
    // unreadable: start afresh
  }
  return { center: [52.2305, 21.0084], zoom: 12 };
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

function toDms(deg: number, isLat: boolean): string {
  const dir = isLat ? (deg >= 0 ? 'N' : 'S') : (deg >= 0 ? 'E' : 'W');
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const m = Math.floor((abs - d) * 60);
  const s = Math.round((abs - d - m / 60) * 3600);
  return `${d}°${m.toString().padStart(2, '0')}'${s.toString().padStart(2, '0')}" ${dir}`;
}

export function formatCoordinates(lat: number, lng: number, format: CoordFormat = 'DD'): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '—';
  if (format === 'DD') {
    return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  }
  return `${toDms(lat, true)}, ${toDms(lng, false)}`;
}
