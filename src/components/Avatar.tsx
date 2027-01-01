import { createContext, useContext, type ReactNode } from 'react';
import { say } from '../lib/i18n';

/** A user's photo, or the first letter of their nick. Only photos kept by this service are shown. */
export function Avatar({ nick, src, className = 'avatar' }: { nick: string; src?: string | null; className?: string }) {
  const photo = src?.startsWith('/api/uploads/') ? src : null;
  return <span className={`${className}${photo ? ' has-photo' : ''}`} aria-hidden="true">{photo ? <img src={photo} alt="" loading="lazy" decoding="async" /> : (nick || '?').slice(0, 1).toUpperCase()}</span>;
}

/** Opens the public profile of a user, from wherever their nick is shown. */
export const ProfileContext = createContext<(nick: string) => void>(() => {});

export function UserLink({ nick, className = '', children }: { nick: string; className?: string; children: ReactNode }) {
  const open = useContext(ProfileContext);
  return <button type="button" className={`user-link ${className}`} title={say(`Profil: ${nick}`, `Profile: ${nick}`, `Профіль: ${nick}`)} onClick={e => { e.stopPropagation(); open(nick); }}>{children}</button>;
}
