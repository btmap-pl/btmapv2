import { useEffect, useState } from 'react';
import { Link2 } from 'lucide-react';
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
 * Stations standing at the same place (UKE lists every operator's site separately, so a shared mast
 * is several records), as chips to switch between them.
 */
export function SameLocation({ tower, onSelect, isPl }: { tower: Tower; onSelect?: (id: string) => void; isPl: boolean }) {
  const [near, setNear] = useState<Tower[]>([]);
  useEffect(() => {
    let active = true;
    // ~40 m around the station.
    const d = 0.0004, dl = d / Math.max(0.2, Math.cos((tower.lat * Math.PI) / 180));
    const q = `minLat=${(tower.lat - d).toFixed(6)}&maxLat=${(tower.lat + d).toFixed(6)}&minLng=${(tower.lng - dl).toFixed(6)}&maxLng=${(tower.lng + dl).toFixed(6)}&view=map&limit=20`;
    api<{ items: Tower[] }>(`/towers?${q}`)
      .then(r => { if (active) setNear((r?.items || []).filter(t => t.id !== tower.id)); })
      .catch(() => { if (active) setNear([]); });
    return () => { active = false; };
  }, [tower.id, tower.lat, tower.lng]);
  if (!near.length) return null;
  const chip = (t: Tower, current: boolean) => {
    const op = t.operators[0]?.name || '?';
    const id = t.stationId || t.operators[0]?.stationIds?.[0] || op;
    return (
      <button
        key={t.id}
        type="button"
        className={`same-location-chip ${current ? 'is-current' : ''}`}
        onClick={() => !current && onSelect?.(t.id)}
        aria-current={current ? 'true' : undefined}
        title={`${op} · ${t.source === 'BTMAP' ? 'BTMap' : 'UKE'}${t.address ? ` · ${t.address}` : ''}`}
      >
        <OperatorTile name={op} size={20} />
        <span>{id}</span>
        {t.nodeLinks?.length ? <Link2 size={13} className="same-location-link" /> : null}
      </button>
    );
  };
  return (
    <div className="same-location">
      <span className="same-location-label">{isPl ? 'W tej lokalizacji' : 'At this location'}</span>
      <div className="same-location-chips">
        {[...near, tower].sort((a, b) => (a.operators[0]?.name || '').localeCompare(b.operators[0]?.name || '')).map(t => chip(t, t.id === tower.id))}
      </div>
    </div>
  );
}

/** A compass with the sector directions, and each sector as a row that highlights it on the map. */
export function AzimuthsTab({ tower, isPl, sourceLabel, onSelectSector }: {
  tower: Tower; isPl: boolean; sourceLabel: string; onSelectSector?: (azimuth: number, sector: number) => void;
}) {
  const azimuths = tower.azimuths || [];
  const color = operatorColor(tower.operators[0]?.name || '');
  if (!azimuths.length) {
    return <p className="azimuths-empty">{isPl
      ? 'Brak azymutów. Pokazujemy je tylko z raportu SI2PEM, pozwoleń UKE albo zgłoszenia z terenu, bez szacowania.'
      : 'No azimuths. They are shown only from an SI2PEM report, UKE permits or a field submission, never estimated.'}</p>;
  }
  const r = 78, c = 90;
  const point = (deg: number, radius: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return [c + radius * Math.cos(a), c + radius * Math.sin(a)];
  };
  const wedge = (deg: number) => {
    const [x1, y1] = point(deg - 30, r), [x2, y2] = point(deg + 30, r);
    return `M${c},${c} L${x1},${y1} A${r},${r} 0 0 1 ${x2},${y2} Z`;
  };
  return (
    <div className="azimuths-tab">
      <svg viewBox="0 0 180 180" className="azimuths-compass" role="img" aria-label={isPl ? 'Kierunki sektorów' : 'Sector directions'}>
        <circle cx={c} cy={c} r={r} className="az-ring" />
        <circle cx={c} cy={c} r={r * 0.55} className="az-ring az-ring-inner" />
        {['N', 'E', 'S', 'W'].map((l, i) => { const [x, y] = point(i * 90, r + 10); return <text key={l} x={x} y={y} className="az-label">{l}</text>; })}
        {azimuths.map((az, i) => <path key={`w${i}`} d={wedge(az)} fill={color} opacity={0.22} />)}
        {azimuths.map((az, i) => { const [x, y] = point(az, r); return <line key={`l${i}`} x1={c} y1={c} x2={x} y2={y} stroke={color} strokeWidth={3} strokeLinecap="round" />; })}
        <circle cx={c} cy={c} r={5} fill={color} />
      </svg>
      <div className="azimuths-list">
        <p className="azimuths-source">{isPl ? 'Źródło' : 'Source'}: {sourceLabel}</p>
        {azimuths.map((az, i) => (
          <button key={`${az}-${i}`} type="button" className="azimuth-row" onClick={() => onSelectSector?.(az, i + 1)}>
            <span className="azimuth-badge" style={{ background: color }}>S{i + 1}</span>
            <strong>{az}°</strong>
            <small>{compassWord(az, isPl)}</small>
            <span className="azimuth-action">{isPl ? 'Pokaż na mapie' : 'Show on map'}</span>
          </button>
        ))}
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
