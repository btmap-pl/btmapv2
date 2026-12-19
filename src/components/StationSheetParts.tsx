import { useEffect, useState } from 'react';
import { BadgeCheck, Link2 } from 'lucide-react';
import type { Tower } from '../types';
import { api } from '../lib/api';
import { operatorColor } from '../lib/constants';

/** The network's logo tile (the same ones as in the app), or none for networks without one. */
export function operatorLogo(name?: string | null): string | null {
  const n = (name || '').toLowerCase();
  if (n.startsWith('plus') || n.includes('nordisk')) return '/logos/tiles/logo_plus.png';
  if (n.startsWith('play')) return '/logos/tiles/logo_play.png';
  if (n.startsWith('orange')) return '/logos/tiles/logo_orange.png';
  if (n.startsWith('t-mobile') || n.startsWith('telekom') || n.includes('networks')) return '/logos/tiles/logo_tmobile.png';
  if (n.startsWith('vodafone') || n.startsWith('3mob')) return '/logos/tiles/logo_vodafone.png';
  if (n.startsWith('digi')) return '/logos/tiles/logo_digi.png';
  if (n.startsWith('kyivstar')) return '/logos/tiles/logo_kyivstar.png';
  if (n.startsWith('lifecell')) return '/logos/tiles/logo_lifecell.png';
  return null;
}

/** Logo on a rounded tile; networks without a logo get their initial on the brand colour. */
export function OperatorTile({ name, size = 28 }: { name: string; size?: number }) {
  const logo = operatorLogo(name);
  const style = { width: size, height: size, borderRadius: Math.round(size * 0.26) };
  return logo
    ? <img className="op-tile" src={logo} alt="" style={style} />
    : <span className="op-tile op-tile-letter" style={{ ...style, background: operatorColor(name), fontSize: Math.round(size * 0.48) }}>{name.slice(0, 1).toUpperCase()}</span>;
}

/**
 * Stations standing at the same place, as chips to switch between them. UKE lists every operator's
 * site separately, and the community adds stations of its own (in the BTMap database): when an
 * operator is there in both, the BTMap station is the one shown, marked as such.
 */
export function SameLocation({ tower, onSelect, isPl }: { tower: Tower; onSelect?: (id: string) => void; isPl: boolean }) {
  const [near, setNear] = useState<Tower[]>([]);
  useEffect(() => {
    let active = true;
    // ~50 m around the station: a submitted station is rarely put exactly on the UKE point.
    const d = 0.00045, dl = d / Math.max(0.2, Math.cos((tower.lat * Math.PI) / 180));
    const q = `minLat=${(tower.lat - d).toFixed(6)}&maxLat=${(tower.lat + d).toFixed(6)}&minLng=${(tower.lng - dl).toFixed(6)}&maxLng=${(tower.lng + dl).toFixed(6)}&view=map&limit=30`;
    api<{ items: Tower[] }>(`/towers?${q}`)
      .then(r => { if (active) setNear((r?.items || []).filter(t => t.id !== tower.id)); })
      .catch(() => { if (active) setNear([]); });
    return () => { active = false; };
  }, [tower.id, tower.lat, tower.lng]);

  const key = (t: Tower) => `${t.operators[0]?.name || '?'}|${(t.stationId || t.operators[0]?.stationIds?.[0] || '').toUpperCase()}`;
  // One chip per operator's station, the BTMap one when both exist.
  const byKey = new Map<string, Tower>();
  for (const t of near) {
    const k = key(t);
    const seen = byKey.get(k);
    if (!seen || (seen.source !== 'BTMAP' && t.source === 'BTMAP')) byKey.set(k, t);
  }
  // The station being viewed keeps its own chip; its BTMap twin (same operator and ID) shows next to it.
  const others = [...byKey.values()].filter(t => !(key(t) === key(tower) && t.source === tower.source));
  if (!others.length) return null;
  const inBtmap = [tower, ...others].filter(t => t.source === 'BTMAP');

  const chip = (t: Tower, current: boolean) => {
    const op = t.operators[0]?.name || '?';
    const id = t.stationId || t.operators[0]?.stationIds?.[0] || op;
    const ours = t.source === 'BTMAP';
    return (
      <button
        key={t.id}
        type="button"
        className={`same-location-chip ${current ? 'is-current' : ''} ${ours ? 'is-btmap' : ''}`}
        onClick={() => !current && onSelect?.(t.id)}
        aria-current={current ? 'true' : undefined}
        title={`${op} ${id} · ${ours ? (isPl ? 'w bazie BTMap' : 'in the BTMap database') : (isPl ? 'rejestr UKE' : 'UKE registry')}${t.address ? ` · ${t.address}` : ''}`}
      >
        <OperatorTile name={op} size={20} />
        <span>{id}</span>
        {ours && <BadgeCheck size={14} className="same-location-ours" aria-label={isPl ? 'w bazie BTMap' : 'in the BTMap database'} />}
        {t.nodeLinks?.length ? <Link2 size={13} className="same-location-link" /> : null}
      </button>
    );
  };
  const ordered = [tower, ...others].sort((a, b) =>
    (a.operators[0]?.name || '').localeCompare(b.operators[0]?.name || '') || (a.source === 'BTMAP' ? -1 : 1));
  return (
    <div className="same-location">
      <div className="same-location-head">
        <span className="same-location-label">{isPl ? 'W tej lokalizacji' : 'At this location'}</span>
        {inBtmap.length > 0 && (
          <span className="same-location-summary">
            <BadgeCheck size={13} />
            {isPl ? 'W bazie BTMap: ' : 'In the BTMap database: '}
            {[...new Set(inBtmap.map(t => t.operators[0]?.name).filter(Boolean))].join(', ')}
          </span>
        )}
      </div>
      <div className="same-location-chips">{ordered.map(t => chip(t, t.id === tower.id))}</div>
    </div>
  );
}

/** 3GPP tag of a band ("n78", "B3"), for the band chips. */
function bandTag(tech: string, mhz: string) {
  const t = tech.toUpperCase();
  if (t === '5G' || t === 'NR') return ({ '700': 'n28', '800': 'n20', '900': 'n8', '1800': 'n3', '2100': 'n1', '2600': 'n38', '3500': 'n78', '3600': 'n78' } as Record<string, string>)[mhz];
  if (t === 'LTE' || t === 'IOT') return ({ '420': 'B87', '450': 'B31', '700': 'B28', '800': 'B20', '900': 'B8', '1800': 'B3', '2100': 'B1', '2600': 'B7' } as Record<string, string>)[mhz];
  if (t === 'UMTS') return ({ '900': 'B8', '2100': 'B1' } as Record<string, string>)[mhz];
  return undefined;
}
const techShort = (tech: string) => ({ '5G': '5G', NR: '5G', LTE: '4G', UMTS: '3G', GSM: '2G', IOT: 'IoT' } as Record<string, string>)[tech.toUpperCase()] || tech;

/**
 * The sectors on a compass (narrow beams with their bearing at the tip) and, next to it, which
 * bands point that way. Clicking a row shows the sector on the map.
 */
export function AzimuthsTab({ tower, isPl, sourceLabel, onSelectSector }: {
  tower: Tower; isPl: boolean; sourceLabel: string; onSelectSector?: (azimuth: number, sector: number) => void;
}) {
  const azimuths = tower.azimuths || [];
  const [hover, setHover] = useState<number | null>(null);
  if (!azimuths.length) {
    return <p className="azimuths-empty">{isPl
      ? 'Brak azymutów. Pokazujemy je tylko z raportu SI2PEM, pozwoleń UKE albo zgłoszenia z terenu, bez szacowania.'
      : 'No azimuths. They are shown only from an SI2PEM report, UKE permits or a field submission, never estimated.'}</p>;
  }
  // Cells (entries with cell data) and the sector each points at, within 15°.
  const cells = tower.operators.flatMap(o => o.bands || []).filter(b => b.pci != null || b.cellId != null || b.earfcn != null);
  const near = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180) <= 15;
  const bandsAt = (az: number) => {
    const seen = new Map<string, { tech: string; band: string }>();
    for (const b of cells) {
      const dirs = b.azimuths?.length ? b.azimuths : b.azimuth != null ? [b.azimuth] : [];
      if (dirs.some(d => near(d, az))) seen.set(`${b.tech}|${b.band}`, { tech: b.tech, band: b.band });
    }
    return [...seen.values()].sort((x, y) => Number(x.band) - Number(y.band));
  };
  const withoutAzimuth = cells.filter(b => b.azimuth == null && !b.azimuths?.length).length;

  const c = 80, r = 66;
  const at = (deg: number, radius: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return [c + radius * Math.cos(a), c + radius * Math.sin(a)] as const;
  };
  const beam = (deg: number) => {
    const [x1, y1] = at(deg - 16, r), [x2, y2] = at(deg + 16, r);
    return `M${c},${c} L${x1.toFixed(2)},${y1.toFixed(2)} A${r},${r} 0 0 1 ${x2.toFixed(2)},${y2.toFixed(2)} Z`;
  };
  return (
    <div className="az2">
      <svg viewBox="-28 -20 216 200" className="az2-compass" role="img" aria-label={isPl ? 'Kierunki sektorów anten' : 'Antenna sector directions'}>
        <circle cx={c} cy={c} r={r} className="az2-face" />
        <circle cx={c} cy={c} r={r * 0.38} className="az2-inner" />
        {Array.from({ length: 8 }, (_, i) => i * 45).map(deg => {
          const [x1, y1] = at(deg, r + 2), [x2, y2] = at(deg, r + 7);
          return <line key={deg} x1={x1} y1={y1} x2={x2} y2={y2} className="az2-tick" />;
        })}
        <text x={c} y={c - r - 13} className="az2-north">N</text>
        {azimuths.map((az, i) => <path key={`b${i}`} d={beam(az)} className={`az2-beam ${hover === i ? 'is-hover' : ''}`} />)}
        {azimuths.map((az, i) => {
          const [x, y] = at(az, r + 17);
          return <text key={`t${i}`} x={x} y={y} className="az2-deg">{az}°</text>;
        })}
        <circle cx={c} cy={c} r={3.5} className="az2-hub" />
      </svg>
      <div className="az2-table">
        <div className="az2-row az2-head"><span>{isPl ? 'Azymut' : 'Azimuth'}</span><span>{isPl ? 'Pasma na azymucie' : 'Bands on the azimuth'}</span></div>
        {azimuths.map((az, i) => {
          const bands = bandsAt(az);
          return (
            <button
              key={`${az}-${i}`}
              type="button"
              className="az2-row"
              onClick={() => onSelectSector?.(az, i + 1)}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              title={isPl ? 'Pokaż sektor na mapie' : 'Show the sector on the map'}
            >
              <span className="az2-az"><small>A{i + 1}</small>{az}°</span>
              <span className="az2-bands">
                {bands.length ? bands.map(b => (
                  <span key={`${b.tech}${b.band}`} className="az2-band">
                    <em>{techShort(b.tech)}</em>{b.band}{bandTag(b.tech, b.band) && <small>{bandTag(b.tech, b.band)}</small>}
                  </span>
                )) : <span className="az2-none">–</span>}
              </span>
            </button>
          );
        })}
        <p className="az2-note">
          {withoutAzimuth > 0
            ? (isPl ? `${withoutAzimuth} ${withoutAzimuth === 1 ? 'komórka' : withoutAzimuth % 10 >= 2 && withoutAzimuth % 10 <= 4 && (withoutAzimuth % 100 < 12 || withoutAzimuth % 100 > 14) ? 'komórki' : 'komórek'} na tej stacji nie ma przypisanego azymutu` : `${withoutAzimuth} cell${withoutAzimuth === 1 ? '' : 's'} on this station have no azimuth`)
            : sourceLabel}
        </p>
      </div>
    </div>
  );
}

function compassWord(deg: number, isPl: boolean) {
  const pl = ['północ', 'północny wschód', 'wschód', 'południowy wschód', 'południe', 'południowy zachód', 'zachód', 'północny zachód'];
  const en = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  const i = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return (isPl ? pl : en)[i];
}
