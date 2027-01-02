import L from 'leaflet';
import type { Tower } from '../types';
import { operatorColor } from '../lib/constants';
import type { AppSettings } from '../lib/settings';
import { say } from '../lib/i18n';
import { bandCode } from '../../shared/radioBands';
import { operatorInitial, operatorLogo } from './StationSheetParts';
import { escapeHtml } from './pinIcons';

/** What is known about the station: checked, from the registry, waiting for approval, or only heard on the user's own routes or on those of others. */
export type SignState = 'ok' | 'uke' | 'wait' | 'log' | 'users';
/** One network on a mast, as its row on the plate. */
export interface Carrier { name: string; number: string; bands: string[] }

const ICONS = {
  ok: '<path d="M20 6 9 17l-5-5"/>',
  uke: '<path d="M4 20h16M6 20V10M12 20V10M18 20V10M3 10l9-6 9 6z"/>',
  wait: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  log: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  mast: '<path d="M4.9 16.1C1 12.2 1 5.8 4.9 1.9M7.8 4.7a6.14 6.14 0 0 0-.8 7.5M16.2 4.8c2 2 2.26 5.11.8 7.47M19.1 1.9a9.96 9.96 0 0 1 0 14.1M9.5 18h5M8 22l4-11 4 11"/><circle cx="12" cy="9" r="2"/>',
};
const icon = (name: keyof typeof ICONS) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

export const stateName = (state: SignState) => ({
  ok: say('Potwierdzona', 'Confirmed', 'Підтверджена'),
  uke: say('Z rejestru UKE', 'From the UKE registry', 'З реєстру UKE'),
  wait: say('Czeka na akceptację', 'Waiting for approval', 'Очікує на схвалення'),
  log: say('Z twojej trasy', 'From your route', 'З вашого маршруту'),
  users: say('Z trasy użytkownika', 'From a user’s route', 'З маршруту користувача'),
})[state];

const order = (code: string) => (code[0] === 'n' ? 1000 : 0) + Number(code.slice(1));

/** The networks of a station with the number their cells carry (eNB, gNB), or the station's own code when nobody has given one. */
export function carriersOf(tower: Tower): Carrier[] {
  return tower.operators.map(op => {
    const nodes = new Map<number, number>(), bands = new Set<string>();
    for (const b of op.bands ?? []) {
      const code = bandCode(b.tech, b.band, b.earfcn);
      if (code) bands.add(code);
      // 4G numbers first: they name the mast, while 5G may have its own.
      if (b.nodeId && (b.tech === 'LTE' || b.tech === '5G')) nodes.set(b.nodeId, (nodes.get(b.nodeId) ?? 0) + (b.tech === 'LTE' ? 1000 : 1));
    }
    const node = [...nodes].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { name: op.name, number: String(node ?? op.stationIds?.[0] ?? tower.stationId ?? ''), bands: [...bands].sort((a, b) => order(a) - order(b)) };
  });
}

const cache = new Map<string, L.DivIcon>();
const SIZES = { compact: 22, normal: 28, large: 34 };

/**
 * A sign: the network's logo on a pointed tile whose tip is the mast, and below it a plate with the
 * station's number and bands. Several networks on one mast share the sign, each with its own row.
 */
export function getSignIcon(carriers: Carrier[], state: SignState, settings: AppSettings, { selected, row = -1, plate, small, aside }: {
  selected: boolean; /** The chosen network's row, when only one of several is open. */ row?: number; plate: boolean; small: boolean; /** How many networks the other station on the same mast shows: this one is drawn next to them. */ aside?: number;
}): L.DivIcon {
  const side = Math.round(SIZES[settings.markerSize] * (small ? 0.72 : 1)), byState = settings.signIcon === 'status', many = carriers.length > 1;
  const key = [JSON.stringify(carriers), state, stateName(state), selected, row, plate, aside, side, byState, settings.signNumber, settings.signBands, settings.signState, settings.highContrastMarkers].join('|');
  const ready = cache.get(key);
  if (ready) return ready;

  const logo = (name: string) => {
    const src = operatorLogo(name);
    return src ? `<img src="${src}" alt="" draggable="false">` : `<span class="bts-sign-letter" style="background:${operatorColor(name) || '#64748b'}">${escapeHtml(operatorInitial(name))}</span>`;
  };
  const chips = (bands: string[]) => (bands.length && settings.signBands ? `<span class="bts-sign-bands">${bands.map(b => `<em${b[0] === 'n' ? ' class="is-5g"' : ''}>${b}</em>`).join('')}</span>` : '');
  const number = (c: Carrier) => (settings.signNumber && c.number ? `<b>${escapeHtml(c.number)}</b>` : '');
  const waits = state === 'wait' || state === 'log' || state === 'users';
  const status = settings.signState && waits ? `<span class="bts-sign-state">${icon(state)}${stateName(state)}</span>` : '';
  const rows = many
    ? carriers.map((c, i) => `<span class="bts-sign-row${row >= 0 && i !== row ? ' is-other' : ''}">${logo(c.name)}${number(c)}${chips(c.bands)}</span>`).join('')
    : number(carriers[0]) + chips(carriers[0].bands);
  const frame = byState ? 'var(--sign-state)' : many ? '#e9e9ec' : operatorColor(carriers[0].name) || '#64748b';
  const corner = byState ? (many ? `<span class="bts-sign-count">${carriers.length}</span>` : '') : waits ? `<span class="bts-sign-flag">${icon(state)}</span>` : '';
  const shown = plate && (many ? settings.signNumber || settings.signBands || status : rows || status);
  const made = L.divIcon({
    className: 'bts-sign-leaflet-icon',
    html: `<div class="bts-sign is-${state === 'users' ? 'log is-users' : state}${selected ? ' is-selected' : ''}${aside ? ' is-aside' : ''}${settings.highContrastMarkers ? ' is-contrast' : ''}" style="--side:${side}px;--frame:${frame}${aside ? `;--aside:${Math.round((side + 3) * (aside + 1) / 2) + 11}px` : ''}">
      <span class="bts-sign-head"><span class="bts-sign-tile">${byState ? `<span class="bts-sign-glyph">${icon('mast')}</span>` : carriers.map(c => logo(c.name)).join('')}${corner}</span><i></i></span>
      ${shown ? `<span class="bts-sign-plate${many ? ' is-many' : ''}">${rows}${status}</span>` : ''}</div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    tooltipAnchor: [0, -side - 16],
  });
  cache.set(key, made);
  return made;
}

/** Hides the plates that would cover another station's plate or logo. The chosen station keeps its own. */
export function declutterSigns(pane: HTMLElement) {
  const weight = (e: Element) => (e.classList.contains('is-selected') ? 8 : 0) + (e.classList.contains('is-log') ? 4 : e.classList.contains('is-wait') ? 2 : e.classList.contains('is-ok') ? 1 : 0);
  const signs = [...pane.querySelectorAll<HTMLElement>('.bts-sign')].map(e => ({
    plate: e.querySelector<HTMLElement>('.bts-sign-plate'), tile: e.querySelector('.bts-sign-tile')!.getBoundingClientRect(), weight: weight(e),
  })).sort((a, b) => b.weight - a.weight);
  const gap = 3, hit = (a: DOMRect, b: DOMRect) => a.left < b.right + gap && a.right + gap > b.left && a.top < b.bottom + gap && a.bottom + gap > b.top;
  const boxes = signs.map(s => s.plate?.getBoundingClientRect()), taken: DOMRect[] = [];
  signs.forEach(({ plate, weight: w }, i) => {
    const box = boxes[i];
    if (!plate || !box) return;
    const free = w >= 8 || (!taken.some(t => hit(box, t)) && !signs.some((other, j) => j !== i && hit(box, other.tile)));
    plate.classList.toggle('is-hidden', !free);
    if (free) taken.push(box);
  });
}
