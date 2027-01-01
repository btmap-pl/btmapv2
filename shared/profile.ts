/** What a user may show about themselves, checked the same way in the form and on the server. */

export const NICK_MIN = 2, NICK_MAX = 40;
/** Names that data without a human author goes by. */
const SYSTEM_NAMES = ['btmap', 'uke', 'system', 'import kml', 'autosync bip uke'];

/** The nick as it is kept, or null when it cannot be one: letters of any alphabet, digits, spaces and . _ - ' */
export function cleanNick(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const nick = value.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (nick.length < NICK_MIN || nick.length > NICK_MAX) return null;
  if (!/^[\p{L}\p{M}\p{N} ._'’-]+$/u.test(nick) || !/[\p{L}\p{N}]/u.test(nick)) return null;
  return SYSTEM_NAMES.includes(nick.toLowerCase()) ? null : nick;
}

export interface SocialNetwork { id: string; label: string; home: string; hosts: string[]; /** Before a bare nick. */ at: '' | '@' }
export const SOCIAL_NETWORKS: SocialNetwork[] = [
  { id: 'youtube', label: 'YouTube', home: 'www.youtube.com', hosts: ['youtube.com'], at: '@' },
  { id: 'tiktok', label: 'TikTok', home: 'www.tiktok.com', hosts: ['tiktok.com'], at: '@' },
  { id: 'instagram', label: 'Instagram', home: 'www.instagram.com', hosts: ['instagram.com'], at: '' },
  { id: 'facebook', label: 'Facebook', home: 'www.facebook.com', hosts: ['facebook.com', 'fb.com'], at: '' },
  { id: 'telegram', label: 'Telegram', home: 't.me', hosts: ['t.me', 'telegram.me'], at: '' },
  { id: 'x', label: 'X', home: 'x.com', hosts: ['x.com', 'twitter.com'], at: '' },
  { id: 'github', label: 'GitHub', home: 'github.com', hosts: ['github.com'], at: '' },
];

/**
 * A nick or a link typed for a network as a link to that network, '' when empty, null when it is
 * neither. The address is always built here, so a profile can never lead to any other site.
 */
export function socialLink(id: string, value: unknown): string | null {
  const network = SOCIAL_NETWORKS.find(n => n.id === id);
  if (!network || typeof value !== 'string') return null;
  const typed = value.trim();
  if (!typed) return '';
  if (typed.length > 200) return null;
  const nick = typed.replace(/^@/, '');
  if (!typed.includes('/')) {
    return /^[\p{L}\p{N}_][\p{L}\p{N}._-]{0,59}$/u.test(nick) ? `https://${network.home}/${network.at}${nick}` : null;
  }
  const link = /^(?:https?:\/\/)?(?:www\.|m\.|mobile\.)?([a-z]+\.[a-z]+)\/(.+)$/i.exec(typed);
  if (!link || !network.hosts.includes(link[1].toLowerCase())) return null;
  // A Facebook profile without a name of its own is known by its number.
  const numbered = network.id === 'facebook' ? /^profile\.php\?(?:.*&)?id=(\d{3,20})(?:&|$)/.exec(link[2]) : null;
  if (numbered) return `https://${network.home}/profile.php?id=${numbered[1]}`;
  const path = link[2].replace(/[?#].*$/, '').replace(/\/+$/, '');
  return /^@?[\p{L}\p{N}_%][\p{L}\p{N}._%-]{0,79}(\/@?[\p{L}\p{N}_%][\p{L}\p{N}._%-]{0,79}){0,2}$/u.test(path) ? `https://${network.home}/${path}` : null;
}

/** The link the short way it is shown: "@nick", or the path of a longer address. */
export const socialName = (link: string) => link.replace(/^https:\/\/[^/]+\//, '').replace(/^profile\.php\?id=/, '');

/** Countries and territories by ISO 3166-1 code; their names come from the browser, in the user's language. */
export const COUNTRY_CODES = ('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ '
  + 'DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ '
  + 'LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW '
  + 'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW').split(' ');

/** Longer side of a profile photo, in pixels: sharp on a phone at the largest size it is shown in. */
export const AVATAR_SIDE = 256;
