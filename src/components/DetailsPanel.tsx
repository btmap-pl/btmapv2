import { useEffect, useState } from 'react';
import {
  X,
  Copy,
  Check,
  MapPin,
  Activity,
  Info,
  Signal,
  Database,
  Hash,
  Globe,
  Building2,
  Ruler,
  NotebookPen,
  Radio,
  ChevronDown,
  Plus,
  Mountain,
  Radar,
  Compass,
  History,
  ChevronRight,
  Navigation,
  Share2,
  Pencil,
  MessageSquare,
  Image as ImageIcon,
} from 'lucide-react';
import type { Tower, Operator, Band, User, NodeLinkSuggestion } from '../types';
import { cachedPemReports, freshPemReports, loadPemReports, pemSummary } from '../lib/pemCache';
import PemReportsDialog from './PemReportsDialog';
import { COUNTRIES, countryAt, type CountryCode } from '../../shared/countries';
import { channelMhz } from '../../shared/radioBands';
import { calculateEci } from '../../shared/cellValidation';
import PemReportList from './PemReportList';
import StationPhotos from './StationPhotos';
import StationComments from './StationComments';
import { AzimuthsTab, OperatorTile, SameLocation } from './StationSheetParts';
import NodeLinksSection from './NodeLinksSection';
import StationHistoryDialog from './StationHistoryDialog';
import NavigationDialog from './NavigationDialog';
import { formatDms } from '../lib/geoCoords';
import type { PemReportsResult } from '../../shared/pem';
import { operatorColor, towerTechs } from '../lib/constants';
import { useI18n } from '../lib/i18n';

const technologyNames: Record<string, string> = {
  '5G': '5G NR',
  LTE: '4G LTE',
  UMTS: '3G UMTS',
  GSM: '2G GSM',
  IOT: 'NB IoT',
  CDMA: 'CDMA',
};

type Props = {
  tower: Tower;
  onClose: () => void;
  onNotice: (message: string) => void;
  onOpenCreateStation?: (tower: Tower) => void;
  onOpenTerrainProfile?: (tower: Tower) => void;
  onOpenAreaEvaluation?: (coords: [number, number]) => void;
  onSelectSector?: (azimuth: number, sectorNum: number) => void;
  user?: User | null;
  onRequireAuth?: () => void;
  onSelectTower?: (towerId: string) => void;
  nodeLinkSuggestion?: NodeLinkSuggestion | null;
};

function formatRelativeTime(dateStr?: string | null, isPl = true): string {
  if (!dateStr) return isPl ? 'Brak daty' : 'No date';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const now = new Date();
  const diffMs = Math.max(0, now.getTime() - d.getTime());
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays < 1) return isPl ? 'dzisiaj' : 'today';
  if (diffDays === 1) return isPl ? 'wczoraj' : 'yesterday';
  if (diffDays < 30) return isPl ? `${diffDays} dni temu` : `${diffDays} days ago`;

  const diffMonths = Math.floor(diffDays / 30.44);
  if (diffMonths < 12) {
    if (diffMonths <= 1) return isPl ? '1 miesiąc temu' : '1 month ago';
    if (diffMonths >= 2 && diffMonths <= 4) return isPl ? `${diffMonths} miesiące temu` : `${diffMonths} months ago`;
    return isPl ? `${diffMonths} miesięcy temu` : `${diffMonths} months ago`;
  }

  const diffYears = Math.floor(diffDays / 365.25);
  if (diffYears <= 1) return isPl ? '1 rok temu' : '1 year ago';
  if (diffYears >= 2 && diffYears <= 4) return isPl ? `${diffYears} lata temu` : `${diffYears} years ago`;
  return isPl ? `${diffYears} lat temu` : `${diffYears} years ago`;
}

function extractFreq(bandStr: string): number {
  const m = String(bandStr || '').replace(/^[2345]g\b/i, '').match(/\d{3,4}/) || String(bandStr || '').match(/\d+/);
  return m ? Number(m[0]) : 0;
}

function bandMeta(tech: string, bandStr: string) {
  const b = String(extractFreq(bandStr) || bandStr.replace(/\D/g, ''));
  const t = tech.toUpperCase();
  if (t === '5G') {
    if (b === '700') return { tag: 'n28', duplex: 'FDD', macro: 'macro' };
    if (b === '800') return { tag: 'n20', duplex: 'FDD', macro: 'macro' };
    if (b === '900') return { tag: 'n8', duplex: 'FDD', macro: 'macro' };
    if (b === '1800') return { tag: 'n3', duplex: 'FDD', macro: 'macro' };
    if (b === '2100') return { tag: 'n1', duplex: 'FDD', macro: 'macro' };
    if (b === '2600') return { tag: 'n38', duplex: 'TDD', macro: 'macro' };
    if (b === '3500' || b === '3600') return { tag: 'n78', duplex: 'TDD', macro: 'macro' };
    return { tag: `n${b}`, duplex: 'TDD', macro: 'macro' };
  }
  if (t === 'LTE') {
    if (b === '700') return { tag: 'b28', duplex: 'FDD', macro: 'macro' };
    if (b === '800') return { tag: 'b20', duplex: 'FDD', macro: 'macro' };
    if (b === '900') return { tag: 'b8', duplex: 'FDD', macro: 'macro' };
    if (b === '1800') return { tag: 'b3', duplex: 'FDD', macro: 'macro' };
    if (b === '2100') return { tag: 'b1', duplex: 'FDD', macro: 'macro' };
    if (b === '2600') return { tag: 'b7', duplex: 'FDD', macro: 'macro' };
    return { tag: `b${b}`, duplex: 'FDD', macro: 'macro' };
  }
  if (t === 'UMTS') {
    if (b === '900') return { tag: 'B8', duplex: 'FDD', macro: 'macro' };
    if (b === '2100') return { tag: 'B1', duplex: 'FDD', macro: 'macro' };
    return { tag: `B${b}`, duplex: 'FDD', macro: 'macro' };
  }
  if (t === 'GSM' || t === 'GSM-R') {
    if (b === '900') return { tag: 'GSM900', duplex: 'FDD', macro: 'macro' };
    if (b === '1800') return { tag: 'DCS1800', duplex: 'FDD', macro: 'macro' };
    return { tag: `GSM${b}`, duplex: 'FDD', macro: 'macro' };
  }
  return { tag: b, duplex: 'FDD', macro: 'macro' };
}

function techGen(tech: string) {
  const t = tech.toUpperCase();
  if (t === '5G') return { gen: '5G', label: '5G NR' };
  if (t === 'LTE') return { gen: '4G', label: 'LTE' };
  if (t === 'UMTS') return { gen: '3G', label: 'UMTS' };
  if (t === 'GSM' || t === 'GSM-R') return { gen: '2G', label: 'GSM' };
  return { gen: t, label: t };
}

/** 5G modes entered for these cells (SA first). Empty for registry data, which has no mode. */
function recordedModes(bands: Band[]): Array<'SA' | 'NSA'> {
  const modes = new Set(bands.map(b => String(b.mode || '').toUpperCase()));
  return (['SA', 'NSA'] as const).filter(mode => modes.has(mode));
}

/** Cells added or changed within this many days are highlighted (green / yellow). */
const RECENT_CELL_DAYS = 30;
const isRecent = (date?: string) => Boolean(date) && Date.now() - Date.parse(date!) < RECENT_CELL_DAYS * 86_400_000;

/** Community cells (no UKE permit) carry their field identity: shown in columns, like a NetMonster log. */
const isFieldCells = (bands: Band[]) =>
  bands.every(b => !b.permit) && bands.some(b => b.nodeId != null || b.pci != null || b.earfcn != null);

function cellStatus(b: Band): 'new' | 'modified' | null {
  if (isRecent(b.modifiedAt)) return 'modified';
  if (isRecent(b.addedAt) || b.isNew) return 'new';
  return null;
}

function FieldCellTable({ tech, bands, isPl }: { tech: string; bands: Band[]; isPl: boolean }) {
  const nr = tech === '5G';
  const legacy = tech === 'UMTS' || tech === 'GSM';
  const nodeLabel = nr ? 'gNBID' : tech === 'LTE' ? 'eNBID' : tech === 'UMTS' ? 'RNC' : '—';
  const physLabel = tech === 'UMTS' ? 'PSC' : tech === 'GSM' ? 'BSIC' : 'PCI';
  const channelLabel = nr ? 'NR-ARFCN' : tech === 'LTE' ? 'EARFCN' : tech === 'UMTS' ? 'UARFCN' : 'ARFCN';
  const date = (d?: string) => (d ? new Date(d).toLocaleDateString(isPl ? 'pl-PL' : 'en-GB', { day: 'numeric', month: 'short' }) : '');
  return (
    <div className="cell-table-wrap">
      <table className="cell-table cell-table-field">
        <thead>
          <tr>
            <th>{isPl ? 'Pasmo' : 'Band'}</th>
            <th>{isPl ? 'Azymut' : 'Azimuth'}</th>
            {!legacy || tech === 'UMTS' ? <th>{nodeLabel}</th> : null}
            <th>{legacy ? 'CID' : 'CLID'}</th>
            {!legacy && <th>{nr ? 'NCI' : 'ECI'}</th>}
            <th>{physLabel}</th>
            <th>{channelLabel}</th>
            <th>{isPl ? 'Notatki' : 'Notes'}</th>
          </tr>
        </thead>
        <tbody>
          {bands.map((b, idx) => {
            const status = cellStatus(b);
            const mhz = channelMhz(tech, b.earfcn);
            const eci = !legacy && b.nodeId != null && b.cellId != null ? calculateEci(b.nodeId, b.cellId, nr ? '5G' : 'LTE') : null;
            return (
              <tr key={idx} className={status ? `cell-row-${status}` : undefined}>
                <td className="cell-col-pasmo">
                  <strong className="cell-pasmo-main">{b.band || '—'}</strong>
                  {b.mode && <span className={`cell-mode-tag mode-${b.mode.toLowerCase()}`}>{b.mode}</span>}
                </td>
                <td>{b.azimuth != null ? `${b.azimuth}°` : '—'}</td>
                {!legacy || tech === 'UMTS' ? <td className="cell-num">{b.nodeId ?? '—'}</td> : null}
                <td className="cell-num">{b.cellId ?? '—'}</td>
                {!legacy && <td className="cell-num">{eci ?? '—'}</td>}
                <td className="cell-num">{b.pci ?? '—'}</td>
                <td className="cell-num">
                  {b.earfcn ?? '—'}
                  {mhz != null && <span className="cell-freq"> {mhz.toFixed(1)} MHz</span>}
                </td>
                <td>
                  {status === 'modified' && <span className="cell-date-badge is-modified" title={isPl ? 'Zmieniona komórka' : 'Changed cell'}>✎ {date(b.modifiedAt)}</span>}
                  {status === 'new' && <span className="cell-date-badge is-new" title={isPl ? 'Nowa komórka' : 'New cell'}>+ {date(b.addedAt) || (isPl ? 'nowa' : 'new')}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CellDetailsBlock({ op, onNotice }: { op: Operator; onNotice: (msg: string) => void }) {
  const { t, lang } = useI18n();
  const isPl = lang === 'pl';
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const bands = op.bands || [];
  if (!bands.length) return null;

  const techOrder = ['5G', 'LTE', 'UMTS', 'GSM', 'GSM-R', 'CDMA', 'IOT'];
  const grouped = new Map<string, Band[]>();
  for (const b of bands) {
    const t = b.tech === 'NR' ? '5G' : b.tech;
    const list = grouped.get(t) || [];
    list.push(b);
    grouped.set(t, list);
  }

  const sortedTechs = [...grouped.keys()].sort((a, b) => {
    const ia = techOrder.indexOf(a);
    const ib = techOrder.indexOf(b);
    return (ia >= 0 ? ia : 99) - (ib >= 0 ? ib : 99);
  });

  const copyId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      onNotice(`Skopiowano ID: ${id}`);
    }
  };

  return (
    <div className="cell-operator-group">
      <div className="cell-operator-group-header">
        <i className="operator-dot" style={{ background: operatorColor(op.name) }} />
        <span>{op.name}</span>
        {op.stationIds?.length ? (
          <span className="station-operator-id">· ID: {op.stationIds.join(', ')}</span>
        ) : null}
      </div>
      {sortedTechs.map(tech => {
        const rawBands = grouped.get(tech) || [];
        const techBands = rawBands.slice().sort((a, b) => {
          const fa = extractFreq(a.band);
          const fb = extractFreq(b.band);
          if (fa !== fb) return fa - fb;
          return a.band.localeCompare(b.band);
        });
        const isCollapsed = collapsed[tech] === true;
        const gen = techGen(tech);
        const blockId = `${op.name}-${tech}`;

        return (
          <div key={blockId} className="cell-block">
            <button
              type="button"
              className="cell-block-header"
              onClick={() => setCollapsed(prev => ({ ...prev, [tech]: !prev[tech] }))}
              aria-expanded={!isCollapsed}
            >
              <div className="cell-block-header-left">
                <span className="cell-tech-pill">
                  <span className="cell-gen-badge">{gen.gen}</span>
                  <strong>{gen.label}</strong>
                </span>
                <span className="cell-tech-count">
                  ({techBands.length} {techBands.length === 1 ? (isPl ? 'pasmo' : 'band') : techBands.length < 5 ? (isPl ? 'pasma' : 'bands') : (isPl ? 'pasm' : 'bands')})
                </span>
                {gen.gen === '5G' && recordedModes(techBands).length > 0 && (
                  <span className="cell-tag cell-tag-5g-mode" title={isPl ? 'Tryb 5G wpisany przy komórkach tej stacji' : '5G mode recorded for the cells of this station'}>
                    <span>5G</span>
                    <strong>{recordedModes(techBands).join(' / ')}</strong>
                  </span>
                )}
                {(() => {
                  const areas = [...new Set(techBands.map(b => (tech === 'UMTS' || tech === 'GSM' ? b.lac : b.tac)).filter(v => v != null))];
                  return areas.length === 1 ? (
                    <span className="cell-tag">
                      <span>{tech === 'UMTS' || tech === 'GSM' ? 'LAC' : 'TAC'}</span>
                      <strong>{areas[0]}</strong>
                    </span>
                  ) : null;
                })()}
                {op.stationIds?.[0] && (
                  <span
                    className="cell-tag"
                    onClick={e => {
                      e.stopPropagation();
                      void copyId(op.stationIds![0]);
                    }}
                    title={isPl ? "Kopiuj ID stacji" : "Copy station ID"}
                  >
                    <span>ID</span>
                    <strong>{op.stationIds[0]}</strong>
                    {copiedId === op.stationIds[0] ? <Check size={12} /> : <Copy size={12} />}
                  </span>
                )}
              </div>
              <ChevronDown size={17} className={`cell-chevron ${isCollapsed ? 'rotated' : ''}`} />
            </button>

            {!isCollapsed && isFieldCells(techBands) && <FieldCellTable tech={tech} bands={techBands} isPl={isPl} />}
            {!isCollapsed && !isFieldCells(techBands) && (
              <div className="cell-table-wrap">
                <table className="cell-table">
                  <thead>
                    <tr>
                      <th className="cell-col-pasmo">{t.detailsColBand}</th>
                      <th className="cell-col-zastosowanie">{isPl ? 'Zastosowanie' : 'Application'}</th>
                      <th className="cell-col-details">{isPl ? 'Szczegóły pozwolenia / ECI / PCI' : 'Permit details / ECI / PCI'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {techBands.map((b, idx) => {
                      const meta = bandMeta(tech, b.band);
                      // Community cells carry no permit: show the cell identity reported from the field instead.
                      const cellIdentity = [
                        b.nodeId != null ? `${tech === '5G' ? 'gNB' : 'eNB'} ${b.nodeId}${b.cellId != null ? `:${b.cellId}` : ''}` : null,
                        b.pci != null ? `PCI ${b.pci}` : null,
                        b.earfcn != null ? `${tech === '5G' ? 'NR-ARFCN' : tech === 'LTE' ? 'EARFCN' : 'ARFCN'} ${b.earfcn}` : null,
                      ].filter(Boolean).join(' · ');
                      const permitNo = b.permit?.match(/^([^\[-]+)/)?.[1]?.trim() || b.permit || cellIdentity || '—';
                      const permitType = b.permit?.match(/\[([^\]]+)\]/)?.[1] || null;
                      const expMatch = b.permit?.match(/expires\s+(\d{4}-\d{2}-\d{2})/);
                      const wpisMatch = b.entryDate || b.permit?.match(/wpis\s+(\d{4}-\d{2}-\d{2})/)?.[1] || null;
                      // The server decides what is new, relative to the latest synced UKE registry.
                      const isNewPermit = Boolean(b.isNew);
                      const permitYear = b.permit?.match(/\/(\d{2})\s/)?.[1];
                      const expiryDate = expMatch
                        ? expMatch[1].startsWith('2099')
                          ? (isPl ? 'Bezterminowo' : 'Indefinite')
                          : expMatch[1]
                        : null;
                      const azList = Array.isArray(b.azimuths) && b.azimuths.length > 0
                        ? b.azimuths
                        : (b.azimuth != null ? [b.azimuth] : []);

                      return (
                        <tr key={idx} className={cellStatus(b) ? `cell-row-${cellStatus(b)}` : undefined}>
                          <td className="cell-col-pasmo">
                            <strong className="cell-pasmo-main">{b.band}</strong>
                            {/* Only a mode entered for the cell is shown; the UKE registry has none and it is not inferred from the band. */}
                            {b.mode && (
                              <span className={`cell-mode-tag mode-${b.mode.toLowerCase()}`} title={`Tryb 5G ${b.mode}`}>{b.mode}</span>
                            )}
                            {azList.length > 0 && (
                              <span className="cell-azimuth-tag" title={isPl ? 'Azymuty sektorów' : 'Sector azimuths'}>
                                {azList.map(a => `${a}°`).join(' / ')}
                              </span>
                            )}
                          </td>
                          <td className="cell-col-zastosowanie">
                            <span className="cell-pasmo-sub">
                              {meta.tag} | {b.duplex || meta.duplex} | {b.sectors ? `${b.sectors} ${isPl ? 'sekt.' : 'sect.'}` : meta.macro}
                            </span>
                          </td>
                          <td className="cell-col-details">
                            <div className="cell-permit-details">
                              <div className="cell-permit-primary">
                                <span className="cell-permit-num" title={b.permit || permitNo}>
                                  {permitNo}
                                </span>
                                {permitType && (
                                  <span className="cell-badge-type">[{permitType}]</span>
                                )}
                                {isNewPermit && (
                                  <span className="cell-badge-new-2026" title={isPl ? 'Nowy wpis / pozwolenie w rejestrze BIP UKE' : 'New BIP UKE registry entry / permit'}>
                                    ★ {wpisMatch || (isPl ? `Nowe${permitYear ? ` 20${permitYear}` : ''}` : `New${permitYear ? ` 20${permitYear}` : ''}`)}
                                  </span>
                                )}
                                {b.status && (
                                  <span className="cell-badge-status">{b.status}</span>
                                )}
                              </div>
                              {(wpisMatch || expiryDate) && (
                                <span className="cell-expiry">
                                  {wpisMatch ? `${isPl ? 'Wpis UKE:' : 'Entry:'} ${wpisMatch}` : ''}
                                  {wpisMatch && expiryDate ? ' · ' : ''}
                                  {expiryDate ? `${isPl ? 'Ważność:' : 'Expires:'} ${expiryDate}` : ''}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function DetailsPanel({
  tower,
  onClose,
  onNotice,
  onOpenCreateStation,
  onOpenTerrainProfile,
  onOpenAreaEvaluation,
  onSelectSector,
  user,
  onRequireAuth,
  onSelectTower,
  nodeLinkSuggestion,
}: Props) {
  const { t, lang } = useI18n();
  const isPl = lang === 'pl';
  const [operator, setOperator] = useState(0);
  const [reportOpen, setReportOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState<'link' | 'gps' | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [tab, setTab] = useState<'spec' | 'azimuths' | 'comments' | 'photos'>('spec');

  const pemOperator = tower.operators[operator]?.name || '';
  const [reportData, setReportData] = useState<{ towerId: string; operator: string; result: PemReportsResult | null }>(
    () => ({ towerId: tower.id, operator: pemOperator, result: cachedPemReports(tower, pemOperator) })
  );
  const reports =
    reportData.towerId === tower.id && reportData.operator === pemOperator
      ? reportData.result
      : cachedPemReports(tower, pemOperator);
  const [reportLoading, setReportLoading] = useState(() => !cachedPemReports(tower, pemOperator));
  const [reportError, setReportError] = useState('');
  const [reportRetry, setReportRetry] = useState(0);

  useEffect(() => {
    setOperator(0);
    setReportOpen(null);
    setCopied(null);
    setHistoryOpen(false);
    setNavOpen(false);
    setTab('spec');
  }, [tower.id]);

  const towerCountry = tower.country ? COUNTRIES[tower.country as CountryCode] : countryAt(tower.lat, tower.lng);
  const isPolish = (towerCountry?.code ?? 'PL') === 'PL';

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const saved = cachedPemReports(tower, pemOperator);
    setReportData({ towerId: tower.id, operator: pemOperator, result: saved });
    setReportError('');
    setReportLoading(!saved);

    const load = () =>
      loadPemReports(tower, pemOperator, reportRetry > 0)
        .then(result => {
          if (!active) return;
          setReportData({ towerId: tower.id, operator: pemOperator, result });
          if (!freshPemReports(result)) timer = setTimeout(load, 10000);
        })
        .catch(e => {
          if (active) setReportError(e.name === 'TimeoutError' ? 'SI2PEM odpowiada zbyt długo.' : e.message);
        })
        .finally(() => {
          if (active) setReportLoading(false);
        });

    // SI2PEM covers Poland only.
    if (!isPolish) setReportLoading(false);
    else if (!saved || !freshPemReports(saved) || reportRetry > 0) void load();
    else setReportLoading(false);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [tower.id, pemOperator, reportRetry]);

  useEffect(() => setReportOpen(null), [tower.id, pemOperator]);

  const summary = pemSummary(tower, pemOperator);
  const reportCount = reports?.reportCount ?? summary?.count;
  const reportPartial = reports?.partial ?? summary?.partial;
  const coordinates = `${tower.lat.toFixed(6)}, ${tower.lng.toFixed(6)}`;

  const copy = async (kind: 'link' | 'gps') => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('station', tower.id);
      await navigator.clipboard.writeText(kind === 'gps' ? coordinates : url.toString());
      setCopied(kind);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      onNotice(kind === 'gps' ? 'Nie udało się skopiować współrzędnych.' : 'Nie udało się skopiować linku.');
    }
  };

  const hasAnyBands = tower.operators.some(op => op.bands && op.bands.length > 0);
  const latestPermitYear = tower.operators
    .flatMap(op => op.bands?.map(b => {
      const m = b.permit?.match(/\/(\d{2})\b/);
      return m ? 2000 + parseInt(m[1], 10) : 0;
    }) || [])
    .reduce((max, y) => Math.max(max, y), 0);
  const azimuthSourceLabel = tower.azimuthsSource === 'si2pem'
    ? (isPl ? 'z raportu SI2PEM' : 'from SI2PEM report')
    : tower.azimuthsSource === 'verified'
    ? (isPl ? 'zweryfikowane w terenie' : 'verified on site')
    : tower.azimuthsSource === 'uke'
    ? (isPl ? 'z pozwoleń UKE' : 'from UKE permits')
    : (isPl ? 'ze zgłoszenia terenowego' : 'from field submission');
  const newPermitsCount = tower.operators
    .flatMap(op => op.bands || [])
    .filter(b => b.isNew).length;

  return (
    <aside className="details-panel station-sheet" aria-labelledby="station-sheet-title">
      <header className="station-sheet-header sh2">
        <div className="sh2-top">
          <div className="sh2-identity">
            <OperatorTile name={tower.operators[0]?.name || '?'} size={36} />
            <div className="sh2-ident-text">
              <div className="sh2-line1">
                <strong className="sh2-operator">{tower.operators.map(o => o.name).join(' · ') || (isPl ? 'Stacja' : 'Station')}</strong>
                <span className="sh2-id">
                  {tower.operators.length > 1
                    ? tower.operators.map(o => o.stationIds?.[0] || tower.stationId).filter(Boolean).join(' · ')
                    : tower.stationId || tower.operators[0]?.stationIds?.[0] || tower.id}
                </span>
                {tower.source === 'BTMAP'
                  ? <span className="sh2-status is-ok"><Check size={13} aria-hidden="true" />{isPl ? 'Potwierdzona' : 'Confirmed'}</span>
                  : <span className="sh2-status"><Database size={12} aria-hidden="true" />{t.detailsSourceUke}</span>}
                {newPermitsCount > 0 && (
                  <span className="station-sheet-new-badge" title={isPl ? `${newPermitsCount} nowych pozwoleń / wpisów w rejestrze UKE` : `${newPermitsCount} new UKE permits / registry entries`}>
                    ★ {isPl ? `${newPermitsCount} nowych` : `${newPermitsCount} new`}
                  </span>
                )}
                {tower.operators.some(o => o.name === 'Orange' || o.name === 'T-Mobile') && (
                  <span className="station-networks-badge" title="Stacja współdzielona w ramach sojuszu NetWorkS! (Orange + T-Mobile)">
                    <span className="networks-n-badge">N!</span>
                    <span className="networks-text">NetWorkS!</span>
                  </span>
                )}
              </div>
              <h2 id="station-sheet-title">{tower.address || (isPl ? 'Stacja bazowa' : 'Base station')}</h2>
            </div>
          </div>
          <div className="sh2-actions">
            <button className="icon-button" onClick={() => void copy('link')} aria-label={copied === 'link' ? t.detailsLinkCopied : t.detailsCopyLink} title={t.detailsCopyLink}>
              {copied === 'link' ? <Check size={17} /> : <Share2 size={17} />}
            </button>
            {onOpenCreateStation && (
              <button type="button" className="sh2-edit" onClick={() => onOpenCreateStation(tower)} title={isPl ? 'Zgłoś aktualizację lub edycję stacji w bazie BTMap' : 'Submit an update of the station to BTMap'}>
                {tower.source === 'BTMAP' ? <Pencil size={14} /> : <Plus size={14} />}
                <span>{tower.source === 'BTMAP' ? (isPl ? 'Edytuj' : 'Edit') : t.detailsCreateStation}</span>
              </button>
            )}
            <button className="icon-button" onClick={onClose} aria-label={t.detailsCloseAria} title={isPl ? 'Zamknij' : 'Close'}>
              <X size={19} />
            </button>
          </div>
        </div>

        <p className="sh2-sub">
          <span><MapPin size={13} aria-hidden="true" />{isPolish ? (tower.province || 'Polska') : [tower.province, towerCountry?.name[isPl ? 'pl' : 'en']].filter(Boolean).join(', ')}</span>
          {tower.mastType && <span><Building2 size={13} aria-hidden="true" />{tower.mastType}</span>}
          {tower.height != null && tower.height > 0 && <span><Ruler size={13} aria-hidden="true" />{tower.height} m</span>}
        </p>
        {tower.createdAt && (
          <p className="sh2-dates">
            {tower.source === 'BTMAP' ? (isPl ? 'Dodano do BTMap' : 'Added to BTMap') : (isPl ? 'Wpis w bazie' : 'In the database')}: {formatRelativeTime(tower.createdAt, isPl)}
          </p>
        )}

        <div className="sh2-tools">
          <div className="sh2-tool-buttons">
            {tower.source === 'BTMAP' && (
              <button type="button" onClick={() => setHistoryOpen(true)}><History size={14} />{isPl ? 'Historia zmian' : 'Change history'}</button>
            )}
            <button type="button" onClick={() => setNavOpen(true)}><Navigation size={14} />{t.detailsNavigate}</button>
            {onOpenTerrainProfile && towerCountry?.features.terrainProfile !== false && (
              <button type="button" onClick={() => onOpenTerrainProfile(tower)}><Mountain size={14} />{isPl ? 'Profil terenu' : 'Terrain profile'}</button>
            )}
            {onOpenAreaEvaluation && towerCountry?.features.areaEvaluation !== false && (
              <button type="button" onClick={() => onOpenAreaEvaluation([tower.lat, tower.lng])}><Radar size={14} />{t.detailsAudit}</button>
            )}
          </div>
          <div className="station-sheet-techs" aria-label={isPl ? 'Technologie na stacji' : 'Technologies'}>
            {towerTechs(tower).map(tech => <span key={tech}>{technologyNames[tech] || tech}</span>)}
          </div>
        </div>
        <SameLocation tower={tower} onSelect={onSelectTower} isPl={isPl} />
        <span className="sr-only" role="status">
          {copied === 'link' ? t.detailsLinkCopied : copied === 'gps' ? t.detailsGpsCopied : ''}
        </span>
      </header>

      {/* Main scrollable body: specification, azimuths, comments and photos in tabs */}
      <div className="station-sheet-scroll">
        <div className="sh2-tabs" role="tablist" aria-label={isPl ? 'Informacje o stacji' : 'Station information'}>
          {([
            ['spec', <Signal size={15} key="i" />, isPl ? 'Specyfikacja' : 'Specification', 0],
            ['azimuths', <Compass size={15} key="i" />, isPl ? 'Azymuty' : 'Azimuths', tower.azimuths?.length || 0],
            ['comments', <MessageSquare size={15} key="i" />, isPl ? 'Komentarze' : 'Comments', 0],
            ['photos', <ImageIcon size={15} key="i" />, isPl ? 'Zdjęcia' : 'Photos', 0],
          ] as const).map(([key, icon, label, count]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'is-active' : ''} onClick={() => setTab(key)}>
              {icon}<span>{label}</span>{count > 0 && <em>{count}</em>}
            </button>
          ))}
        </div>

        {tab === 'azimuths' && <AzimuthsTab tower={tower} isPl={isPl} sourceLabel={azimuthSourceLabel} onSelectSector={onSelectSector} />}
        {tab === 'comments' && (
          <StationComments key={`c:${tower.id}`} tower={tower} user={user ?? null} onRequireAuth={onRequireAuth || (() => {})} onNotice={onNotice} onOpenCreateStation={onOpenCreateStation} />
        )}
        {tab === 'photos' && (tower.source === 'BTMAP'
          ? <StationPhotos key={`g:${tower.id}`} tower={tower} user={user ?? null} onRequireAuth={onRequireAuth || (() => {})} onNotice={onNotice} variant="gallery" />
          : <p className="azimuths-empty">{isPl ? 'Zdjęcia można dodawać do stacji w bazie BTMap. Ta pochodzi z rejestru UKE: utwórz z niej stację BTMap, aby dodać zdjęcia.' : 'Photos can be added to stations in the BTMap database. This one comes from the UKE registry: create a BTMap station from it to add photos.'}</p>)}
        {tab === 'spec' && <>
        {/* Photos of a BTMap station: the main one first (UKE records take none) */}
        {tower.source === 'BTMAP' && (
          <StationPhotos key={tower.id} tower={tower} user={user ?? null} onRequireAuth={onRequireAuth || (() => {})} onNotice={onNotice} variant="hero" />
        )}
        <dl className="station-facts">
          <div>
            <dt>
              <MapPin size={16} />
              {t.detailsCoordinates}
            </dt>
            <dd className="station-gps">
              <div className="station-gps-data">
                <span className="station-gps-dd">{coordinates}</span>
                <span className="station-gps-dms" title="Format DMS (stopnie, minuty, sekundy)">{formatDms(tower.lat, tower.lng)}</span>
              </div>
              <div className="station-gps-actions">
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => setNavOpen(true)}
                  aria-label={isPl ? "Otwórz nawigację i formaty GPS" : "Open navigation & GPS formats"}
                  title={isPl ? "Nawiguj do stacji / Formaty GPS" : "Navigate to station / GPS formats"}
                >
                  <Navigation size={14} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => void copy('gps')}
                  aria-label={copied === 'gps' ? t.detailsGpsCopied : t.detailsCopyGps}
                  title={copied === 'gps' ? t.detailsGpsCopied : t.detailsCopyGps}
                >
                  {copied === 'gps' ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
            </dd>
          </div>
          <div>
            <dt>
              <Globe size={16} />
              {isPolish ? t.detailsProvince : (isPl ? 'Kraj' : 'Country')}
            </dt>
            <dd>{isPolish ? (tower.province || (isPl ? 'Brak danych' : 'No data')) : towerCountry?.name[isPl ? 'pl' : 'en']}</dd>
          </div>
          <div>
            <dt>
              <Hash size={16} />
              {t.detailsStationId}
            </dt>
            <dd>
              {tower.operators.length > 1 && tower.operators.some(o => o.stationIds?.length)
                ? tower.operators
                    .map(o => `${o.name}: ${o.stationIds?.join(', ') || '—'}`)
                    .join(' · ')
                : tower.operators[0]?.stationIds?.join(', ') || tower.stationId || tower.id}
            </dd>
          </div>
          {isPolish && <div className="station-report-fact">
            <dt>
              <Activity size={16} />
              {isPl ? 'Raporty PEM' : 'PEM Reports'}
            </dt>
            <dd>
              {tower.operators.length > 1 && (
                <div className="pem-operator-picker" aria-label="Raporty PEM według operatora">
                  {tower.operators.map((item, index) => {
                    const count = pemSummary(tower, item.name)?.count;
                    return (
                      <button
                        key={item.name}
                        className={index === operator ? 'selected' : ''}
                        onClick={() => setOperator(index)}
                        aria-pressed={index === operator}
                        aria-label={`${item.name}, ${count === undefined ? 'liczba raportów nieznana' : `${count} raportów PDF`}`}
                      >
                        <i className="operator-dot" style={{ background: operatorColor(item.name) }} />
                        <span>{item.name}</span>
                        <strong>{count ?? '—'}</strong>
                      </button>
                    );
                  })}
                </div>
              )}
              <PemReportList
                key={`${tower.id}:${pemOperator}`}
                result={reports}
                count={reportCount}
                partial={reportPartial}
                loading={reportLoading}
                error={reportError}
                onRetry={() => setReportRetry(n => n + 1)}
                onSelect={report => setReportOpen(report.id)}
              />
            </dd>
          </div>}
          {tower.height != null && tower.height > 0 && (
            <div>
              <dt>
                <Ruler size={16} />
                {t.detailsColHeight}
              </dt>
              <dd>{tower.height} m</dd>
            </div>
          )}
        </dl>

        {/* Szczegóły komórek i pasm UKE */}
        {hasAnyBands && (
          <section className="cell-details-section" aria-label="Szczegóły komórek i pasm">
            <div className="cell-details-heading">
              <Radio size={14} aria-hidden="true" />
              <span>{t.detailsBandsAndCells}</span>
            </div>
            {tower.operators.map(op => (
              <CellDetailsBlock key={op.name} op={op} onNotice={onNotice} />
            ))}
          </section>
        )}

        <NodeLinksSection
          key={`${tower.id}:${nodeLinkSuggestion?.towerId === tower.id ? nodeLinkSuggestion.nodeId : ''}`}
          tower={tower}
          user={user ?? null}
          onRequireAuth={onRequireAuth || (() => {})}
          onNotice={onNotice}
          suggestion={nodeLinkSuggestion?.towerId === tower.id ? nodeLinkSuggestion : null}
        />

        {tower.notes && (
          <section className="station-sheet-notes">
            <NotebookPen size={17} />
            <div>
              <h3>{t.detailsStationNotes}</h3>
              <p>{tower.notes}</p>
            </div>
          </section>
        )}

        <p className="station-data-note">
          <Info size={15} />
          <span>{t.detailsPermitNotice}</span>
        </p>
        </>}
      </div>

      {reportOpen && reports && (
        <PemReportsDialog
          key={`${tower.id}:${pemOperator}`}
          tower={tower}
          operator={pemOperator}
          reports={reports.reports.filter(r => r.kind === 'pdf')}
          initialReportId={reportOpen}
          onClose={() => setReportOpen(null)}
        />
      )}

      {navOpen && (
        <NavigationDialog
          tower={tower}
          onClose={() => setNavOpen(false)}
          onNotice={onNotice}
        />
      )}

      {historyOpen && (
        <StationHistoryDialog
          tower={tower}
          onClose={() => setHistoryOpen(false)}
          onOpenCreateStation={onOpenCreateStation}
          onSelectTower={onSelectTower}
        />
      )}
    </aside>
  );
}
