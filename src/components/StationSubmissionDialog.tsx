import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { MapContainer, TileLayer, CircleMarker, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import {
  X,
  Plus,
  Trash2,
  Copy,
  AlertCircle,
  CheckCircle2,
  Send,
  Building,
  Building2,
  MapPin,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Check,
  Image as ImageIcon,
  Upload,
  Locate,
  RadioTower,
  Keyboard,
  Wand2,
  FilePen,
  Info,
  Signal,
  Compass,
  RefreshCw,
  HelpCircle,
  Loader2,
} from 'lucide-react';
import type { Photo, Submission, Tower, TowerResult } from '../types';
import { post, api, formatDate } from '../lib/api';
import { setFormLang, tf, tr, tp, tmsg } from '../lib/formI18n';
import { useI18n } from '../lib/i18n';
import { PHOTO_ACCEPT, choosePhoto, looksLikePhoto, photoDataUrl } from '../lib/photo';
import { monthLabel } from '../lib/photoDate';
import { dotScale } from '../lib/dots';
import { cachedPemReports, loadPemReports, loadPemPdf } from '../lib/pemCache';
import type { PemAntenna } from '../../shared/pem';
import { OPERATORS, operatorColor, operatorName } from '../../shared/operators';
import {
  RatTech,
  CellInput,
  validateCell,
  calculateEci,
  getAvailableBandsForOperator,
  findBandAllocation,
  bandPlanFor,
  POLISH_BAND_PLAN,
} from '../../shared/cellValidation';
import { COUNTRIES, countryAt, type CountryCode } from '../../shared/countries';
import { CountryFlag } from './CountryFlag';
import { operatorLogo } from './StationSheetParts';
import { splitAddress } from '../../shared/address';

const PROVINCES = [
  'Dolnośląskie', 'Kujawsko-pomorskie', 'Lubelskie', 'Lubuskie', 'Łódzkie', 'Małopolskie',
  'Mazowieckie', 'Opolskie', 'Podkarpackie', 'Podlaskie', 'Pomorskie', 'Śląskie',
  'Świętokrzyskie', 'Warmińsko-mazurskie', 'Wielkopolskie', 'Zachodniopomorskie',
];

const MAST_TYPES = [
  'Nieznany',
  'Wieża kratowa',
  'Wieża rurowa',
  'Wieża strunobetonowa',
  'Wieża',
  'Maszt',
  'Maszt z odciągami',
  'Maszt na dachu',
  'Dach budynku',
  'Wieża budynku',
  'Elewacja',
  'Komin',
  'Wieża kościoła',
  'Wieża ciśnień',
  'Silos / elewator',
  'Obiekt przemysłowy',
  'Słup oświetleniowy / energetyczny',
  'Wewnątrz budynku',
  'Inny',
];

/** Structure owners, grouped as they are shown in the owner list: the companies of the station's country. */
type OwnerGroup = { label: string; options: string[] };
const OWNER_GROUPS_BY_COUNTRY: Record<CountryCode, OwnerGroup[]> = {
  PL: [
    { label: '', options: ['Nieznany'] },
    { label: 'Operatorzy sieci', options: ['Orange', 'T-Mobile', 'Play', 'Plus'] },
    { label: 'Firmy wieżowe', options: ['Cellnex / Towerlink', 'On Tower Poland', 'Emitel'] },
    { label: 'Telekomunikacja i kolej', options: ['Exatel', 'Netia', 'PKP / PKP PLK'] },
    { label: 'Energetyka', options: ['PGE', 'Tauron', 'Enea', 'Energa'] },
  ],
  RO: [
    { label: '', options: ['Nieznany'] },
    { label: 'Operatorzy sieci', options: ['Orange RO', 'Vodafone RO', 'Telekom RO', 'Digi RO'] },
    { label: 'Firmy wieżowe', options: ['Vantage Towers'] },
    { label: 'Telekomunikacja i kolej', options: ['CFR'] },
    { label: 'Energetyka', options: ['Transelectrica'] },
  ],
  UA: [
    { label: '', options: ['Nieznany'] },
    { label: 'Operatorzy sieci', options: ['Kyivstar', 'Vodafone UA', 'lifecell'] },
    { label: 'Firmy wieżowe', options: ['Ukrainian Tower Company'] },
    { label: 'Telekomunikacja i kolej', options: ['Ukrtelecom', 'Ukrzaliznytsia'] },
    { label: 'Energetyka', options: ['Ukrenergo'] },
  ],
  EG: [
    { label: '', options: ['Nieznany'] },
    { label: 'Operatorzy sieci', options: ['Vodafone EG', 'Orange EG', 'Etisalat EG', 'WE'] },
  ],
  // Companies only: what the structure is (building, church tower, chimney…) belongs in "Konstrukcja".
};
const OWNER_GROUPS = OWNER_GROUPS_BY_COUNTRY.PL;
/** Every owner in every country (a picked mast may carry any of them). */
const OWNERS = Object.values(OWNER_GROUPS_BY_COUNTRY).flatMap(groups => groups.flatMap(g => g.options));
const BACKHAUL_OPTIONS = ['Nieznany', 'Radiolinia', 'Światłowód'];
const CELL_TYPES = ['macro', 'micro', 'indoor'] as const;
const MAX_AZIMUTHS = 15;
/** Photos sent with a submission; they join the station once it is approved. */
const MAX_PHOTOS = 10;

/** A cell row nothing was typed into: left out, so a station can be sent without cells. */
const isBlankCell = (c: CellInput) =>
  !String(c.band ?? '').trim() && !String(c.pci ?? '').trim() && !String(c.earfcn ?? '').trim() && !String(c.nodeId ?? '').trim() && !String(c.cellId ?? '').trim();

const RAT_ORDER: RatTech[] = ['5G', 'LTE', 'UMTS', 'GSM'];
const RAT_META: Record<RatTech, { gen: string; short: string }> = {
  '5G': { gen: '5G', short: 'NR' },
  LTE: { gen: '4G', short: 'LTE' },
  UMTS: { gen: '3G', short: 'UMTS' },
  GSM: { gen: '2G', short: 'GSM' },
};

const FIELD_LABELS: Record<string, string> = {
  band: 'Pasmo',
  pci: 'PCI',
  earfcn: 'Kanał',
  cellId: 'CID',
  nodeId: 'eNBID',
  azimuth: 'Azymut',
  lac: 'LAC',
  tac: 'TAC',
  tech: 'Technologia',
};

function plural(n: number, one: string, few: string, many: string) {
  if (n === 1) return one;
  const d = n % 10;
  const t = n % 100;
  if (d >= 2 && d <= 4 && (t < 12 || t > 14)) return few;
  return many;
}

const newId = () => 'c_' + Math.random().toString(36).slice(2, 10);

/** Extracts the MHz number (e.g. 700, 800, 900, 1800, 2100, 2600, 3500) without concatenating band codes like (B20). */
export function bandFreq(band: string): number {
  const cleaned = String(band || '').replace(/^[2345]g\b/i, '');
  const m = cleaned.match(/\d{3,4}/) || cleaned.match(/\d+/);
  return m ? Number(m[0]) : 0;
}

function sameFreq(a: number, b: number): boolean {
  if (a === b) return true;
  if ((a === 3500 || a === 3600) && (b === 3500 || b === 3600)) return true;
  return false;
}

function sortCellsByBand(list: CellInput[]): CellInput[] {
  return [...list].sort((a, b) => {
    if (a.tech !== b.tech) return RAT_ORDER.indexOf(a.tech) - RAT_ORDER.indexOf(b.tech);
    const fa = bandFreq(a.band);
    const fb = bandFreq(b.band);
    if (fa !== fb) {
      if (!fa) return 1;
      if (!fb) return -1;
      return fa - fb;
    }
    const azA = String(a.azimuth ?? '') === '' ? 9999 : Number(a.azimuth);
    const azB = String(b.azimuth ?? '') === '' ? 9999 : Number(b.azimuth);
    return azA - azB;
  });
}

interface SectorConfig {
  id: string;
  azimuth: string;
  freqs: number[];
}

interface UkePermitBand {
  tech: RatTech;
  freq: number;
  label: string;
}

interface Props {
  sourceTower?: Tower | null;
  /** Where a new station starts when there is no source tower: the middle of the main map. */
  initialCenter?: [number, number] | null;
  /** What is already known about a new station, e.g. from the log analyser. */
  initialOperator?: string | null;
  initialNotes?: string;
  /** The source station is a draft made from the user's own route; this says so in the form. */
  draftHint?: string;
  /** A waiting submission opened by a moderator: the form holds what its author sent and saves it back to the queue. */
  submission?: Submission | null;
  /** The station whose mast that submission was put on. */
  submissionMast?: Tower | null;
  onClose: () => void;
  onSuccess: () => void;
}

/** The station a waiting submission describes, so that the form opens with everything its author entered. */
const submittedStation = ({ data }: Submission): Tower => ({
  id: data.sourceTowerId || '', source: 'SUBMISSION', stationId: data.stationId || '', address: data.address || '', province: data.province || '',
  lat: Number(data.lat), lng: Number(data.lng), notes: data.notes || '', mastType: data.mastType || undefined,
  operators: [{ name: data.operator, bands: Array.isArray(data.cells) ? data.cells : [] }],
});

function MapController({
  center,
  onPick,
  onBoundsChange,
  onCenter,
}: {
  center: [number, number];
  onPick: (lat: number, lng: number) => void;
  onBoundsChange?: (bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number }) => void;
  /** The map's centre after the user moved it: the pin sits there. */
  onCenter: (lat: number, lng: number) => void;
}) {
  const map = useMap();
  const lastCenterRef = useRef<[number, number]>(center);
  /** The user is moving the map. Only that moves the station: zooming looks at it from another height. */
  const moved = useRef(false);

  // A map in a hidden tab (phones) has no size; once shown again it must measure itself, or its
  // centre (and so the country) comes out wrong.
  useEffect(() => {
    const el = map.getContainer();
    const observer = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) return;
      map.invalidateSize({ pan: false });
      map.setView(lastCenterRef.current, map.getZoom(), { animate: false });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [map]);

  useEffect(() => {
    const dist = Math.hypot(center[0] - lastCenterRef.current[0], center[1] - lastCenterRef.current[1]);
    if (dist > 1e-7) {
      lastCenterRef.current = center;
      map.setView(center, map.getZoom(), { animate: false });
    }
  }, [center[0], center[1], map]);

  useMapEvents({
    dragstart: () => { moved.current = true; },
    keydown: e => { if (e.originalEvent.key.startsWith('Arrow')) moved.current = true; },
    click: e => {
      lastCenterRef.current = [e.latlng.lat, e.latlng.lng];
      onPick(e.latlng.lat, e.latlng.lng);
      // The pin is the map's centre: a tap brings that point to the middle.
      map.panTo(e.latlng, { animate: true });
    },
    moveend: () => {
      const el = map.getContainer();
      if (el.clientWidth && el.clientHeight) {
        if (moved.current) {
          const c = map.getCenter();
          lastCenterRef.current = [c.lat, c.lng];
          onCenter(c.lat, c.lng);
        } else if (map.latLngToContainerPoint(lastCenterRef.current).distanceTo(map.getSize().divideBy(2)) >= 2) {
          // Two fingers never zoom exactly around the middle: back to the same place.
          map.setView(lastCenterRef.current, map.getZoom(), { animate: false });
          return;
        }
      }
      moved.current = false;
      if (onBoundsChange) {
        const b = map.getBounds();
        onBoundsChange({
          minLat: b.getSouth(),
          maxLat: b.getNorth(),
          minLng: b.getWest(),
          maxLng: b.getEast(),
        });
      }
    },
  });
  return null;
}

interface MiniMapProps {
  center: [number, number];
  showUkeLocations: boolean;
  ukeTowers: Tower[];
  activeTowerId: string | null;
  ukeMarker: [number, number] | null;
  onSelectUkeTower: (t: Tower) => void;
  /** Stations already in the BTMap database: picking one puts the new station on that mast. */
  dbTowers: Tower[];
  mastTowerId: string | null;
  onSelectMast: (t: Tower) => void;
  onPickLocation: (lat: number, lng: number) => void;
  onBoundsChange: (bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number }) => void;
  onCenter: (lat: number, lng: number) => void;
}

const NO_TOWERS: Tower[] = [];

/** The stations to choose from around the pin: registry entries as dots, those in the database as rings. */
function NearbyStations({ ukeTowers, activeTowerId, onSelectUkeTower, dbTowers, mastTowerId, onSelectMast }:
  Pick<MiniMapProps, 'ukeTowers' | 'activeTowerId' | 'onSelectUkeTower' | 'dbTowers' | 'mastTowerId' | 'onSelectMast'>) {
  const map = useMap();
  const [scale, setScale] = useState(() => dotScale(map.getZoom()));
  useMapEvents({ zoomend: () => setScale(dotScale(map.getZoom())) });
  return (
    <>
      {ukeTowers.map(t => {
        const isSelected = activeTowerId === t.id;
        const opCol = operatorColor(t.operators?.[0]?.name || 'Plus');
        return (
          <CircleMarker
            key={t.id}
            center={[t.lat, t.lng]}
            radius={isSelected ? Math.max(7, 9 * scale) : 7 * scale}
            pathOptions={{
              color: isSelected ? '#38bdf8' : '#ffffff',
              weight: isSelected ? 3 : Math.max(1, 2 * scale),
              fillColor: opCol,
              fillOpacity: 0.95,
            }}
            eventHandlers={{
              click: e => {
                L.DomEvent.stopPropagation(e);
                onSelectUkeTower(t);
              },
            }}
          >
            <Tooltip direction="top" offset={[0, -9]} opacity={0.96}>
              <div className="ss-uke-tooltip">
                <div className="ss-uke-tooltip-header">
                  <span className="ss-uke-tooltip-badge" style={{ background: opCol }}></span>
                  <strong>
                    {t.operators?.map(o => o.name).join(' / ') || 'UKE'} {t.stationId || ''}
                  </strong>
                </div>
                <div className="ss-uke-tooltip-addr">{t.address || t.province || tf('Pozwolenie radiowe UKE')}</div>
                <div className="ss-uke-tooltip-action">
                  {isSelected ? tf('✓ Wybrane pozwolenie') : tf('Kliknij, aby wybrać i wypełnić stację')}
                </div>
              </div>
            </Tooltip>
          </CircleMarker>
        );
      })}
      {dbTowers.map(t => {
        const isMast = mastTowerId === t.id;
        const names = t.operators?.map(o => o.name).join(' / ') || 'BTMap';
        const opCol = operatorColor(t.operators?.[0]?.name || 'Plus');
        // Database stations: a ring in the operator's colour, so they stand apart from UKE points.
        return (
          <CircleMarker
            key={`db-${t.id}`}
            center={[t.lat, t.lng]}
            radius={isMast ? Math.max(8, 11 * scale) : 9 * scale}
            pathOptions={{ color: isMast ? '#38bdf8' : opCol, weight: isMast ? 4 : Math.max(1.5, 3 * scale), fillColor: '#0b1220', fillOpacity: 0.55 }}
            eventHandlers={{
              click: e => {
                L.DomEvent.stopPropagation(e);
                onSelectMast(t);
              },
            }}
          >
            <Tooltip direction="top" offset={[0, -11]} opacity={0.96}>
              <div className="ss-uke-tooltip">
                <div className="ss-uke-tooltip-header">
                  <span className="ss-uke-tooltip-badge" style={{ background: opCol }}></span>
                  <strong>{tf('Stacja w bazie')}: {names} {t.stationId || ''}</strong>
                </div>
                <div className="ss-uke-tooltip-addr">
                  {t.address || t.province}
                  {t.mastType && t.mastType !== 'Nieznany' ? ` · ${t.mastType}` : ''}
                </div>
                <div className="ss-uke-tooltip-action">
                  {isMast ? tf('✓ Stacja stoi na tej wieży') : tf('Kliknij, aby postawić stację na tej wieży')}
                </div>
              </div>
            </Tooltip>
          </CircleMarker>
        );
      })}
    </>
  );
}

const SubmissionMiniMap = React.memo(function SubmissionMiniMap({
  center,
  showUkeLocations,
  ukeTowers,
  activeTowerId,
  ukeMarker,
  onSelectUkeTower,
  dbTowers,
  mastTowerId,
  onSelectMast,
  onPickLocation,
  onBoundsChange,
  onCenter,
}: MiniMapProps) {
  // Above the other stations, and letting clicks through to them.
  const pinLayer = useMemo(() => L.svg({ pane: 'markerPane' }), []);
  return (
    <div className="ss-map">
      <MapContainer
        center={center}
        zoom={16}
        zoomControl={false}
        scrollWheelZoom="center"
        touchZoom="center"
        doubleClickZoom="center"
        boxZoom={false}
        attributionControl={false}
        className="ss-map-inner"
        preferCanvas={true}
      >
        <TileLayer
          url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
          maxZoom={19}
        />
        <NearbyStations
          ukeTowers={showUkeLocations ? ukeTowers : NO_TOWERS}
          activeTowerId={activeTowerId}
          onSelectUkeTower={onSelectUkeTower}
          dbTowers={dbTowers}
          mastTowerId={mastTowerId}
          onSelectMast={onSelectMast}
        />
        <CircleMarker
          center={center}
          radius={7}
          renderer={pinLayer}
          interactive={false}
          pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#0ea5e9', fillOpacity: 1 }}
        />
        <MapController center={center} onPick={onPickLocation} onBoundsChange={onBoundsChange} onCenter={onCenter} />
        <MapButtons center={ukeMarker} onCenter={onCenter} />
      </MapContainer>
      <div className="ss-map-attr">{tf('BTMap · zobrazowanie Esri World Imagery')}</div>
    </div>
  );
});

function SelectBox({
  value,
  onChange,
  children,
  display,
  icon,
  className = '',
  invalid = false,
  chevron = 'updown',
}: {
  value: string;
  onChange: (v: string) => void;
  children: React.ReactNode;
  display?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
  invalid?: boolean;
  chevron?: 'updown' | 'down';
}) {
  // Options are still written as <option> children; they are read here and shown in a styled list.
  const options = React.Children.toArray(children)
    .filter((c): c is React.ReactElement<{ value?: string; disabled?: boolean; children?: React.ReactNode }> => React.isValidElement(c) && c.type === 'option')
    .map(c => ({ value: String(c.props.value ?? ''), label: textOf(c.props.children), disabled: Boolean(c.props.disabled) }))
    // A disabled empty option is only a prompt ("Wybierz pasmo"); the field shows it, the list does not.
    .filter(o => !(o.disabled && o.value === ''));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number; maxHeight: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const place = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const openUp = below < 220 && above > below;
    setPos({
      left: Math.min(r.left, window.innerWidth - Math.max(r.width, 180) - 8),
      width: Math.max(r.width, 180),
      ...(openUp ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
      maxHeight: Math.min(320, openUp ? above : below),
    });
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btnRef.current?.contains(t) && !listRef.current?.contains(t)) setOpen(false);
    };
    // The list is placed against the viewport, so it closes when anything around it scrolls or resizes.
    const onMove = (e: Event) => {
      if (listRef.current && e.target instanceof Node && listRef.current.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [open]);

  useEffect(() => {
    if (open) listRef.current?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const openList = () => {
    place();
    setActive(Math.max(0, options.findIndex(o => o.value === value)));
    setOpen(true);
  };
  const choose = (o: { value: string; disabled: boolean }) => {
    if (o.disabled) return;
    onChange(o.value);
    setOpen(false);
    btnRef.current?.focus();
  };
  const step = (dir: 1 | -1) => {
    setActive(i => {
      let n = i;
      for (let k = 0; k < options.length; k++) {
        n = (n + dir + options.length) % options.length;
        if (!options[n].disabled) return n;
      }
      return i;
    });
  };
  const portalHost = (btnRef.current?.closest('.ss-backdrop') as HTMLElement | null) || document.body;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`ss-select ${invalid ? 'is-invalid' : ''} ${open ? 'is-open' : ''} ${className}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) openList();
            else step(e.key === 'ArrowDown' ? 1 : -1);
          } else if ((e.key === 'Enter' || e.key === ' ') && open) {
            e.preventDefault();
            if (options[active]) choose(options[active]);
          } else if (e.key === 'Escape' && open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          } else if (e.key === 'Tab') {
            setOpen(false);
          }
        }}
      >
        {icon && <span className="ss-select-icon">{icon}</span>}
        <span className="ss-select-value">{display ?? (options.find(o => o.value === value)?.label || value)}</span>
        {chevron === 'updown' ? <ChevronsUpDown size={13} className="ss-select-chev" /> : <ChevronDown size={14} className="ss-select-chev" />}
      </button>
      {open && pos && createPortal(
        <ul
          ref={listRef}
          className="ss-dropdown"
          role="listbox"
          style={{ left: pos.left, top: pos.top, bottom: pos.bottom, minWidth: pos.width, maxHeight: pos.maxHeight }}
        >
          {options.map((o, i) => (
            <li
              key={`${o.value}-${i}`}
              role="option"
              aria-selected={o.value === value}
              aria-disabled={o.disabled || undefined}
              className={`${o.value === value ? 'is-selected' : ''} ${i === active ? 'is-active' : ''} ${o.disabled ? 'is-disabled' : ''}`}
              onMouseEnter={() => !o.disabled && setActive(i)}
              onMouseDown={e => {
                e.preventDefault();
                choose(o);
              }}
            >
              <span>{o.label}</span>
              {o.value === value && <Check size={14} />}
            </li>
          ))}
        </ul>,
        portalHost,
      )}
    </>
  );
}

/** Plain text of an option's children (strings, numbers and nested arrays). */
function textOf(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children);
  return '';
}

/** How each structure owner is shown: the brand's logo where the app has one, otherwise a plain icon. */
type OwnerIcon = 'tower' | 'unknown';
const OWNER_BRANDS: Record<string, { logo?: string; logoClass?: string; icon?: OwnerIcon }> = {
  Orange: { logo: '/logos/orange.svg', logoClass: 'is-square' },
  'T-Mobile': { logo: '/logos/tmobile.svg', logoClass: 'is-square' },
  Play: { logo: '/logos/play.svg', logoClass: 'is-play' },
  Plus: { logo: '/logos/plus.svg', logoClass: 'is-plus' },
  Emitel: { logo: '/logos/emitel.svg', logoClass: 'is-emitel' },
  Exatel: { logo: '/logos/exatel.png', logoClass: 'is-white' },
  Netia: { logo: '/logos/netia.png', logoClass: 'is-white' },
  PGE: { logo: '/logos/pge.png', logoClass: 'is-white' },
  Tauron: { logo: '/logos/tauron.png', logoClass: 'is-white' },
  Enea: { logo: '/logos/enea.png', logoClass: 'is-white' },
  'Cellnex / Towerlink': { logo: '/logos/cellnex.svg', logoClass: 'is-white-wide' },
  // On Tower Poland belongs to the Cellnex group and is shown with the Cellnex logo.
  'On Tower Poland': { logo: '/logos/cellnex.svg', logoClass: 'is-white-wide' },
  'PKP / PKP PLK': { logo: '/logos/pkp-plk.png', logoClass: 'is-white-wide' },
  Energa: { logo: '/logos/energa.png', logoClass: 'is-white-wide' },
  Nieznany: { icon: 'unknown' },
};

const OWNER_ICONS: Record<OwnerIcon, React.ReactNode> = {
  tower: <RadioTower size={14} />,
  unknown: <HelpCircle size={14} />,
};

function OwnerMark({ owner }: { owner: string }) {
  const tile = OWNER_BRANDS[owner] ? null : operatorLogo(owner);
  if (tile) return <span className="ss-owner-mark is-square"><img src={tile} alt="" /></span>;
  // A named company without a logo gets a mast icon; the question mark is for "Nieznany" only.
  const brand = OWNER_BRANDS[owner] || { icon: owner === 'Nieznany' ? ('unknown' as const) : ('tower' as const) };
  if (brand.logo) {
    return (
      <span className={`ss-owner-mark ${brand.logoClass || ''}`}>
        <img src={brand.logo} alt="" />
      </span>
    );
  }
  return <span className="ss-owner-mark is-icon">{OWNER_ICONS[brand.icon || 'unknown']}</span>;
}

/** Drawn icons of the structure types (24 × 24, stroked in the current colour). */
const MAST_ICON_PATHS: Record<string, React.ReactNode> = {
  'Wieża kratowa': (<><path d="M8 21 11 3h2l3 18" /><path d="m8.7 17 6.6-4M15.3 17l-6.6-4M9.5 12l5-4M14.5 12l-5-4" /></>),
  'Wieża rurowa': (<><path d="M11 21 11.4 8h1.2L13 21" /><path d="M8.5 8h7M9 4v4M15 4v4M12 3.5V8" /></>),
  'Wieża strunobetonowa': (<><path d="M10.5 21 11.2 9h1.6l.7 12" /><circle cx="12" cy="6" r="2.5" /><path d="M9.5 6h-2M14.5 6h2" /></>),
  'Wieża': (<><path d="M12 21V7" /><path d="M7 4.5 12 7l5-2.5M12 7V3" /><path d="M9 21l3-4 3 4" /></>),
  'Maszt': (<><path d="M12 21V9" /><circle cx="12" cy="7.5" r="1.4" /><path d="M8.6 4.4a5 5 0 0 0 0 6.2M15.4 4.4a5 5 0 0 1 0 6.2M6.3 2.5a8 8 0 0 0 0 10M17.7 2.5a8 8 0 0 1 0 10" /></>),
  'Maszt z odciągami': (<><path d="M12 21V3" /><path d="M12 6 5 21M12 6l7 15" /><path d="M10.5 3h3" /></>),
  'Maszt na dachu': (<><path d="M3 21v-7h18v7" /><path d="M6 14V7M10 14V5M14 14V5M18 14V7" /><path d="M5 9h2M9 7h2M13 7h2M17 9h2" /></>),
  'Dach budynku': (<><path d="M4 21V11l8-7 8 7v10Z" /><path d="M10 21v-5h4v5" /></>),
  'Wieża budynku': (<><path d="M4 21V13h5V6l3-3 3 3v15" /><path d="M15 21v-6h5v6" /><path d="M11 9h2M11 13h2" /></>),
  'Elewacja': (<><path d="M5 21V4h11v17" /><path d="M8 8h2M12 8h1M8 12h2M12 12h1M8 16h2M12 16h1" /><path d="M16 9h2.5M18.5 6v6" /></>),
  'Komin': (<><path d="M10 21 11 5h2l1 16" /><path d="M10.6 11h2.8M10.3 16h3.4" /><path d="M8.5 7.5h2.3M13.2 7.5h2.3M8.5 6v3M15.5 6v3" /></>),
  'Wieża kościoła': (<><path d="M9 21V11l3-6 3 6v10" /><path d="M12 5V2M11 3h2" /><path d="M11 21v-3h2v3" /></>),
  'Wieża ciśnień': (<><path d="M7 5.5h10v5H7Z" /><path d="M9 10.5 8 21M15 10.5l1 10.5M8.6 16h6.8" /></>),
  'Silos / elewator': (<><path d="M6 21V7a2.5 2.5 0 0 1 5 0v14" /><path d="M11 21V9a2.5 2.5 0 0 1 5 0v12" /><path d="M16 21v-9h3v9" /></>),
  'Obiekt przemysłowy': (<><path d="M3 21V12l5 3v-3l5 3v-3l5 3V5h3v16Z" /></>),
  'Słup oświetleniowy / energetyczny': (<><path d="M12 21V3" /><path d="M6.5 6h11M8 10h8" /><path d="m9.5 21 2.5-4 2.5 4" /></>),
  'Wewnątrz budynku': (<><path d="M4 21V10l8-6 8 6v11" /><path d="M12 19v-5" /><path d="M10 12a2.8 2.8 0 0 1 4 0M8.5 10.5a5 5 0 0 1 7 0" /></>),
  Inny: (<><circle cx="7" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="17" cy="12" r="1" /></>),
};

/** "Nieznany" has no icon, like a placeholder; the others a thin line drawing in the muted colour. */
function MastMark({ type }: { type: string }) {
  const icon = MAST_ICON_PATHS[type];
  return (
    <span className="ss-owner-mark ss-mast-mark">
      {icon && (
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {icon}
        </svg>
      )}
    </span>
  );
}

/** A select whose options carry the owner's logo; a native select cannot show images in its list. */
function OwnerSelect({ value, options, onChange, groups = OWNER_GROUPS, mark = (v: string) => <OwnerMark owner={v} />, label = 'Właściciel konstrukcji' }: {
  value: string; options: string[]; onChange: (v: string) => void;
  groups?: { label: string; options: string[] }[]; mark?: (v: string) => React.ReactNode; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(() => Math.max(0, options.indexOf(value)));
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const choose = (v: string) => {
    onChange(v);
    setOpen(false);
  };

  return (
    <div
      className="ss-owner-select"
      ref={wrapRef}
      onKeyDown={e => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (!open) {
            setOpen(true);
            setActive(Math.max(0, options.indexOf(value)));
          } else {
            setActive(i => (i + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
          }
        } else if ((e.key === 'Enter' || e.key === ' ') && open) {
          e.preventDefault();
          choose(options[active]);
        }
      }}
    >
      <button
        type="button"
        className="ss-select ss-owner-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setActive(Math.max(0, options.indexOf(value)));
          setOpen(o => !o);
        }}
      >
        {mark(value)}
        <span className={`ss-select-value ${value === 'Nieznany' ? 'ss-placeholder' : ''}`}>{tf(value)}</span>
        <ChevronDown size={14} className="ss-select-chev" />
      </button>
      {open && (
        <ul className="ss-owner-list" role="listbox" aria-label={tf(label)}>
          {groups.map(group => (
            <React.Fragment key={group.label || 'none'}>
              {group.label && <li className="ss-owner-group" role="presentation">{tf(group.label)}</li>}
              {group.options.map(o => {
                const i = options.indexOf(o);
                return (
                  <li
                    key={o}
                    role="option"
                    aria-selected={o === value}
                    className={`${o === value ? 'is-selected' : ''} ${i === active ? 'is-active' : ''}`}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={e => {
                      e.preventDefault();
                      choose(o);
                    }}
                  >
                    {mark(o)}
                    <span>{tf(o)}</span>
                    {o === value && <Check size={14} className="ss-owner-check" />}
                  </li>
                );
              })}
            </React.Fragment>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function StationSubmissionDialog({ sourceTower: openedTower, initialCenter, initialOperator: knownOperator, initialNotes, draftHint, submission, submissionMast, onClose, onSuccess }: Props) {
  const { lang } = useI18n();
  const sourceTower = useMemo(() => (submission ? submittedStation(submission) : openedTower), [submission, openedTower]);
  /** What the author of a submission under review sent; undefined when the form is for a submission of one's own. */
  const review = submission?.data;
  // Module-level so the form's own sub-components (lists, map tooltips) follow it too.
  setFormLang(lang);
  const [activeSourceTower, setActiveSourceTower] = useState<Tower | null>(sourceTower || null);
  const [showUkeLocations, setShowUkeLocations] = useState(true);
  const [ukeTowers, setUkeTowers] = useState<Tower[]>([]);
  const [loadingUke, setLoadingUke] = useState(false);
  const [showDbStations, setShowDbStations] = useState(true);
  const [dbTowers, setDbTowers] = useState<Tower[]>([]);
  // A station already in the database whose mast the new station shares (another operator's tower).
  const [mastTower, setMastTower] = useState<Tower | null>(submissionMast || null);
  // With the canvas renderer a click on a marker also reaches the map; that click must not undo the pick.
  const mastPickedAt = useRef(0);
  const [mapBounds, setMapBounds] = useState<{ minLat: number; maxLat: number; minLng: number; maxLng: number } | null>(null);

  const fromRoute = activeSourceTower?.source === 'SUBMISSION' && !review;
  /** A station of a registry or of BTMap, which a draft is not. */
  const listedTower = fromRoute ? null : activeSourceTower;

  const initialOperator = useMemo(
    () => (activeSourceTower?.operators?.[0]?.name ? operatorName(activeSourceTower.operators[0].name) : knownOperator || 'Plus'),
    [activeSourceTower, knownOperator]
  );

  // Opening a BTMap station (its "Edit" button) is an update of that station, not a new one.
  const [stationMode, setStationMode] = useState<'new' | 'existing'>(sourceTower?.source === 'BTMAP' ? 'existing' : 'new');
  const isEdit = stationMode === 'existing' && activeSourceTower?.source === 'BTMAP';
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showErrorList, setShowErrorList] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  // Phones show one half of the form at a time: the station, or its cells.
  const [mobileTab, setMobileTab] = useState<'station' | 'cells'>('station');

  // Station
  const [operator, setOperator] = useState(initialOperator);
  const [stationId, setStationId] = useState(sourceTower?.stationId || '');
  const [stationName, setStationName] = useState(review?.name || '');
  const [backhaul, setBackhaul] = useState(review?.backhaul || 'Nieznany');
  const [notes, setNotes] = useState(sourceTower?.notes || initialNotes || '');

  // Location
  const start = sourceTower?.lat ? [sourceTower.lat, sourceTower.lng] : initialCenter && countryAt(initialCenter[0], initialCenter[1]) ? initialCenter : [52.23, 21.01];
  const [lat, setLat] = useState(start[0].toFixed(6));
  const [lng, setLng] = useState(start[1].toFixed(6));
  const [province, setProvince] = useState(sourceTower?.province || 'Mazowieckie');
  const [city, setCity] = useState(() => splitAddress(sourceTower?.address || '').city);
  const [address, setAddress] = useState(() => splitAddress(sourceTower?.address || '').street);
  const [mastType, setMastType] = useState(sourceTower?.mastType || 'Nieznany');
  const [owner, setOwner] = useState(review?.owner || 'Nieznany');
  const [mastDescription, setMastDescription] = useState(review?.mastDescription || '');
  const [geoBusy, setGeoBusy] = useState(false);

  // Sectors & Azimuths
  const [azimuthsOpen, setAzimuthsOpen] = useState(true);
  const [sectors, setSectors] = useState<SectorConfig[]>([]);
  const [pemStatus, setPemStatus] = useState<'idle' | 'loading' | 'loaded' | 'none'>('idle');
  const [pemAntennas, setPemAntennas] = useState<PemAntenna[]>([]);

  // Photos
  const [photosOpen, setPhotosOpen] = useState(true);
  const [photos, setPhotos] = useState<{ id: string; preview: string; file: File; takenAt: string | null }[]>([]);
  /** Photos the author of a submission under review sent, without those the moderator took out. */
  const [sentPhotos, setSentPhotos] = useState<Array<{ url: string; caption?: string | null; takenAt?: string | null }>>(review?.photos || []);
  /** Photos still being read or converted, and why the last ones were refused. */
  const [photosWaiting, setPhotosWaiting] = useState(0);
  const [photoErrors, setPhotoErrors] = useState<string[]>([]);
  // Photos the station already has (editing a BTMap station): shown, kept; new ones are added to them.
  const [stationPhotos, setStationPhotos] = useState<Photo[]>([]);
  useEffect(() => {
    if (activeSourceTower?.source !== 'BTMAP') { setStationPhotos([]); return; }
    let active = true;
    api<Photo[]>(`/towers/${encodeURIComponent(activeSourceTower.id)}/photos`)
      .then(list => { if (active) setStationPhotos((list || []).filter(p => p.status !== 'PENDING')); })
      .catch(() => { if (active) setStationPhotos([]); });
    return () => { active = false; };
  }, [activeSourceTower?.id, activeSourceTower?.source]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // RAT
  const [activeTechs, setActiveTechs] = useState<Record<RatTech, boolean>>({ '5G': false, LTE: true, UMTS: false, GSM: false });
  const [techOpen, setTechOpen] = useState<Record<RatTech, boolean>>({ '5G': true, LTE: true, UMTS: true, GSM: true });
  const [cells, setCells] = useState<CellInput[]>([]);
  const [lteTac, setLteTac] = useState('');
  const [umtsRnc, setUmtsRnc] = useState('');
  const [umtsLac, setUmtsLac] = useState('');
  const [gsmLac, setGsmLac] = useState('');

  // Submit
  const [editorNote, setEditorNote] = useState('');
  // Missing required values are pointed out only after the first submit attempt, not while the form is still empty.
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [isDone, setIsDone] = useState(false);

  // Extract unique UKE bands for the selected operator, sorted lowest -> highest MHz
  const ukePermitBands = useMemo<UkePermitBand[]>(() => {
    // A submission brings its own cells; building them from the sectors would drop some.
    if (activeSourceTower?.source === 'SUBMISSION') return [];
    const opEntry = activeSourceTower?.operators?.find(o => operatorName(o.name) === operator) || activeSourceTower?.operators?.[0];
    if (!opEntry?.bands?.length) return [];
    const map = new Map<string, UkePermitBand>();
    for (const b of opEntry.bands) {
      const raw = b.tech.toUpperCase();
      let t: RatTech | null = null;
      if (raw === 'NR' || raw === '5G') t = '5G';
      else if (raw === 'LTE' || raw === '4G') t = 'LTE';
      else if (raw === 'UMTS' || raw === '3G') t = 'UMTS';
      else if (raw === 'GSM' || raw === '2G') t = 'GSM';
      if (!t) continue;
      const freq = bandFreq(b.band);
      if (!freq) continue;
      const alloc = POLISH_BAND_PLAN.find(
        p => p.tech === t && sameFreq(p.freqMhz, freq) && (p.duplex === 'FDD' || freq === 3500 || freq === 3600)
      );
      const label = alloc?.label || String(b.band);
      const key = `${t}:${alloc?.freqMhz || freq}`;
      if (!map.has(key)) {
        map.set(key, { tech: t, freq: alloc?.freqMhz || freq, label });
      }
    }
    return [...map.values()].sort((a, b) => a.freq - b.freq || RAT_ORDER.indexOf(a.tech) - RAT_ORDER.indexOf(b.tech));
  }, [activeSourceTower, operator]);

  const ukeUniqueFreqs = useMemo(() => {
    const set = new Set<number>(ukePermitBands.map(b => b.freq));
    return [...set].sort((a, b) => a - b);
  }, [ukePermitBands]);

  const ukeAzimuths = useMemo(() => {
    const set = new Set<number>();
    for (const op of activeSourceTower?.operators || []) {
      for (const b of op.bands || []) if (typeof b.azimuth === 'number') set.add(b.azimuth);
    }
    return [...set].sort((a, b) => a - b);
  }, [activeSourceTower]);

  // Build cells from sectors + UKE permit bands while preserving any existing user edits (eNBID, CLID, PCI, EARFCN)
  const buildCellsFromSectors = (nextSectors: SectorConfig[], permitBands: UkePermitBand[], prevCells: CellInput[]) => {
    if (!permitBands.length) {
      return prevCells.length
        ? sortCellsByBand(prevCells)
        : [{ id: newId(), tech: 'LTE' as RatTech, band: '', azimuth: '', pci: '', earfcn: '', nodeId: '', cellId: '', cellType: 'macro' as const, notes: '' }];
    }

    const usedPrevIds = new Set<string>();
    const nextCells: CellInput[] = [];

    for (const pb of permitBands) {
      const matchingSectors = nextSectors.filter(s => s.freqs.some(f => sameFreq(f, pb.freq)));
      for (const sec of matchingSectors) {
        const existing = prevCells.find(
          c => !usedPrevIds.has(c.id!) && c.tech === pb.tech && bandFreq(c.band) === pb.freq && (c.azimuth === sec.azimuth || !c.azimuth)
        );
        if (existing) {
          usedPrevIds.add(existing.id!);
          nextCells.push({ ...existing, band: pb.label, azimuth: sec.azimuth });
        } else {
          nextCells.push({
            id: newId(),
            tech: pb.tech,
            band: pb.label,
            azimuth: sec.azimuth,
            pci: '',
            earfcn: '',
            nodeId: '',
            cellId: '',
            mode: pb.tech === '5G' ? 'NSA' : undefined,
            isIot: false,
            cellType: 'macro',
            notes: '',
          });
        }
      }
    }

    return sortCellsByBand(nextCells);
  };

  // Convert SI2PEM antennas into SectorConfig[]
  const sectorsFromPemAntennas = (antennas: PemAntenna[], defaultFreqs: number[]): SectorConfig[] => {
    const byAz = new Map<number, Set<number>>();
    for (const ant of antennas) {
      if (ant.azimuth === null || !Number.isFinite(ant.azimuth)) continue;
      const az = Math.round(ant.azimuth) % 360;
      if (!byAz.has(az)) byAz.set(az, new Set<number>());
      const set = byAz.get(az)!;
      for (const rawBand of ant.bands || []) {
        const f = bandFreq(rawBand);
        if (f) {
          // Match 3600 in PEM to 3500 if UKE uses 3500
          const canonical = defaultFreqs.find(df => sameFreq(df, f)) ?? f;
          set.add(canonical);
        }
      }
    }
    const sortedAz = [...byAz.keys()].sort((a, b) => a - b);
    if (!sortedAz.length) return [];
    return sortedAz.map(az => {
      const antFreqs = [...(byAz.get(az) || [])].sort((a, b) => a - b);
      return {
        id: newId(),
        azimuth: String(az),
        freqs: antFreqs.length ? antFreqs : [...defaultFreqs],
      };
    });
  };

  // Initialize sectors & cells when sourceTower or operator changes
  const reviewLoaded = useRef(false);
  useEffect(() => {
    // What the moderator has already corrected stays when they change the operator.
    if (review && reviewLoaded.current) return;
    reviewLoaded.current = Boolean(review);
    const sentAzimuths: string[] = (review?.azimuths || []).map(String);
    // Editing a BTMap station: its own cells, with every number the community gave, not only its bands.
    const opEntry = activeSourceTower?.operators?.find(o => operatorName(o.name) === operator) || activeSourceTower?.operators?.[0];
    if ((activeSourceTower?.source === 'BTMAP' || activeSourceTower?.source === 'SUBMISSION') && opEntry?.bands?.length) {
      const plan = bandPlanFor(operator, countryAt(activeSourceTower.lat, activeSourceTower.lng));
      const techOf = (raw: string): RatTech | null => {
        const t = raw.toUpperCase();
        return t === 'NR' || t === '5G' ? '5G' : t === 'LTE' || t === '4G' || t === 'IOT' ? 'LTE' : t === 'UMTS' || t === '3G' ? 'UMTS' : t === 'GSM' || t === '2G' ? 'GSM' : null;
      };
      const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));
      const loaded: CellInput[] = [];
      for (const b of opEntry.bands) {
        const tech = techOf(b.tech);
        if (!tech) continue;
        // The stored band is a code or a label ("b3", "1800 (b3)") or the plain MHz of a UKE entry.
        const alloc = findBandAllocation(tech, String(b.band), plan)
          ?? plan.find(p => p.tech === tech && sameFreq(p.freqMhz, bandFreq(String(b.band)) || 0));
        loaded.push({
          id: newId(), tech, band: alloc?.label || String(b.band),
          azimuth: text(b.azimuth), pci: text(b.pci), earfcn: text(b.earfcn),
          nodeId: text(b.nodeId), cellId: text(b.cellId),
          cellType: (b.cellType as CellInput['cellType']) || 'macro', mode: b.mode, isIot: Boolean(b.isIot) || b.tech.toUpperCase() === 'IOT', notes: review ? text((b as { notes?: string }).notes) : '',
          // No column of their own in the form (it has one TAC and LAC per technology): kept as they are.
          tac: b.tac ?? undefined, lac: b.lac ?? undefined, rnc: b.rnc ?? undefined, bsic: b.bsic ?? undefined, bandwidth: b.bandwidth ?? undefined,
        });
      }
      if (loaded.length) {
        const bands = opEntry.bands;
        const first = (tech: string, key: 'tac' | 'lac') => bands.find(b => b.tech.toUpperCase() === tech && b[key] != null)?.[key];
        setLteTac(text(first('LTE', 'tac')));
        setUmtsLac(text(first('UMTS', 'lac')));
        setGsmLac(text(first('GSM', 'lac')));
        setUmtsRnc(text(bands.find(b => b.tech.toUpperCase() === 'UMTS' && b.nodeId != null)?.nodeId));
        const enabled: Record<RatTech, boolean> = { '5G': false, LTE: false, UMTS: false, GSM: false };
        for (const c of loaded) enabled[c.tech] = true;
        setActiveTechs(enabled);
        const az = [...new Set([...loaded.map(c => String(c.azimuth)), ...sentAzimuths].filter(Boolean))];
        setSectors(az.map(a => ({ id: newId(), azimuth: a, freqs: [...new Set(loaded.filter(c => String(c.azimuth) === a).map(c => bandFreq(c.band) || 0).filter(Boolean))] })));
        setCells(sortCellsByBand(loaded));
        return;
      }
    }
    if (!ukePermitBands.length) {
      setSectors(sentAzimuths.map(azimuth => ({ id: newId(), azimuth, freqs: [] })));
      setCells([{ id: newId(), tech: 'LTE', band: '', azimuth: '', pci: '', earfcn: '', nodeId: '', cellId: '', cellType: 'macro', notes: '' }]);
      setActiveTechs({ '5G': false, LTE: true, UMTS: false, GSM: false });
      return;
    }

    const enabled: Record<RatTech, boolean> = { '5G': false, LTE: false, UMTS: false, GSM: false };
    for (const pb of ukePermitBands) enabled[pb.tech] = true;
    setActiveTechs(enabled);

    // Default to UKE azimuths if present, otherwise 3 sectors (S1, S2, S3)
    const initialAz = ukeAzimuths.length ? ukeAzimuths.map(String) : ['', '', ''];
    const initialSectors: SectorConfig[] = initialAz.map(az => ({
      id: newId(),
      azimuth: az,
      freqs: [...ukeUniqueFreqs],
    }));
    setSectors(initialSectors);
    setCells(buildCellsFromSectors(initialSectors, ukePermitBands, []));
  }, [activeSourceTower, operator, ukePermitBands, ukeUniqueFreqs, ukeAzimuths]);

  // Quick metadata check for SI2PEM reports (fast JSON, no heavy background PDF download)
  useEffect(() => {
    if (!activeSourceTower || review || fromRoute) {
      setPemStatus('idle');
      return;
    }
    const cached = cachedPemReports(activeSourceTower, operator);
    if (cached) {
      setPemStatus(cached.reports?.some(r => r.kind === 'pdf') ? 'loaded' : 'none');
      return;
    }
    let active = true;
    loadPemReports(activeSourceTower, operator)
      .then(res => {
        if (!active) return;
        setPemStatus(res?.reports?.some(r => r.kind === 'pdf') ? 'loaded' : 'none');
      })
      .catch(() => {
        if (active) setPemStatus('none');
      });
    return () => {
      active = false;
    };
  }, [activeSourceTower, operator]);

  // Close dropdown menus on outside click
  useEffect(() => {
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openMenu]);

  const [mapCenter, setMapCenter] = useState<[number, number]>(() => {
    const a = Number(String(lat).replace(',', '.'));
    const b = Number(String(lng).replace(',', '.'));
    return Number.isFinite(a) && Number.isFinite(b) ? [a, b] : [52.23, 21.01];
  });
  // The pin decides the country: its operators, band plan and validation.
  const country = useMemo(() => countryAt(mapCenter[0], mapCenter[1]), [mapCenter[0], mapCenter[1]]);
  const countryOperators = useMemo(
    () => (country ?? COUNTRIES.PL).operators.filter(o => o.name !== 'Inne' && o.name !== 'PKP PLK'),
    [country]
  );
  useEffect(() => {
    if (country && !countryOperators.some(o => o.name === operator)) setOperator(countryOperators[0].name);
  }, [country, countryOperators, operator]);
  const ownerGroups = OWNER_GROUPS_BY_COUNTRY[country?.code ?? 'PL'];
  const countryOwners = useMemo(() => ownerGroups.flatMap(g => g.options), [ownerGroups]);
  // Another country's company is not offered: the owner is cleared when the station moves across a border.
  useEffect(() => {
    if (!countryOwners.includes(owner) && owner !== review?.owner) setOwner('Nieznany');
  }, [countryOwners, owner, review?.owner]);

  // A station without a registry number (no UKE permit picked, or outside Poland, where there is
  // no registry at all) gets a BTMap ID: BT_<country>_<eNBID of the first LTE cell>, or a number
  // derived from its position. An ID typed by hand, taken from UKE or already stored is kept;
  // an edited station that has none gets one too.
  const firstEnb = cells.find(c => c.tech === 'LTE' && String(c.nodeId ?? '').trim())?.nodeId;
  const isAutoId = /^BT_[A-Z]{2}_\d+$/.test(stationId.trim());
  useEffect(() => {
    if (!country) return;
    // Kept: an ID typed by hand or from UKE, and the one the edited station already has.
    if (stationId.trim() && (!isAutoId || ((isEdit || review) && stationId.trim() === String(sourceTower?.stationId ?? '').trim()))) return;
    const [a, b] = mapCenter;
    const fromPosition = ((((Math.trunc(a * 1e4) * 31 + Math.trunc(b * 1e4)) % 900000) + 900000) % 900000) + 100000;
    const id = `BT_${country.code}_${firstEnb ? String(firstEnb).trim() : fromPosition}`;
    if (id !== stationId) setStationId(id);
  }, [isEdit, review, isAutoId, country, mapCenter, firstEnb, stationId, sourceTower?.stationId]);

  useEffect(() => {
    const a = Number(String(lat).replace(',', '.'));
    const b = Number(String(lng).replace(',', '.'));
    if (!countryAt(a, b)) return;
    const timer = setTimeout(() => {
      setMapCenter([a, b]);
    }, 400);
    return () => clearTimeout(timer);
  }, [lat, lng]);

  useEffect(() => {
    if (!showUkeLocations) {
      setUkeTowers([]);
      return;
    }
    const center = mapCenter;
    const minLat = mapBounds ? mapBounds.minLat : center[0] - 0.04;
    const maxLat = mapBounds ? mapBounds.maxLat : center[0] + 0.04;
    const minLng = mapBounds ? mapBounds.minLng : center[1] - 0.07;
    const maxLng = mapBounds ? mapBounds.maxLng : center[1] + 0.07;

    const abort = new AbortController();
    setLoadingUke(true);
    const timer = setTimeout(() => {
      api<TowerResult>(`/towers?source=UKE&minimal=1&minLat=${minLat}&maxLat=${maxLat}&minLng=${minLng}&maxLng=${maxLng}&limit=40`, {
        signal: abort.signal,
      })
        .then(res => {
          setUkeTowers(res.items || []);
          setLoadingUke(false);
        })
        .catch(err => {
          if (err.name !== 'AbortError') {
            setLoadingUke(false);
          }
        });
    }, 350);

    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [mapCenter[0], mapCenter[1], mapBounds, showUkeLocations]);

  // Stations already in the BTMap database around the pin, to put the new station on their mast.
  useEffect(() => {
    if (!showDbStations) {
      setDbTowers([]);
      return;
    }
    const center = mapCenter;
    const minLat = mapBounds ? mapBounds.minLat : center[0] - 0.04;
    const maxLat = mapBounds ? mapBounds.maxLat : center[0] + 0.04;
    const minLng = mapBounds ? mapBounds.minLng : center[1] - 0.07;
    const maxLng = mapBounds ? mapBounds.maxLng : center[1] + 0.07;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      api<TowerResult>(`/towers?source=BTMAP&minimal=1&minLat=${minLat}&maxLat=${maxLat}&minLng=${minLng}&maxLng=${maxLng}&limit=40`, {
        signal: abort.signal,
      })
        .then(res => setDbTowers((res.items || []).filter(t => t.id !== sourceTower?.id)))
        .catch(() => {});
    }, 350);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [mapCenter[0], mapCenter[1], mapBounds, showDbStations, sourceTower?.id]);

  /**
   * Puts the new station on the mast of a station already in the database: its exact position,
   * address and structure. The UKE permit, operator and cells stay as they are.
   */
  const handleSelectMast = useCallback((tower: Tower) => {
    mastPickedAt.current = Date.now();
    setMastTower(tower);
    setLat(tower.lat.toFixed(6));
    setLng(tower.lng.toFixed(6));
    setMapCenter([tower.lat, tower.lng]);
    if (tower.province) setProvince(tower.province);
    if (tower.address) {
      const parts = splitAddress(tower.address);
      setCity(parts.city);
      setAddress(parts.street);
    }
    if (tower.mastType && tower.mastType !== 'Nieznany') setMastType(tower.mastType);
    const towerOwner = (tower as Tower & { owner?: string }).owner;
    if (towerOwner && OWNERS.includes(towerOwner)) setOwner(towerOwner);
  }, []);

  const handleSelectUkeTower = useCallback((tower: Tower) => {
    setActiveSourceTower(tower);
    // The permit's own coordinates replace those of a mast picked before.
    setMastTower(null);
    const newLat = tower.lat.toFixed(6);
    const newLng = tower.lng.toFixed(6);
    setLat(newLat);
    setLng(newLng);
    setMapCenter([tower.lat, tower.lng]);
    if (tower.stationId) setStationId(tower.stationId);
    if (tower.province) setProvince(tower.province);
    if (tower.address) {
      const parts = splitAddress(tower.address);
      setCity(parts.city);
      setAddress(parts.street);
    }
    if (tower.mastType) setMastType(tower.mastType);
    if (tower.notes) setNotes(tower.notes);
    if (tower.operators && tower.operators.length > 0) {
      setOperator(prevOp => {
        const matching = tower.operators.find(o => operatorName(o.name) === prevOp);
        return matching ? prevOp : (tower.operators[0] ? operatorName(tower.operators[0].name) : prevOp);
      });
    }
  }, []);

  /** Reviewing a submission: a registry station on the map gives its exact place, the rest stays as sent. */
  const handleSnapToUkeTower = useCallback((tower: Tower) => {
    mastPickedAt.current = Date.now();
    setMastTower(null);
    setLat(tower.lat.toFixed(6));
    setLng(tower.lng.toFixed(6));
    setMapCenter([tower.lat, tower.lng]);
  }, []);

  const handleClearUkeTower = () => {
    setActiveSourceTower(null);
  };

  // The pin is the centre of the map: moving the map moves it, so the country (and with it the
  // operators, bands and validation) is the one the station was put in. Zooming leaves it in place.
  const metres = (a: number, b: number, c: number, d: number) =>
    Math.hypot((a - c) * 111_320, (b - d) * 111_320 * Math.cos((a * Math.PI) / 180));
  const followCenter = useCallback((a: number, b: number) => {
    if (!countryAt(a, b)) return; // outside the supported countries: the pin stays where it was
    setLat(a.toFixed(6));
    setLng(b.toFixed(6));
    setMapCenter(prev => (Math.abs(prev[0] - a) < 1e-7 && Math.abs(prev[1] - b) < 1e-7 ? prev : [a, b]));
    // A picked mast or UKE entry stays picked while the pin is on it.
    setMastTower(m => (m && metres(m.lat, m.lng, a, b) > 40 ? null : m));
    setActiveSourceTower(t => (t && t.source !== 'BTMAP' && t.source !== 'SUBMISSION' && metres(t.lat, t.lng, a, b) > 40 ? null : t));
  }, []);

  const pickLocation = (a: number, b: number) => {
    if (Date.now() - mastPickedAt.current < 400) return;
    setLat(a.toFixed(6));
    setLng(b.toFixed(6));
    // A pin moved by hand is no longer on the picked mast.
    setMastTower(null);
  };

  const autoAddress = async () => {
    setGeoBusy(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${mapCenter[0]}&lon=${mapCenter[1]}&zoom=18&addressdetails=1&accept-language=pl`
      );
      if (!res.ok) return;
      const data = await res.json();
      const a = data.address || {};
      const town = a.city || a.town || a.village || a.hamlet || a.municipality || '';
      const street = [a.road || a.pedestrian || '', a.house_number || ''].filter(Boolean).join(' ');
      if (town) setCity(town);
      if (street) setAddress(street);
      const state = String(a.state || '').replace(/^województwo\s+/i, '').toLowerCase();
      const match = PROVINCES.find(p => p.toLowerCase() === state);
      if (match) setProvince(match);
    } catch {
      /* offline */
    } finally {
      setGeoBusy(false);
    }
  };

  // A draft from a route knows the place and not its address.
  useEffect(() => { if (fromRoute) void autoAddress(); }, []);

  /** The TAC or LAC typed for a technology replaces the ones its cells came with. */
  const changeArea = (tech: RatTech, key: 'tac' | 'lac', set: (value: string) => void, value: string) => {
    set(value.replace(/\D/g, ''));
    setCells(prev => prev.map(c => (c.tech === tech && c[key] !== undefined ? { ...c, [key]: undefined } : c)));
  };

  // Sector & Azimuth helpers
  function azimuthValid(n: number) {
    return Number.isFinite(n) && n >= 0 && n < 360;
  }
  const azimuthNumbers = sectors
    .map(s => s.azimuth.trim())
    .filter(a => a !== '' && azimuthValid(Number(a)))
    .map(Number);

  const applySectorsAndSyncCells = (nextSectors: SectorConfig[]) => {
    setSectors(nextSectors);
    if (ukePermitBands.length > 0) {
      setCells(prev => buildCellsFromSectors(nextSectors, ukePermitBands, prev));
    }
  };

  const addSector = (az = '') => {
    if (sectors.length >= MAX_AZIMUTHS) return;
    const next = [...sectors, { id: newId(), azimuth: az, freqs: [...ukeUniqueFreqs] }];
    applySectorsAndSyncCells(next);
  };

  const removeSector = (idx: number) => {
    const next = sectors.filter((_, j) => j !== idx);
    applySectorsAndSyncCells(next);
  };

  const updateSectorAzimuth = (idx: number, rawVal: string) => {
    const clean = rawVal.replace(/[^\d]/g, '').slice(0, 3);
    const oldAz = sectors[idx]?.azimuth ?? '';
    const next = sectors.map((s, j) => (j === idx ? { ...s, azimuth: clean } : s));
    setSectors(next);
    // Update matching cells' azimuth
    if (oldAz !== clean) {
      setCells(prev =>
        sortCellsByBand(
          prev.map(c => (c.azimuth === oldAz ? { ...c, azimuth: clean } : c))
        )
      );
    }
  };

  const toggleSectorFreq = (idx: number, freq: number) => {
    const next = sectors.map((s, j) => {
      if (j !== idx) return s;
      const has = s.freqs.some(f => sameFreq(f, freq));
      const freqs = has ? s.freqs.filter(f => !sameFreq(f, freq)) : [...s.freqs, freq].sort((a, b) => a - b);
      return { ...s, freqs };
    });
    applySectorsAndSyncCells(next);
  };

  const loadPresetAzimuths = (angles: number[]) => {
    const next: SectorConfig[] = angles.slice(0, MAX_AZIMUTHS).map((az, i) => ({
      id: sectors[i]?.id || newId(),
      azimuth: String(az),
      freqs: sectors[i]?.freqs?.length ? sectors[i].freqs : [...ukeUniqueFreqs],
    }));
    applySectorsAndSyncCells(next);
  };

  const [loadingSi2pemManual, setLoadingSi2pemManual] = useState(false);
  const [sectorNotice, setSectorNotice] = useState<string | null>(null);

  const handleLoadUkeSectors = () => {
    if (!listedTower) {
      setSectorNotice(tf('Najpierw wybierz stację z mapy lub wykazu UKE.'));
      return;
    }
    const angles = ukeAzimuths.length > 0 ? ukeAzimuths : (listedTower.azimuths || []);
    if (!angles.length) {
      setSectorNotice(tf('Dla tej stacji nie ma znanych azymutów (brak w pozwoleniach UKE i w raportach SI2PEM). Wpisz je ręcznie na podstawie obserwacji w terenie.'));
      return;
    }
    const ukeSectors: SectorConfig[] = angles.slice(0, MAX_AZIMUTHS).map((az, i) => ({
      id: sectors[i]?.id || newId(),
      azimuth: String(az),
      freqs: sectors[i]?.freqs?.length ? sectors[i].freqs : [...ukeUniqueFreqs],
    }));
    applySectorsAndSyncCells(ukeSectors);
    setSectorNotice(`${tf('Wczytano')} ${ukeSectors.length} ${tp(ukeSectors.length, ['sektor', 'sektory', 'sektorów'], ['sector', 'sectors'], ['сектор', 'сектори', 'секторів'])} ${ukeAzimuths.length > 0 || listedTower.azimuthsSource === 'uke' ? tf('z pozwoleń UKE') : listedTower.azimuthsSource === 'si2pem' ? tf('z raportu SI2PEM') : tf('z danych stacji')} (${angles.join('°, ')}°).`);
  };

  const handleLoadSi2pemSectors = async () => {
    if (!listedTower) {
      setSectorNotice(tf('Najpierw wybierz stację z mapy lub wykazu UKE, aby pobrać dane SI2PEM.'));
      return;
    }
    setLoadingSi2pemManual(true);
    setSectorNotice('Pobieranie sprawozdania pomiarowego z bazy SI2PEM…');
    try {
      const res = await loadPemReports(listedTower, operator);
      const pdfEntry = res?.reports?.find(r => r.kind === 'pdf');
      if (!pdfEntry) {
        setLoadingSi2pemManual(false);
        setSectorNotice(tf('Brak sprawozdania pomiarowego PDF w rejestrze SI2PEM dla tej stacji.'));
        return;
      }
      const parsed = await loadPemPdf(listedTower, operator, pdfEntry);
      const ants = parsed?.antennas || [];
      setPemAntennas(ants);
      const pemSec = sectorsFromPemAntennas(ants, ukeUniqueFreqs);
      if (pemSec.length > 0) {
        applySectorsAndSyncCells(pemSec);
        setPemStatus('loaded');
        setSectorNotice(`${tf('Wczytano')} ${pemSec.length} ${tp(pemSec.length, ['sektor', 'sektory', 'sektorów'], ['sector', 'sectors'], ['сектор', 'сектори', 'секторів'])} ${tf('z oficjalnego raportu SI2PEM')} (${pemSec.map(s => s.azimuth).join('°, ')}°).`);
      } else {
        setSectorNotice(tf('W sprawozdaniu SI2PEM nie odnaleziono azymutów anten.'));
      }
    } catch (e) {
      setSectorNotice(`${tf('Błąd pobierania SI2PEM')}: ${(e as Error).message}`);
    } finally {
      setLoadingSi2pemManual(false);
    }
  };

  // Photos
  const handlePhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, MAX_PHOTOS - sentPhotos.length - photos.length - photosWaiting);
    e.target.value = '';
    setPhotoErrors([]);
    setPhotosWaiting(n => n + files.length);
    // One at a time: a converted phone photo takes up to 200 MB of memory for a moment.
    for (const file of files) {
      try {
        if (!looksLikePhoto(file)) throw new Error(tr(`„${file.name}” to nie jest zdjęcie.`, `“${file.name}” is not a photo.`, `«${file.name}» — це не фото.`));
        if (file.size > 20 * 1024 * 1024) throw new Error(tr(`Zdjęcie „${file.name}” przekracza 20 MB.`, `The photo “${file.name}” is over 20 MB.`, `Фото «${file.name}» більше за 20 МБ.`));
        const photo = { id: newId(), ...await choosePhoto(file, 320) };
        setPhotos(prev => [...prev, photo].slice(0, MAX_PHOTOS - sentPhotos.length));
      } catch (err) {
        setPhotoErrors(prev => [...prev, (err as Error).message]);
      } finally {
        setPhotosWaiting(n => n - 1);
      }
    }
  };

  // RAT toggle – a technology with cells cannot be switched off
  const toggleTech = (t: RatTech) => {
    if (activeTechs[t] && cells.some(c => c.tech === t)) return;
    setActiveTechs(prev => ({ ...prev, [t]: !prev[t] }));
  };

  const addCell = (t: RatTech) => {
    setCells(prev =>
      sortCellsByBand([
        ...prev,
        { id: newId(), tech: t, band: '', azimuth: '', pci: '', earfcn: '', nodeId: '', cellId: '', mode: t === '5G' ? 'NSA' : undefined, isIot: false, cellType: 'macro', notes: '' },
      ])
    );
    setActiveTechs(prev => ({ ...prev, [t]: true }));
    setTechOpen(prev => ({ ...prev, [t]: true }));
  };

  const duplicateCell = (c: CellInput) =>
    setCells(prev => {
      const idx = prev.findIndex(x => x.id === c.id);
      const copy = { ...c, id: newId(), cellId: '', pci: '' };
      return sortCellsByBand([...prev.slice(0, idx + 1), copy, ...prev.slice(idx + 1)]);
    });

  const removeCell = useCallback((id: string) => setCells(prev => prev.filter(c => c.id !== id)), []);
  const updateCell = useCallback((id: string, patch: Partial<CellInput>) =>
    setCells(prev => prev.map(c => (c.id === id ? { ...c, ...patch } : c))), []);

  const changeBand = useCallback((cell: CellInput, label: string) =>
    setCells(prev => sortCellsByBand(prev.map(c => (c.id === cell.id ? { ...c, band: label } : c)))), []);

  // Validation
  const cellValidation = useMemo(() => {
    const map: Record<string, Record<string, string>> = {};
    for (const c of cells) {
      if (isBlankCell(c)) continue;
      const errors = Object.fromEntries(Object.entries(validateCell(c, operator, country).errors).map(([k, v]) => [k, tmsg(String(v))])) as Record<string, string>;
      if (!String(c.band || '').trim()) errors.band = tf('Pasmo: wybierz pasmo z listy.');
      map[c.id!] = errors;
    }
    return map;
  }, [cells, operator, country, lang]);

  const headerErrors = useMemo(() => {
    const e: Record<string, string> = {};
    const check = (key: string, v: string, max: number, label: string) => {
      if (!v.trim()) return;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > max) e[key] = tr(`${label} musi być liczbą w zakresie 1-${max}.`, `${label} must be a number from 1 to ${max}.`, `${label} має бути числом від 1 до ${max}.`);
    };
    check('tac', lteTac, 65535, 'TAC');
    check('rnc', umtsRnc, 65535, 'RNC');
    check('umtsLac', umtsLac, 65535, 'LAC');
    check('gsmLac', gsmLac, 65535, 'LAC');
    return e;
  }, [lteTac, umtsRnc, umtsLac, gsmLac, lang]);

  const stationErrors = useMemo(() => {
    const e: Record<string, string> = {};
    const a = mapCenter[0];
    const b = mapCenter[1];
    if (!countryAt(a, b)) e.lat = tf('Stacja musi leżeć w Polsce, w Rumunii, na Ukrainie albo w Egipcie.');
    if (!city.trim()) e.city = tf('Podaj miejscowość.');
    if (!stationId.trim()) e.stationId = tf('Podaj identyfikator stacji.');
    if (sectors.some(s => s.azimuth.trim() !== '' && !azimuthValid(Number(s.azimuth)))) e.azimuths = tf('Azymut musi mieścić się w zakresie 0-359°.');
    return e;
  }, [mapCenter, city, stationId, sectors, cells.length, lang]);

  const errorList = useMemo(() => {
    const list: string[] = Object.values(stationErrors).concat(Object.values(headerErrors));
    RAT_ORDER.forEach(t => {
      cells
        .filter(c => c.tech === t)
        .forEach((c, i) => {
          for (const msg of Object.values(cellValidation[c.id!] || {})) list.push(`${RAT_META[t].short} #${i + 1}: ${msg}`);
        });
    });
    return list;
  }, [stationErrors, headerErrors, cells, cellValidation]);
  const totalErrors = errorList.length;

  const changesCount =
    cells.length +
    azimuthNumbers.length +
    sentPhotos.length +
    photos.length +
    [city, address, stationId, stationName, notes, mastDescription].filter(v => v.trim()).length;

  const handleSubmit = async (approve = false) => {
    setSubmitAttempted(true);
    if (totalErrors > 0) {
      setShowErrorList(true);
      return;
    }
    setBusy(true);
    setSubmitError('');
    try {
      // The map rounds its centre to whole pixels: a pin nobody moved keeps the exact place it came with.
      const [pinLat, pinLng] = sourceTower && metres(sourceTower.lat, sourceTower.lng, mapCenter[0], mapCenter[1]) < 1 ? [sourceTower.lat, sourceTower.lng] : mapCenter;
      const station = {
        operator,
        stationId: stationId.trim(),
        name: stationName.trim() || undefined,
        backhaul,
        city: city.trim(),
        address: [city.trim(), address.trim()].filter(Boolean).join(', '),
        province: (country?.code ?? 'PL') === 'PL' ? province : '',
        lat: pinLat,
        lng: pinLng,
        mastType,
        owner,
        mastDescription: mastDescription.trim() || undefined,
        notes: notes.trim() || undefined,
        editorNote: editorNote.trim() || undefined,
        azimuths: azimuthNumbers,
        technologies: RAT_ORDER.filter(t => activeTechs[t]),
        tac: lteTac ? Number(lteTac) : undefined,
        rnc: umtsRnc ? Number(umtsRnc) : undefined,
        photos: [...sentPhotos.map(p => ({ url: p.url })), ...await Promise.all(photos.map(async p => ({ imageBase64: await photoDataUrl(p.file), takenAt: p.takenAt })))],
        cells: sortCellsByBand(cells.filter(c => !isBlankCell(c))).map(c => ({
        tech: c.tech,
        band: c.band,
        azimuth: String(c.azimuth ?? '') !== '' ? Number(c.azimuth) : undefined,
        nodeId: c.tech === 'UMTS' ? (umtsRnc ? Number(umtsRnc) : undefined) : c.nodeId ? Number(c.nodeId) : undefined,
        cellId: c.cellId ? Number(c.cellId) : undefined,
        // Only the band may be known: missing numbers stay missing, never 0.
        pci: String(c.pci ?? '').trim() !== '' ? Number(c.pci) : undefined,
        earfcn: String(c.earfcn ?? '').trim() !== '' ? Number(c.earfcn) : undefined,
        isIot: Boolean(c.isIot),
        cellType: c.cellType || 'macro',
        mode: c.mode,
        tac: c.tac ?? (c.tech === 'LTE' && lteTac ? Number(lteTac) : undefined),
        lac: c.lac ?? (c.tech === 'UMTS' && umtsLac ? Number(umtsLac) : c.tech === 'GSM' && gsmLac ? Number(gsmLac) : undefined),
        rnc: c.rnc,
        bsic: c.bsic,
        bandwidth: c.bandwidth,
        notes: c.notes?.trim() || undefined,
        })),
        sourceTowerId: activeSourceTower?.id || null,
        // Same mast as this BTMap station: the two are shown as one site.
        mastTowerId: mastTower?.source === 'BTMAP' ? mastTower.id : null,
      };
      if (submission) {
        const saved = await post<{ data: { photos?: typeof sentPhotos } }>(`/admin/queue/${encodeURIComponent(submission.id)}`, { data: station });
        // Saved: if the approval fails, trying again must not send the new photos twice.
        setSentPhotos(saved.data.photos || []);
        setPhotos([]);
        if (approve) await post('/admin/moderate', { id: submission.id, action: 'APPROVE' });
      } else {
        await post('/submit', { type: 'NEW_STATION', data: station });
        setIsDone(true);
      }
      onSuccess();
    } catch (e) {
      setSubmitError((e as Error).message || tf('Nie udało się wysłać zgłoszenia.'));
    } finally {
      setBusy(false);
    }
  };

  if (isDone) {
    return (
      <div className="ss-backdrop" role="dialog" aria-modal="true">
        <div className="ss-success">
          <CheckCircle2 size={48} className="ss-success-icon" />
          <h2>{tf('Zgłoszenie zostało wysłane')}</h2>
          <p>
            {isEdit ? tf('Zmiany stacji') : tf('Stacja')} <strong>{stationId}</strong> ({operator}, {city}) {isEdit ? tf('trafiły do kolejki moderacji.') : tf('trafiła do kolejki moderacji.')}
          </p>
          <button type="button" className="ss-btn" onClick={onClose}>
            <Check size={15} /> {tf('Zamknij')}
          </button>
        </div>
      </div>
    );
  }

  const ukeMarker: [number, number] | null = activeSourceTower && !review && !fromRoute ? [activeSourceTower.lat, activeSourceTower.lng] : null;

  // ---------- Cell table rendering ----------
  const renderBandCell = (cell: CellInput, err?: string) => {
    const bands = getAvailableBandsForOperator(operator, cell.tech, country);
    const alloc = cell.band ? findBandAllocation(cell.tech, cell.band, bandPlanFor(operator, country)) : undefined;
    const known = bands.some(b => b.label === cell.band);
    const display = !cell.band ? (
      <span className="ss-placeholder">{tf('Wybierz ...')}</span>
    ) : (
      <span className="ss-band-display">
        <strong>{alloc ? alloc.freqMhz : bandFreq(cell.band) || cell.band}</strong>
        <small>{alloc ? alloc.bandCode : '?'}</small>
      </span>
    );
    return (
      <SelectBox value={cell.band} onChange={v => changeBand(cell, v)} display={display} className="ss-tbl-band" invalid={Boolean(err)}>
        <option value="" disabled>
          {tf('Wybierz pasmo')}
        </option>
        {bands.map(b => (
          <option key={b.label} value={b.label}>
            {b.freqMhz} MHz ({b.bandCode} {b.duplex})
          </option>
        ))}
        {cell.band && !known && <option value={cell.band}>{cell.band} (spoza planu)</option>}
      </SelectBox>
    );
  };

  const renderAzimuthCell = (cell: CellInput) => (
    <SelectBox
      value={String(cell.azimuth ?? '')}
      onChange={v => updateCell(cell.id!, { azimuth: v })}
      display={String(cell.azimuth ?? '') === '' ? '-' : `${cell.azimuth}°`}
      className="ss-tbl-az"
    >
      <option value="">-</option>
      {sectors.map((s, i) =>
        s.azimuth.trim() !== '' ? (
          <option key={`${s.id}-${i}`} value={s.azimuth}>
            S{i + 1} · {s.azimuth}°
          </option>
        ) : null
      )}
    </SelectBox>
  );

  const numInput = (cell: CellInput, key: keyof CellInput, err?: string, width = 'md') => (
    <input
      type="text"
      inputMode="numeric"
      className={`ss-tbl-input w-${width} ${err ? 'is-invalid' : ''}`}
      value={String(cell[key] ?? '')}
      onChange={e => updateCell(cell.id!, { [key]: e.target.value.replace(/[^\d]/g, '') } as Partial<CellInput>)}
    />
  );

  const typeCell = (cell: CellInput) => (
    <SelectBox value={cell.cellType || 'macro'} onChange={v => updateCell(cell.id!, { cellType: v as CellInput['cellType'] })} className="ss-tbl-type">
      {CELL_TYPES.map(t => (
        <option key={t} value={t}>
          {t}
        </option>
      ))}
    </SelectBox>
  );

  const notesCell = (cell: CellInput) => (
    <input
      className="ss-tbl-input ss-tbl-notes"
      value={cell.notes || ''}
      onChange={e => updateCell(cell.id!, { notes: e.target.value })}
      placeholder={tf('Dodatkowy opis komórki...')}
    />
  );

  const actionsCell = (cell: CellInput) => (
    <div className="ss-row-actions">
      <button type="button" title={tf('Duplikuj komórkę')} onClick={() => duplicateCell(cell)}>
        <Copy size={14} />
      </button>
      <button type="button" title={tf('Usuń komórkę')} className="danger" onClick={() => removeCell(cell.id!)}>
        <Trash2 size={14} />
      </button>
    </div>
  );

  const columnsFor = (t: RatTech) => {
    if (t === '5G') return ['Pasmo', 'Azymut', 'Tryb', 'PCI', 'ARFCN', 'Rodzaj', 'Uwagi', ''];
    if (t === 'LTE') return ['Pasmo', 'Azymut', 'eNBID', 'CLID', 'ECI', 'PCI', 'EARFCN', 'IoT', 'Rodzaj', 'Uwagi', ''];
    if (t === 'UMTS') return ['Pasmo', 'Azymut', 'CID', 'LongCID', 'PSC', 'UARFCN', 'Rodzaj', 'Uwagi', ''];
    return ['Pasmo', 'Azymut', 'CID', 'BSIC', 'ARFCN', 'Rodzaj', 'Uwagi', ''];
  };

  const renderRow = (cell: CellInput, t: RatTech) => {
    // A wrong value is shown at once; an empty required field only after a submit attempt.
    const err = Object.fromEntries(
      Object.entries(cellValidation[cell.id!] || {}).filter(
        ([field]) => submitAttempted || String((cell as unknown as Record<string, unknown>)[field] ?? '').trim() !== '',
      ),
    ) as Record<string, string>;
    const cols = columnsFor(t).length;
    const eci = t === 'LTE' ? calculateEci(cell.nodeId ?? '', cell.cellId ?? '', 'LTE') : null;
    const longCid = t === 'UMTS' && umtsRnc && cell.cellId ? Number(umtsRnc) * 65536 + Number(cell.cellId) : null;
    const errEntries = Object.entries(err);
    return (
      <React.Fragment key={cell.id}>
        <tr className={`ss-row ${errEntries.length ? 'has-error' : ''}`}>
          <td data-label={tf('Pasmo')} className="ss-cell-band">{renderBandCell(cell, err.band)}</td>
          <td data-label={tf('Azymut')}>{renderAzimuthCell(cell)}</td>
          {t === '5G' && (
            <>
              <td data-label={tf('Tryb')}>
                <SelectBox value={cell.mode || 'NSA'} onChange={v => updateCell(cell.id!, { mode: v as 'NSA' | 'SA' })} className="ss-tbl-mode">
                  <option value="NSA">NSA</option>
                  <option value="SA">SA</option>
                </SelectBox>
              </td>
              <td data-label="PCI">{numInput(cell, 'pci', err.pci, 'sm')}</td>
              <td data-label="ARFCN">{numInput(cell, 'earfcn', err.earfcn, 'lg')}</td>
            </>
          )}
          {t === 'LTE' && (
            <>
              <td data-label="eNBID">{numInput(cell, 'nodeId', err.nodeId, 'lg')}</td>
              <td data-label="CLID">{numInput(cell, 'cellId', err.cellId, 'sm')}</td>
              <td data-label="ECI" className="ss-computed">{eci ?? '-'}</td>
              <td data-label="PCI">{numInput(cell, 'pci', err.pci, 'sm')}</td>
              <td data-label="EARFCN">{numInput(cell, 'earfcn', err.earfcn, 'md')}</td>
              <td data-label="IoT" className="ss-center">
                <input type="checkbox" className="ss-check" checked={Boolean(cell.isIot)} onChange={e => updateCell(cell.id!, { isIot: e.target.checked })} />
              </td>
            </>
          )}
          {t === 'UMTS' && (
            <>
              <td data-label="CID">{numInput(cell, 'cellId', err.cellId, 'md')}</td>
              <td data-label="LongCID" className="ss-computed">{longCid ?? '-'}</td>
              <td data-label="PSC">{numInput(cell, 'pci', err.pci, 'sm')}</td>
              <td data-label="UARFCN">{numInput(cell, 'earfcn', err.earfcn, 'md')}</td>
            </>
          )}
          {t === 'GSM' && (
            <>
              <td data-label="CID">{numInput(cell, 'cellId', err.cellId, 'md')}</td>
              <td data-label="BSIC">{numInput(cell, 'pci', err.pci, 'sm')}</td>
              <td data-label="ARFCN">{numInput(cell, 'earfcn', err.earfcn, 'md')}</td>
            </>
          )}
          <td data-label={tf('Rodzaj')}>{typeCell(cell)}</td>
          <td data-label={tf('Uwagi')} className="ss-grow ss-cell-notes">{notesCell(cell)}</td>
          <td className="ss-cell-actions">{actionsCell(cell)}</td>
        </tr>
        {errEntries.length > 0 && (
          <tr className="ss-row-errors">
            <td colSpan={cols}>
              {errEntries.map(([field, msg]) => (
                <span key={field}>
                  <AlertCircle size={12} />
                  {msg.startsWith(tf(FIELD_LABELS[field] || '§')) ? msg : `${tf(FIELD_LABELS[field] || field)}: ${msg}`}
                </span>
              ))}
            </td>
          </tr>
        )}
      </React.Fragment>
    );
  };

  const ratMenu = (t: RatTech) => {
    const ratCells = cells.filter(c => c.tech === t);
    const firstNode = ratCells.find(c => String(c.nodeId ?? '').trim())?.nodeId;
    const items: { label: string; action: () => void; disabled?: boolean }[] = [
      {
        label: tf('Sortuj pasma rosnąco (MHz)'),
        action: () => setCells(prev => sortCellsByBand(prev)),
      },
      ...(t === 'LTE'
        ? [
            {
              label: tf('Powiel eNBID z pierwszej komórki'),
              disabled: !firstNode,
              action: () => setCells(prev => prev.map(c => (c.tech === 'LTE' ? { ...c, nodeId: firstNode } : c))),
            },
          ]
        : []),
      {
        label: tf('Przypisz azymuty z sektorów'),
        disabled: azimuthNumbers.length === 0,
        action: () => {
          let i = 0;
          setCells(prev => prev.map(c => (c.tech === t ? { ...c, azimuth: String(azimuthNumbers[i++ % azimuthNumbers.length]) } : c)));
        },
      },
      {
        label: tf('Wyczyść komórki tej technologii'),
        action: () => setCells(prev => prev.filter(c => c.tech !== t)),
        disabled: ratCells.length === 0,
      },
    ];
    return (
      <div className="ss-menu" onClick={e => e.stopPropagation()}>
        {items.map(it => (
          <button
            key={it.label}
            type="button"
            disabled={it.disabled}
            onClick={() => {
              it.action();
              setOpenMenu(null);
            }}
          >
            {it.label}
          </button>
        ))}
      </div>
    );
  };

  const opColor = operatorColor(operator);

  return (
    <div className="ss-backdrop" role="dialog" aria-modal="true" aria-label={tf('Formularz zgłoszenia stacji')}>
      <div className="ss-page">
        {/* Top bar */}
        <header className="ss-topbar">
          <nav className="ss-crumbs" aria-label={tf('Ścieżka')}>
            <span>{tf('Baza BTMap')}</span>
            <ChevronRight size={13} />
            <strong>{review ? `${tr('Poprawianie zgłoszenia', 'Correcting a submission', 'Виправлення заявки')}: ${review.stationId || review.address || ''}` : isEdit ? `${tf('Edycja stacji')}: ${activeSourceTower?.stationId || activeSourceTower?.address || ''}` : activeSourceTower?.stationId ? `${tf('Zgłoszenie stacji')}: ${activeSourceTower.stationId}` : tf('Nowe zgłoszenie stacji')}</strong>
          </nav>
          <div className="ss-topbar-right">
            {totalErrors > 0 && !submitAttempted ? null : totalErrors > 0 ? (
              <button
                type="button"
                className="ss-err-pill"
                onClick={e => {
                  e.stopPropagation();
                  setShowErrorList(v => !v);
                }}
              >
                <AlertCircle size={13} />
                {totalErrors} {plural(totalErrors, tf('do uzupełnienia'), tf('do uzupełnienia'), tf('do uzupełnienia'))}
                <ChevronDown size={13} />
              </button>
            ) : (
              <span className="ss-ok-pill">
                <CheckCircle2 size={13} /> {tf('Dane kompletne')}
              </span>
            )}
            <button type="button" className="ss-icon-btn" onClick={onClose} aria-label={tf('Zamknij')}>
              <X size={18} />
            </button>
            {showErrorList && totalErrors > 0 && (
              <div className="ss-err-list" onClick={e => e.stopPropagation()}>
                {errorList.map((m, i) => (
                  <div key={i}>
                    <AlertCircle size={12} /> {m}
                  </div>
                ))}
              </div>
            )}
          </div>
        </header>

        {submitError && (
          <div className="ss-submit-error">
            <AlertCircle size={15} /> {submitError}
          </div>
        )}

        <div className="ss-mobile-tabs" role="tablist" aria-label={tf('Część formularza')}>
          <button type="button" role="tab" aria-selected={mobileTab === 'station'} className={mobileTab === 'station' ? 'is-active' : ''} onClick={() => setMobileTab('station')}>
            <MapPin size={15} /> {tf('Stacja')}
          </button>
          <button type="button" role="tab" aria-selected={mobileTab === 'cells'} className={mobileTab === 'cells' ? 'is-active' : ''} onClick={() => setMobileTab('cells')}>
            <Signal size={15} /> {tf('Komórki')} <span className="ss-mobile-count">{cells.length}</span>
          </button>
        </div>

        <div className={`ss-body ss-tab-${mobileTab}`}>
          {/* ================= LEFT ================= */}
          <aside className="ss-left">
            <div className="ss-left-scroll">
              {submission && review && (
                <section className="ss-card">
                  <div className="ss-card-head">
                    <span className="ss-card-title">
                      <FilePen size={15} /> {review.sourceTowerId ? tr('Zmiana stacji', 'Change of a station', 'Зміна станції') : tf('Nowa stacja')}
                    </span>
                    <span className="ss-dim">{submission.userNick} · {formatDate(submission.createdAt)}</span>
                  </div>
                  {review.editorNote && <p className="ss-review-note">{review.editorNote}</p>}
                </section>
              )}
              {/* Tryb zgłoszenia */}
              {!review && <section className="ss-card">
                <div className="ss-card-head">
                  <span className="ss-card-title">
                    <RadioTower size={15} /> {tf('Tryb zgłoszenia')}
                  </span>
                  <div className="ss-seg">
                    <button type="button" className={stationMode === 'new' ? 'active' : ''} onClick={() => { setStationMode('new'); if (activeSourceTower?.source === 'BTMAP') setActiveSourceTower(null); }}>
                      <Plus size={13} /> {tf('Nowa stacja')}
                    </button>
                    <button type="button" className={stationMode === 'existing' ? 'active' : ''} onClick={() => setStationMode('existing')}>
                      <FilePen size={13} /> {tf('Aktualizacja')}
                    </button>
                  </div>
                </div>
              </section>}

              {/* Wybór operatora sieci */}
              <section className="ss-card ss-card-operator" style={{ '--current-op-color': opColor } as React.CSSProperties}>
                <div className="ss-card-head">
                  <span className="ss-card-title">
                    <Signal size={15} /> {tf('Operator')}
                  </span>
                  <span className="ss-country-badge" title={tf('Kraj wynika z położenia stacji na mapie')}>
                    <CountryFlag code={country?.code ?? 'PL'} size={16} />
                    {tf((country ?? COUNTRIES.PL).name.pl)}
                  </span>
                </div>
                <div className="ss-card-body">
                  <div className="ss-operator-selector" role="radiogroup" aria-label={tf('Wybierz operatora sieci')}>
                    {countryOperators.map(o => {
                      const isSelected = operator === o.name;
                      return (
                        <button
                          key={o.name}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          className={`ss-operator-btn ${isSelected ? 'is-selected' : ''}`}
                          style={{ '--op-accent': o.color } as React.CSSProperties}
                          onClick={() => setOperator(o.name)}
                        >
                          <i className="ss-op-indicator" style={{ background: o.color }} />
                          <span className="ss-op-name">{o.name}</span>
                          {isSelected && (
                            <span className="ss-op-check" aria-hidden="true">
                              <Check size={12} strokeWidth={3} />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* Lokalizacja */}
              <section className="ss-card">
                <div className="ss-card-head">
                  <span className="ss-card-title">
                    <MapPin size={15} /> {tf('Położenie i obiekt')}
                  </span>
                  <div className="ss-map-layers">
                    <label className="ss-check-label">
                      <input type="checkbox" className="ss-check" checked={showUkeLocations} onChange={e => setShowUkeLocations(e.target.checked)} />
                      {tf('Punkty z wykazu UKE')} {loadingUke ? tf('(szukam…)') : ukeTowers.length > 0 ? `(${ukeTowers.length})` : ''}
                    </label>
                    <label className="ss-check-label" title={tf('Stacje innych operatorów już dodane do bazy BTMap: kliknij jedną, aby postawić nową stację na tej samej wieży')}>
                      <input type="checkbox" className="ss-check" checked={showDbStations} onChange={e => setShowDbStations(e.target.checked)} />
                      {tf('Stacje w bazie')} {dbTowers.length > 0 ? `(${dbTowers.length})` : ''}
                    </label>
                  </div>
                </div>
                <SubmissionMiniMap
                  center={mapCenter}
                  showUkeLocations={showUkeLocations}
                  ukeTowers={ukeTowers}
                  activeTowerId={review ? null : activeSourceTower?.id || null}
                  ukeMarker={ukeMarker}
                  onSelectUkeTower={review ? handleSnapToUkeTower : handleSelectUkeTower}
                  dbTowers={dbTowers}
                  mastTowerId={mastTower?.id || null}
                  onSelectMast={handleSelectMast}
                  onPickLocation={pickLocation}
                  onBoundsChange={setMapBounds}
                  onCenter={followCenter}
                />

                {mastTower && (
                  <div className="ss-uke-selected-banner ss-mast-banner">
                    <div className="ss-uke-selected-info">
                      <RadioTower size={16} className="ss-uke-selected-icon" />
                      <div>
                        <strong>{tf('Na wieży stacji')}: {mastTower.operators?.map(o => o.name).join(' / ')} {mastTower.stationId || ''}</strong>
                        <span>{tf('Położenie, adres i konstrukcja przejęte z tej stacji')}</span>
                      </div>
                    </div>
                    <button type="button" className="ss-btn-subtle" onClick={() => setMastTower(null)} title={tf('Odłącz tę wieżę (dane zostają)')}>
                      {tf('Odłącz')}
                    </button>
                  </div>
                )}
                {fromRoute && (
                  <div className="ss-uke-selected-banner">
                    <div className="ss-uke-selected-info">
                      <CheckCircle2 size={16} className="ss-uke-selected-icon" />
                      <div>
                        <strong>{tr('Wypełnione z twojej trasy', 'Filled in from your route', 'Заповнено з вашого маршруту')}</strong>
                        <span>{draftHint}</span>
                      </div>
                    </div>
                  </div>
                )}
                {activeSourceTower && !review && !fromRoute && (
                  <div className="ss-uke-selected-banner">
                    <div className="ss-uke-selected-info">
                      <CheckCircle2 size={16} className="ss-uke-selected-icon" />
                      <div>
                        <strong>{activeSourceTower.source === 'BTMAP' ? tf('Edytujesz stację BTMap') : tf('Wybrano stację UKE')}: {activeSourceTower.operators?.map(o => o.name).join(' / ')} {activeSourceTower.stationId || ''}</strong>
                        <span>{activeSourceTower.address || activeSourceTower.province} · {activeSourceTower.source === 'BTMAP' ? tf('Wczytano obecne pasma i komórki') : tf('Załadowano pasma i parametry UKE')}</span>
                      </div>
                    </div>
                    <button type="button" className="ss-btn-subtle" onClick={handleClearUkeTower} title={tf('Odłącz to pozwolenie')}>
                      {tf('Odłącz')}
                    </button>
                  </div>
                )}
                <div className="ss-card-body">
                  <button type="button" className="ss-btn ss-btn-sm" onClick={autoAddress} disabled={geoBusy}>
                    <MapPin size={13} /> {geoBusy ? tf('Pobieranie danych adresowych…') : tf('Pobierz adres ze współrzędnych')}
                  </button>

                  <div className="ss-grid-2">
                    <label className="ss-field">
                      <span>{tf('Szerokość geogr. (N)')}</span>
                      <input
                        type="number"
                        step="0.000001"
                        className={`ss-input ss-mono ${stationErrors.lat ? 'is-invalid' : ''}`}
                        value={lat}
                        onChange={e => setLat(e.target.value)}
                      />
                    </label>
                    <label className="ss-field">
                      <span>{tf('Długość geogr. (E)')}</span>
                      <input
                        type="number"
                        step="0.000001"
                        className={`ss-input ss-mono ${stationErrors.lng ? 'is-invalid' : ''}`}
                        value={lng}
                        onChange={e => setLng(e.target.value)}
                      />
                    </label>
                  </div>

                  {(country?.code ?? 'PL') === 'PL' && <div className="ss-field">
                    <span>{tf('Województwo')}</span>
                    <div className="ss-inline">
                      <SelectBox value={province} onChange={setProvince} className="ss-fit">
                        {PROVINCES.map(p => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </SelectBox>
                      <span className="ss-hint-inline">
                        <Compass size={12} /> {tf('wykryto z GPS')}
                      </span>
                    </div>
                  </div>}

                  <div className="ss-grid-2">
                    <label className="ss-field">
                      <span>{tf('Miejscowość')}</span>
                      <input
                        className={`ss-input ${submitAttempted && stationErrors.city ? 'is-invalid' : ''}`}
                        value={city}
                        onChange={e => setCity(e.target.value)}
                        placeholder={tf('np. Poznań')}
                      />
                    </label>
                    <label className="ss-field">
                      <span>{tf('Ulica / lokalizacja')}</span>
                      <input
                        className="ss-input"
                        value={address}
                        onChange={e => setAddress(e.target.value)}
                        placeholder={tf('np. ul. Kolejowa 12')}
                      />
                    </label>
                  </div>

                  <hr className="ss-divider" />

                  <div className="ss-grid-2">
                    <div className="ss-field">
                      <span>{tf('Konstrukcja')}</span>
                      <OwnerSelect value={mastType} options={MAST_TYPES} onChange={setMastType} groups={[{ label: '', options: MAST_TYPES }]} mark={v => <MastMark type={v} />} label="Konstrukcja" />
                    </div>
                    <div className="ss-field">
                      <span>{tf('Właściciel konstrukcji')}</span>
                      <OwnerSelect key={country?.code ?? 'PL'} value={owner} options={countryOwners} groups={ownerGroups} onChange={setOwner} />
                    </div>
                  </div>

                  <label className="ss-field">
                    <span className="ss-field-row">
                      {tf('Dodatkowy opis konstrukcji')} <em>{mastDescription.length} / 150</em>
                    </span>
                    <input
                      className="ss-input"
                      maxLength={150}
                      value={mastDescription}
                      onChange={e => setMastDescription(e.target.value)}
                      placeholder={tf('np. wieża rurowa / konstrukcja na dachu')}
                    />
                  </label>
                </div>
              </section>

              {/* Dane operatora i stacji */}
              <section className="ss-card">
                <div className="ss-card-head">
                  <span className="ss-card-title">
                    <Building2 size={15} /> {tf('Dane stacji bazowej')}
                  </span>
                </div>
                <div className="ss-card-body">
                  <div className="ss-inline ss-gap-12">
                    <div className="ss-field">
                      <span>{tf('Łącze dosyłowe')}</span>
                      <SelectBox value={backhaul} onChange={setBackhaul} className="ss-w-140">
                        {BACKHAUL_OPTIONS.map(b => (
                          <option key={b} value={b}>
                            {tf(b)}
                          </option>
                        ))}
                      </SelectBox>
                    </div>
                  </div>

                  <div className="ss-grid-id">
                    <label className="ss-field">
                      <span>{tf('ID stacji')}</span>
                      <input
                        className={`ss-input ss-mono ${submitAttempted && stationErrors.stationId ? 'is-invalid' : ''}`}
                        value={stationId}
                        onChange={e => setStationId(e.target.value.toUpperCase())}
                        placeholder={tf('np. WAWA001')}
                      />
                      {isAutoId && (
                        <small className="ss-field-hint">
                          {country?.code === 'PL'
                            ? tf('Nadane automatycznie: stacja nie ma pozwolenia UKE. Możesz je zmienić.')
                            : tf('Nadane automatycznie: w tym kraju nie ma rejestru stacji. Możesz je zmienić.')}
                        </small>
                      )}
                    </label>
                    <label className="ss-field">
                      <span>{tf('Nazwa własna')} ({operator})</span>
                      <input
                        className="ss-input"
                        value={stationName}
                        onChange={e => setStationName(e.target.value)}
                        placeholder={tf('Opcjonalna nazwa obiektu')}
                      />
                    </label>
                  </div>

                  <label className="ss-field">
                    <span>{tf('Informacje ogólne o stacji')}</span>
                    <textarea
                      className="ss-input ss-textarea"
                      rows={3}
                      value={notes}
                      onChange={e => setNotes(e.target.value)}
                      placeholder={tf('Uwagi dotyczące współdzielenia anten, modernizacji itp...')}
                    />
                  </label>
                </div>
              </section>

              {/* Sektory, azymuty i pasma na sektorach */}
              <section className="ss-card">
                <div className="ss-card-head ss-clickable" onClick={() => setAzimuthsOpen(v => !v)}>
                  <span className="ss-card-title">
                    <ChevronDown size={14} className={`ss-chev ${azimuthsOpen ? '' : 'closed'}`} /> {tf('Sektory i azymuty')}
                  </span>
                  <div className="ss-head-right" onClick={e => e.stopPropagation()}>
                    <div className="ss-menu-wrap">
                      <button
                        type="button"
                        className="ss-btn ss-btn-sm"
                        onClick={e => {
                          e.stopPropagation();
                          setOpenMenu(openMenu === 'az' ? null : 'az');
                        }}
                      >
                        {tf('Układ sektorów')} <ChevronDown size={13} />
                      </button>
                      {openMenu === 'az' && (
                        <div className="ss-menu" onClick={e => e.stopPropagation()}>
                          <button
                            type="button"
                            disabled={!listedTower || Boolean(review)}
                            onClick={() => {
                              handleLoadUkeSectors();
                              setOpenMenu(null);
                            }}
                          >
                            Pobierz azymuty z wykazu UKE {ukeAzimuths.length > 0 ? `(${ukeAzimuths.length})` : ''}
                          </button>
                          <button
                            type="button"
                            disabled={!listedTower || Boolean(review) || loadingSi2pemManual}
                            onClick={() => {
                              void handleLoadSi2pemSectors();
                              setOpenMenu(null);
                            }}
                          >
                            {tf('Pobierz azymuty z raportu SI2PEM')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              loadPresetAzimuths([0, 120, 240]);
                              setOpenMenu(null);
                            }}
                          >
                            {tf('3 sektory (0°, 120°, 240°)')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              loadPresetAzimuths([0, 90, 180, 270]);
                              setOpenMenu(null);
                            }}
                          >
                            {tf('4 sektory (0°, 90°, 180°, 270°)')}
                          </button>
                          <button
                            type="button"
                            disabled={!sectors.length}
                            onClick={() => {
                              setSectors([]);
                              setOpenMenu(null);
                            }}
                          >
                            {tf('Wyczyść sektory')}
                          </button>
                        </div>
                      )}
                    </div>
                    <span className="ss-counter">
                      {sectors.length}/{MAX_AZIMUTHS}
                    </span>
                  </div>
                </div>
                {azimuthsOpen && (
                  <div className="ss-card-body">
                    {!review && <div className="ss-sector-import-bar">
                      <button
                        type="button"
                        className="ss-btn-import ss-btn-import-uke"
                        onClick={handleLoadUkeSectors}
                        disabled={!listedTower}
                        title={tf('Wczytaj azymuty i sektory z pozwolenia radiowego UKE')}
                      >
                        <RadioTower size={14} />
                        <span>{tf('Pobierz z UKE')}</span>
                        {ukeAzimuths.length > 0 && <small>({ukeAzimuths.length})</small>}
                      </button>

                      <button
                        type="button"
                        className="ss-btn-import ss-btn-import-si2pem"
                        onClick={handleLoadSi2pemSectors}
                        disabled={!listedTower || loadingSi2pemManual}
                        title={tf('Pobierz oficjalny raport pomiarowy SI2PEM i odczytaj azymuty anten')}
                      >
                        {loadingSi2pemManual ? <RefreshCw size={14} className="ss-spin" /> : <FilePen size={14} />}
                        <span>{loadingSi2pemManual ? tf('Pobieranie SI2PEM…') : tf('Pobierz z SI2PEM')}</span>
                        {pemAntennas.length > 0 && <small>({pemAntennas.length} anten)</small>}
                      </button>
                    </div>}

                    {sectorNotice && (
                      <div className="ss-sector-notice" role="status">
                        <Info size={14} className="ss-sector-notice-icon" />
                        <span>{sectorNotice}</span>
                        <button type="button" onClick={() => setSectorNotice(null)} aria-label={tf('Zamknij powiadomienie')}>
                          <X size={13} />
                        </button>
                      </div>
                    )}

                    <div className="ss-note-box">
                      {pemStatus === 'loading' ? (
                        <span className="ss-inline">
                          <RefreshCw size={12} className="ss-spin" /> {tf('Sprawdzanie układu sektorów i pasm w raporcie SI2PEM…')}
                        </span>
                      ) : pemStatus === 'loaded' ? (
                        <span>
                          {tf('Wczytano z raportu SI2PEM')}: <strong>{sectors.length}</strong> {tp(sectors.length, ['sektor', 'sektory', 'sektorów'], ['sector', 'sectors'], ['сектор', 'сектори', 'секторів'])} {tf('wraz z przypisanymi pasmami.')}
                        </span>
                      ) : (
                        <span>
                          {tf('Kliknij pasma przy danym sektorze, aby określić, które częstotliwości działają na tym kierunku (np. LTE 1800 tylko na 3 z 4 sektorów).')}
                        </span>
                      )}
                    </div>

                    {sectors.length === 0 ? (
                      <div className="ss-empty-dashed">{tf('Brak zdefiniowanych sektorów')}</div>
                    ) : (
                      <div className="ss-az-list">
                        {sectors.map((sec, i) => {
                          const bad = sec.azimuth.trim() !== '' && !azimuthValid(Number(sec.azimuth));
                          return (
                            <div key={sec.id} className="ss-sector-box">
                              <div className="ss-az-row">
                                <span className="ss-az-tag">S{i + 1}</span>
                                <div className={`ss-az-input ${bad ? 'is-invalid' : ''}`}>
                                  <input
                                    inputMode="numeric"
                                    value={sec.azimuth}
                                    onChange={e => updateSectorAzimuth(i, e.target.value)}
                                    placeholder={tf('Azymut 0-359')}
                                  />
                                  <span>°</span>
                                </div>
                                <button
                                  type="button"
                                  className="ss-icon-btn danger"
                                  title={tf('Usuń sektor')}
                                  onClick={() => removeSector(i)}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                              {ukeUniqueFreqs.length > 0 && (
                                <div className="ss-sector-bands" title={tf('Pasma aktywne na tym sektorze')}>
                                  {ukeUniqueFreqs.map(freq => {
                                    const isOn = sec.freqs.some(f => sameFreq(f, freq));
                                    return (
                                      <button
                                        key={freq}
                                        type="button"
                                        className={`ss-freq-chip ${isOn ? 'on' : ''}`}
                                        onClick={() => toggleSectorFreq(i, freq)}
                                      >
                                        {freq}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                        {stationErrors.azimuths && (
                          <p className="ss-field-error">
                            <AlertCircle size={12} /> {stationErrors.azimuths}
                          </p>
                        )}
                      </div>
                    )}
                    <button
                      type="button"
                      className="ss-btn ss-btn-add"
                      disabled={sectors.length >= MAX_AZIMUTHS}
                      onClick={() => addSector()}
                    >
                      <Plus size={15} /> {tf('Dodaj sektor')} <span className="ss-dim">{sectors.length}/{MAX_AZIMUTHS}</span>
                    </button>
                  </div>
                )}
              </section>

              {/* Zdjęcia */}
              <section className="ss-card">
                <div className="ss-card-head ss-clickable" onClick={() => setPhotosOpen(v => !v)}>
                  <span className="ss-card-title">
                    <ChevronDown size={14} className={`ss-chev ${photosOpen ? '' : 'closed'}`} /> <ImageIcon size={15} /> {tf('Dokumentacja zdjęciowa')}
                  </span>
                </div>
                {photosOpen && (
                  <div className="ss-card-body">
                    <input ref={fileInputRef} type="file" accept={PHOTO_ACCEPT} multiple hidden onChange={handlePhotos} />
                    <div className="ss-photos">
                      {stationPhotos.length > 0 && (
                        <>
                          <div className="ss-photos-head">
                            {tf('Zdjęcia stacji')} <span className="ss-dim">{stationPhotos.length} · {tf('zostają bez zmian')}</span>
                          </div>
                          <div className="ss-photos-grid ss-photos-existing">
                            {stationPhotos.map(p => (
                              <figure key={p.id} title={p.caption || undefined}>
                                <img src={p.url} alt={p.caption || tf('Zdjęcie stacji')} />
                                {p.isMain && <span className="ss-photo-main">{tf('Główne')}</span>}
                              </figure>
                            ))}
                          </div>
                        </>
                      )}
                      <div className="ss-photos-head">
                        {stationPhotos.length ? tf('Nowe zdjęcia') : tf('Załączniki')} <span className="ss-dim">{sentPhotos.length + photos.length}/{MAX_PHOTOS}</span>
                      </div>
                      {sentPhotos.length + photos.length + photosWaiting === 0 ? (
                        <div className="ss-photos-empty">
                          <ImageIcon size={26} />
                          <p>{tf('Brak załączonych zdjęć wieży lub anten')}</p>
                          <button type="button" className="ss-btn ss-btn-sm" onClick={() => fileInputRef.current?.click()}>
                            <Upload size={13} /> {tf('Wybierz plik z dysku')}
                          </button>
                        </div>
                      ) : (
                        <div className="ss-photos-grid">
                          {sentPhotos.map(p => (
                            <figure key={p.url}>
                              <a href={p.url} target="_blank" rel="noreferrer" title={tr('Otwórz w pełnym rozmiarze', 'Open full size', 'Відкрити в повному розмірі')}><img src={p.url} alt={p.caption || tf('Zdjęcie stacji')} /></a>
                              {p.takenAt && <figcaption>{monthLabel(p.takenAt)}</figcaption>}
                              <button type="button" title={tf('Usuń zdjęcie')} onClick={() => setSentPhotos(prev => prev.filter(other => other !== p))}>
                                <X size={12} />
                              </button>
                            </figure>
                          ))}
                          {photos.map((p, i) => (
                            <figure key={p.id}>
                              <img src={p.preview} alt={p.file.name} />
                              {p.takenAt && <figcaption title={tr('Data zrobienia odczytana ze zdjęcia', 'When it was taken, read from the photo', 'Дату зйомки зчитано з фото')}>{monthLabel(p.takenAt)}</figcaption>}
                              <button type="button" title={tf('Usuń zdjęcie')} onClick={() => setPhotos(prev => prev.filter((_, j) => j !== i))}>
                                <X size={12} />
                              </button>
                            </figure>
                          ))}
                          {Array.from({ length: photosWaiting }, (_, i) => (
                            <figure key={`waiting-${i}`} className="ss-photo-waiting" role="status" aria-label={tr('Przygotowuję zdjęcie', 'Preparing the photo', 'Готую фото')}>
                              <Loader2 size={18} className="spin" />
                            </figure>
                          ))}
                          {sentPhotos.length + photos.length + photosWaiting < MAX_PHOTOS && (
                            <button type="button" className="ss-photo-add" onClick={() => fileInputRef.current?.click()}>
                              <Plus size={16} /> {tf('Dodaj')}
                            </button>
                          )}
                        </div>
                      )}
                      {photoErrors.map((message, i) => (
                        <p key={i} className="ss-field-error" role="alert">
                          <AlertCircle size={12} /> {message}
                        </p>
                      ))}
                      <div className="ss-photos-foot">{tr(`Do ${MAX_PHOTOS} zdjęć.`, `Up to ${MAX_PHOTOS} photos.`, `До ${MAX_PHOTOS} фото.`)} {tf('Trafią na stację razem ze zgłoszeniem, po akceptacji administratora.')}</div>
                    </div>
                  </div>
                )}
              </section>

              {/* Technologie radiowe */}
              <section className="ss-plain">
                <h3 className="ss-plain-title">
                  <Signal size={15} /> {tf('Aktywne systemy radiowe')}
                </h3>
                <p className="ss-muted">
                  {tf('Włącz standardy obecne na stacji. Aby wyłączyć system posiadający wpisane komórki, najpierw wyczyść jego tabelę po prawej stronie.')}
                </p>
                <div className="ss-rat-pills">
                  {RAT_ORDER.map(t => {
                    const locked = activeTechs[t] && cells.some(c => c.tech === t);
                    return (
                      <button
                        key={t}
                        type="button"
                        className={`ss-rat-pill ${activeTechs[t] ? 'on' : ''} ${locked ? 'locked' : ''}`}
                        onClick={() => toggleTech(t)}
                        title={locked ? tf('Usuń komórki tej technologii w tabeli, aby ją wyłączyć') : undefined}
                      >
                        <span className="ss-gen">{RAT_META[t].gen}</span>
                        {RAT_META[t].short}
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Sticky footer */}
            <footer className="ss-left-foot">
              <div className="ss-field-row ss-foot-row">
                <strong>{review ? tr('Zgłoszenie', 'Submission', 'Заявка') : tf('Komentarz do zgłoszenia')}</strong>
                <em>
                  {cells.length} {tp(cells.length, ['komórka', 'komórki', 'komórek'], ['cell', 'cells'], ['сота', 'соти', 'сот'])} · {changesCount} {tp(changesCount, ['wpis', 'wpisy', 'wpisów'], ['entry', 'entries'], ['запис', 'записи', 'записів'])}
                </em>
              </div>
              {!review && <textarea
                className="ss-input ss-textarea"
                rows={2}
                value={editorNote}
                onChange={e => setEditorNote(e.target.value)}
                placeholder={tf('Źródło danych (np. odczyt z NetMonster, obserwacja w terenie)...')}
              />}
              {review ? (
                <div className="ss-review-actions">
                  <button type="button" className="ss-btn" onClick={() => void handleSubmit()} disabled={busy || photosWaiting > 0}>
                    {tr('Zapisz poprawki', 'Save corrections', 'Зберегти виправлення')}
                  </button>
                  <button type="button" className="ss-submit" onClick={() => void handleSubmit(true)} disabled={busy || photosWaiting > 0}>
                    {busy ? tr('Zapisuję…', 'Saving…', 'Зберігаю…') : tr('Zapisz i zatwierdź', 'Save and approve', 'Зберегти й затвердити')} <Check size={14} />
                  </button>
                </div>
              ) : (
                <button type="button" className="ss-submit" onClick={() => void handleSubmit()} disabled={busy || photosWaiting > 0}>
                  {busy ? tf('Przesyłanie zgłoszenia…') : tf('Prześlij do moderacji')} <Send size={14} />
                </button>
              )}
            </footer>
          </aside>

          {/* ================= RIGHT: KOMÓRKI ================= */}
          <main className="ss-right">
            <div className="ss-right-head">
              <span className="ss-section-label">{tf('KONFIGURACJA KOMÓREK (OD NAJNIŻSZEGO PASMA)')}</span>
              <span className="ss-rule" />
              <div className="ss-menu-wrap">
                <button
                  type="button"
                  className="ss-link-btn"
                  onClick={e => {
                    e.stopPropagation();
                    setShowShortcuts(v => !v);
                  }}
                >
                  <Keyboard size={13} /> {tf('Klawisze')}
                </button>
                {showShortcuts && (
                  <div className="ss-menu ss-shortcuts" onClick={e => e.stopPropagation()}>
                    <div>
                      <kbd>Tab</kbd> {tf('przejście do kolejnej kolumny')}
                    </div>
                    <div>
                      <kbd>Shift</kbd>+<kbd>Tab</kbd> {tf('poprzednia kolumna')}
                    </div>
                    <div>
                      <kbd>↑</kbd>
                      <kbd>↓</kbd> {tf('wybór pasma z listy')}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="ss-right-scroll">
              {RAT_ORDER.filter(t => activeTechs[t]).length === 0 && (
                <div className="ss-empty-dashed ss-empty-big">{tf('Aktywuj system radiowy w panelu po lewej stronie, aby skonfigurować komórki.')}</div>
              )}
              {RAT_ORDER.filter(t => activeTechs[t]).map(t => {
                const ratCells = sortCellsByBand(cells.filter(c => c.tech === t));
                const open = techOpen[t];
                const cols = columnsFor(t);
                return (
                  <section key={t} className="ss-rat">
                    <div className="ss-rat-head" onClick={() => setTechOpen(prev => ({ ...prev, [t]: !prev[t] }))}>
                      <div className="ss-rat-title">
                        <ChevronDown size={14} className={`ss-chev ${open ? '' : 'closed'}`} />
                        <span className="ss-gen-badge">{RAT_META[t].gen}</span>
                        <strong>{RAT_META[t].short}</strong>
                        <span className="ss-dim">
                          ({ratCells.length} {tp(ratCells.length, ['komórka', 'komórki', 'komórek'], ['cell', 'cells'], ['сота', 'соти', 'сот'])})
                        </span>
                        {ratCells.length > 0 && (
                          <span className="ss-new">
                            <i /> {ratCells.length} {tf('w zestawieniu')}
                          </span>
                        )}
                      </div>
                      <div className="ss-rat-actions" onClick={e => e.stopPropagation()}>
                        {t === 'LTE' && (
                          <label className="ss-hdr-field">
                            TAC{' '}
                            <input
                              className={headerErrors.tac ? 'is-invalid' : ''}
                              inputMode="numeric"
                              value={lteTac}
                              onChange={e => changeArea('LTE', 'tac', setLteTac, e.target.value)}
                            />
                          </label>
                        )}
                        {t === 'UMTS' && (
                          <>
                            <label className="ss-hdr-field">
                              RNC{' '}
                              <input
                                className={headerErrors.rnc ? 'is-invalid' : ''}
                                inputMode="numeric"
                                value={umtsRnc}
                                onChange={e => setUmtsRnc(e.target.value.replace(/\D/g, ''))}
                              />
                            </label>
                            <label className="ss-hdr-field">
                              LAC{' '}
                              <input
                                className={headerErrors.umtsLac ? 'is-invalid' : ''}
                                inputMode="numeric"
                                value={umtsLac}
                                onChange={e => changeArea('UMTS', 'lac', setUmtsLac, e.target.value)}
                              />
                            </label>
                          </>
                        )}
                        {t === 'GSM' && (
                          <label className="ss-hdr-field">
                            LAC{' '}
                            <input
                              className={headerErrors.gsmLac ? 'is-invalid' : ''}
                              inputMode="numeric"
                              value={gsmLac}
                              onChange={e => changeArea('GSM', 'lac', setGsmLac, e.target.value)}
                            />
                          </label>
                        )}
                        <div className="ss-menu-wrap">
                          <button
                            type="button"
                            className="ss-link-btn"
                            onClick={e => {
                              e.stopPropagation();
                              setOpenMenu(openMenu === t ? null : t);
                            }}
                          >
                            <Wand2 size={13} /> {tf('Operacje')} <ChevronDown size={12} />
                          </button>
                          {openMenu === t && ratMenu(t)}
                        </div>
                        <button type="button" className="ss-link-btn ss-strong" onClick={() => addCell(t)}>
                          <Plus size={14} /> {tf('Dodaj komórkę')}
                        </button>
                      </div>
                    </div>
                    {open && (
                      <div className="ss-table-wrap">
                        <table className="ss-table">
                          <thead>
                            <tr>
                              {cols.map((c, i) => (
                                <th key={i} className={c === 'Uwagi' ? 'ss-grow' : ''}>
                                  {c === 'ECI' ? (
                                    <>
                                      ECI <i className="ss-fn">ƒ</i>
                                    </>
                                  ) : c === 'LongCID' ? (
                                    <>
                                      LongCID <i className="ss-fn">ƒ</i>
                                    </>
                                  ) : (
                                    tf(c)
                                  )}
                                  {c === 'Rodzaj' && (
                                    <span
                                      className="ss-info"
                                      title={tf('macro – stacja makro, micro – mała komórka zewnętrzna, indoor – instalacja wewnętrzna')}
                                    >
                                      <Info size={12} />
                                    </span>
                                  )}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {ratCells.length === 0 ? (
                              <tr>
                                <td colSpan={cols.length} className="ss-table-empty">
                                  {tf('Brak komórek – kliknij „Dodaj komórkę” lub zaznacz pasmo na sektorze.')}
                                </td>
                              </tr>
                            ) : (
                              ratCells.map(c => renderRow(c, t))
                            )}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}

function MapButtons({ center, onCenter }: { center: [number, number] | null; onCenter: MiniMapProps['onCenter'] }) {
  const map = useMap();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) {
      L.DomEvent.disableClickPropagation(ref.current);
      L.DomEvent.disableScrollPropagation(ref.current);
    }
  }, []);
  return (
    <div className="ss-map-btns" ref={ref}>
      <button type="button" aria-label={tf('Przybliż')} onClick={() => map.zoomIn()}>
        <Plus size={15} />
      </button>
      <button type="button" aria-label={tf('Oddal')} onClick={() => map.zoomOut()}>
        <span className="ss-minus" />
      </button>
      <button
        type="button"
        aria-label={tf('Wyśrodkuj na lokalizacji UKE')}
        className="ss-map-locate"
        disabled={!center}
        onClick={() => {
          if (!center) return;
          map.setZoom(17, { animate: false });
          onCenter(center[0], center[1]);
        }}
      >
        <Locate size={15} />
      </button>
    </div>
  );
}
