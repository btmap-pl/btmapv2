/**
 * Rules of the moderator role, in one place: the server keeps them and the pages name the same numbers.
 * A moderator checks new things sent by other people. Everything else stays with the administrator.
 */
export const MODERATOR_RULES = {
  /** To ask for the role: points for accepted stations, cells and photos, the account's age, refused submissions. */
  points: 1000, accountDays: 30, maxRejectedShare: 0.1,
  /** After a refusal. */
  askAgainDays: 30,
  decisionsPerDay: 50, perAuthorPerDay: 10, undoMinutes: 10,
  /** Submissions of younger accounts go to the administrator. */
  authorDays: 7,
  /** How long a decision can be taken back, and a refused submission brought back. */
  restoreDays: 30,
  /** This many decisions taken back by an administrator within so many days suspend the role. */
  takenBackMax: 3, takenBackDays: 30,
  noteMin: 5, textMax: 500,
  /** Another station of the same operator this close may be the same one. */
  nearMeters: 150,
  /** Of a moderator's last ten decisions, this many about one person are worth a look. */
  sameAuthorOf10: 8,
} as const;

export type ModKind = 'station' | 'cell' | 'photo' | 'comment';
export const KIND_OF: Record<string, ModKind> = { NEW_STATION: 'station', CELL: 'cell', PHOTO: 'photo', COMMENT: 'comment' };

/** Points for an accepted submission. */
export function pointsFor(type: string, data: { photoUrl?: unknown }): number {
  return type === 'NEW_STATION' ? 10 : type === 'CELL' || type === 'NODE_LINK' ? 2 : type === 'PHOTO' ? 15 : type === 'COMMENT' ? (data.photoUrl ? 15 : 5) : 0;
}

/** Why a submission is refused: [Polish, English, Ukrainian]. */
export const REASON_TEXT = {
  place: ['Złe miejsce', 'Wrong place', 'Неправильне місце'],
  duplicate: ['Ta stacja już jest', 'The station is already there', 'Ця станція вже є'],
  cells: ['Złe numery komórek', 'Wrong cell numbers', 'Неправильні номери сот'],
  station: ['Zła stacja', 'Wrong station', 'Не та станція'],
  numbers: ['Złe numery', 'Wrong numbers', 'Неправильні номери'],
  otherStation: ['To nie ta stacja', 'This is another station', 'Це інша станція'],
  unreadable: ['Nic nie widać', 'Nothing can be seen', 'Нічого не видно'],
  people: ['Widać ludzi lub tablice', 'People or number plates are visible', 'Видно людей або номерні знаки'],
  stolen: ['Cudze zdjęcie', 'Somebody else’s photo', 'Чуже фото'],
  offensive: ['Obraźliwy', 'Offensive', 'Образливий'],
  offTopic: ['Nie na temat', 'Off topic', 'Не по темі'],
  spam: ['Spam', 'Spam', 'Спам'],
} as const satisfies Record<string, readonly [string, string, string]>;
export type ReasonCode = keyof typeof REASON_TEXT;
export const REASONS: Record<ModKind, ReasonCode[]> = {
  station: ['place', 'duplicate', 'cells', 'spam'],
  cell: ['station', 'numbers', 'spam'],
  photo: ['otherStation', 'unreadable', 'people', 'stolen', 'spam'],
  comment: ['offensive', 'offTopic', 'spam'],
};
export const isReason = (kind: ModKind, code: unknown): code is ReasonCode => (REASONS[kind] as unknown[]).includes(code);

/** One thing checked for the moderator. `ok: false` is a warning, never a decision. */
export type ModCheck =
  | { ok: boolean; code: 'number' | 'noCells' | 'cells' | 'node' | 'noPlace' | 'photoNew' }
  | { ok: boolean; code: 'registry' | 'nearest'; meters: number }
  | { ok: true; code: 'nobodyNear' }
  | { ok: true; code: 'heard'; times: number }
  | { ok: false; code: 'cell'; cell: string; error: string };

/** What a moderator gets about a submission: never an e-mail, an account id, a route or a file name. */
export interface ModItem {
  id: string;
  /** Names the contents shown; a decision about other contents is refused. */
  rev: string;
  kind: ModKind; createdAt: string;
  author: { nick: string; accepted: number; decided: number; /** As many decisions about them today as allowed. */ full: boolean };
  title: string; stationId: string; operator: string;
  lat?: number; lng?: number; mastType?: string; height?: number; notes?: string;
  cells?: Array<Record<string, unknown>>; photos?: Array<{ url: string; caption: string | null; takenAt?: string | null }>;
  text?: string;
  checks: ModCheck[];
}
export type ModAction = 'APPROVE' | 'REJECT' | 'FORWARD';
export interface ModDecision {
  id: string; kind: ModKind; action: ModAction; title: string; stationId: string; author: string;
  reason: string | null; reasonCode: ReasonCode | null; createdAt: string;
  /** Until when it can be undone by the moderator; absent when it cannot. */
  undoUntil?: string;
  takenBack?: { at: string; why: string | null };
}
/** How somebody stands against the conditions for the role. */
export interface Standing { points: number; accountDays: number; rejected: number; decided: number; meets: { points: boolean; account: boolean; rejected: boolean } }
