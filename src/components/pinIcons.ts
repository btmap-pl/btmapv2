import L from 'leaflet';
import type { Tower } from '../types';
import { operatorColor } from '../lib/constants';
import type { MarkerSize, StationLabelsMode } from '../lib/settings';

const iconCache = new Map<string, L.DivIcon>();

interface PinOptions {
  isSelected: boolean;
  size: MarkerSize;
  labelsMode: StationLabelsMode;
  highContrast: boolean;
}

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function labelFor(tower: Tower, opName: string, mode: StationLabelsMode): string {
  if (mode === 'none') return '';
  const stationId = tower.stationId || tower.id.slice(0, 10);
  return mode === 'full' ? `${stationId} · ${opName}` : stationId;
}

/**
 * Classic, slim solid teardrop pin (no inner hole/icon) in the operator colour
 * with a clean dark outline, matching classic BTS map pins.
 * The icon anchor sits at the bottom tip of the pin.
 */
export function getBtsPinIcon(tower: Tower, options: PinOptions): L.DivIcon {
  const { isSelected, size, labelsMode, highContrast } = options;
  const opName = tower.operators[0]?.name || 'UKE';
  const isBtmap = tower.source === 'BTMAP';
  const labelText = labelFor(tower, opName, labelsMode);

  const cacheKey = `pin-v3-${opName}-${isBtmap}-${isSelected}-${size}-${highContrast}-${labelText}`;
  const cached = iconCache.get(cacheKey);
  if (cached) return cached;

  const color = operatorColor(opName) || '#64748b';
  const baseW = size === 'compact' ? 16 : size === 'large' ? 23 : 19;
  const w = Math.round(baseW * (isSelected ? 1.22 : 1));
  const h = Math.round(w * (31 / 22));

  const stroke = isSelected
    ? '#ffffff'
    : highContrast
    ? '#09090b'
    : '#1e1e26';
  const strokeWidth = isSelected ? 2 : highContrast ? 1.7 : 1.3;

  // Classic solid teardrop: smooth circular dome on top tapering to the tip at (11, 30.2)
  const svg = `<svg class="bts-pin-svg" width="${w}" height="${h}" viewBox="0 0 22 31" xmlns="http://www.w3.org/2000/svg">
    <path d="M11 1.2C5.6 1.2 1.5 5.3 1.5 10.6c0 6.1 7.1 16.1 8.8 19.1.35.6 1.05.6 1.4 0 1.7-3 8.8-13 8.8-19.1 0-5.3-4.1-9.4-9.5-9.4Z" fill="${color}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="round"/>
  </svg>`;

  const html = `<div class="bts-pin ${isSelected ? 'is-selected' : ''} ${highContrast ? 'is-contrast' : ''}" style="width:${w}px;height:${h}px">
    ${svg}
    ${labelText ? `<span class="bts-pin-label">${escapeHtml(labelText)}</span>` : ''}
  </div>`;

  const icon = L.divIcon({
    className: 'bts-pin-leaflet-icon',
    html,
    iconSize: [w, h],
    iconAnchor: [w / 2, h],
    tooltipAnchor: [0, -h + 2],
  });

  iconCache.set(cacheKey, icon);
  return icon;
}

/**
 * Slim label marker: compact pill with an operator dot and station ID.
 */
export function getBtsBadgeIcon(tower: Tower, options: PinOptions): L.DivIcon {
  const { isSelected, size, labelsMode, highContrast } = options;
  const opName = tower.operators[0]?.name || 'UKE';
  const color = operatorColor(opName) || '#64748b';
  const stationId = tower.stationId || tower.id.slice(0, 8);
  const isBtmap = tower.source === 'BTMAP';
  const text =
    labelsMode === 'full'
      ? `${stationId} · ${opName}`
      : stationId || opName;

  const cacheKey = `badge-v3-${opName}-${isBtmap}-${isSelected}-${size}-${highContrast}-${text}`;
  const cached = iconCache.get(cacheKey);
  if (cached) return cached;

  const h = size === 'compact' ? 16 : size === 'large' ? 21 : 18;
  const fontSize = size === 'compact' ? 9 : size === 'large' ? 11 : 10;

  const html = `<div class="bts-badge ${isSelected ? 'is-selected' : ''} ${highContrast ? 'is-contrast' : ''}" style="--op:${color};height:${h}px;font-size:${fontSize}px">
    <i class="bts-badge-dot"></i><span>${escapeHtml(text)}</span>
  </div>`;

  const icon = L.divIcon({
    className: 'bts-badge-leaflet-icon',
    html,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    tooltipAnchor: [0, -Math.round(h / 2) - 2],
  });

  iconCache.set(cacheKey, icon);
  return icon;
}

/** Slices of a circle in the given colours, starting at the top, clockwise. */
function pieSlices(cx: number, cy: number, r: number, colors: string[], separator: string): string {
  const n = colors.length;
  const at = (i: number) => {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
    return `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
  };
  return colors
    .map((c, i) => `<path d="M${cx} ${cy} L${at(i)} A${r} ${r} 0 ${n === 1 ? 1 : 0} 1 ${at(i + 1)} Z" fill="${c}" stroke="${separator}" stroke-width="0.9" stroke-linejoin="round"/>`)
    .join('');
}

export type SiteShape = 'dots' | 'pins' | 'badges';

/**
 * One mast shared by several operators (stations linked to one site): the marker is split into
 * the operators' colours, a pie for dots, vertical stripes for pins, a row of dots for labels.
 */
export function getSiteIcon(colors: string[], label: string, shape: SiteShape, options: PinOptions & { /** How big dots are at the map's zoom. */ scale: number }): L.DivIcon {
  const { isSelected, size, highContrast } = options, scale = shape === 'dots' ? options.scale : 1;
  const cacheKey = `site-v2-${shape}-${colors.join(',')}-${label}-${isSelected}-${size}-${highContrast}-${scale}`;
  const cached = iconCache.get(cacheKey);
  if (cached) return cached;
  const mul = (size === 'compact' ? 0.78 : size === 'large' ? 1.3 : 1) * scale;
  let icon: L.DivIcon;

  if (shape === 'pins') {
    const baseW = size === 'compact' ? 16 : size === 'large' ? 23 : 19;
    const w = Math.round(baseW * (isSelected ? 1.22 : 1));
    const h = Math.round(w * (31 / 22));
    const stroke = isSelected ? '#ffffff' : highContrast ? '#09090b' : '#1e1e26';
    const strokeWidth = isSelected ? 2 : highContrast ? 1.7 : 1.3;
    const pin = 'M11 1.2C5.6 1.2 1.5 5.3 1.5 10.6c0 6.1 7.1 16.1 8.8 19.1.35.6 1.05.6 1.4 0 1.7-3 8.8-13 8.8-19.1 0-5.3-4.1-9.4-9.5-9.4Z';
    const id = `sitepin-${iconCache.size}`;
    const stripe = 22 / colors.length;
    const stripes = colors.map((c, i) => `<rect x="${(i * stripe).toFixed(2)}" y="0" width="${(stripe + 0.05).toFixed(2)}" height="31" fill="${c}"/>`).join('');
    const svg = `<svg class="bts-pin-svg" width="${w}" height="${h}" viewBox="0 0 22 31" xmlns="http://www.w3.org/2000/svg">
      <defs><clipPath id="${id}"><path d="${pin}"/></clipPath></defs>
      <g clip-path="url(#${id})">${stripes}</g>
      <path d="${pin}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="round"/>
    </svg>`;
    icon = L.divIcon({
      className: 'bts-pin-leaflet-icon',
      html: `<div class="bts-pin ${isSelected ? 'is-selected' : ''}" style="width:${w}px;height:${h}px">${svg}</div>`,
      iconSize: [w, h],
      iconAnchor: [w / 2, h],
      tooltipAnchor: [0, -h + 2],
    });
  } else if (shape === 'badges') {
    const h = size === 'compact' ? 16 : size === 'large' ? 21 : 18;
    const fontSize = size === 'compact' ? 9 : size === 'large' ? 11 : 10;
    const dots = colors.map(c => `<i class="bts-badge-dot" style="--op:${c};background:${c}"></i>`).join('');
    icon = L.divIcon({
      className: 'bts-badge-leaflet-icon',
      html: `<div class="bts-badge bts-badge-site ${isSelected ? 'is-selected' : ''} ${highContrast ? 'is-contrast' : ''}" style="--op:${colors[0]};height:${h}px;font-size:${fontSize}px"><span class="bts-badge-dots">${dots}</span><span>${escapeHtml(label)}</span></div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
      tooltipAnchor: [0, -Math.round(h / 2) - 2],
    });
  } else {
    const r = isSelected ? Math.max(7, 12 * mul) : 8.5 * mul;
    const ring = isSelected ? 3.5 : highContrast ? Math.min(1.5, 2 * mul) : 0;
    const d = Math.ceil((r + ring) * 2);
    const c = d / 2;
    const outline = ring ? `<circle cx="${c}" cy="${c}" r="${r + ring / 2}" fill="none" stroke="#ffffff" stroke-width="${ring}"/>` : '';
    icon = L.divIcon({
      className: 'bts-site-dot',
      html: `<svg width="${d}" height="${d}" viewBox="0 0 ${d} ${d}" xmlns="http://www.w3.org/2000/svg">${pieSlices(c, c, r, colors, 'rgba(255,255,255,.9)')}${outline}</svg>`,
      iconSize: [d, d],
      iconAnchor: [c, c],
      tooltipAnchor: [0, -c],
    });
  }
  iconCache.set(cacheKey, icon);
  return icon;
}
