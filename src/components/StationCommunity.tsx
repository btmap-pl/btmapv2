import { useState } from 'react';
import { Camera, MessageSquare } from 'lucide-react';
import type { Tower, User } from '../types';
import { useI18n } from '../lib/i18n';
import StationComments from './StationComments';
import StationPhotos from './StationPhotos';

interface Props {
  tower: Tower;
  user: User | null;
  onRequireAuth: () => void;
  onNotice: (msg: string) => void;
  onOpenCreateStation?: (tower: Tower) => void;
}

/** Photos and comments of a BTMap station, each in its own tab. UKE records take neither. */
export default function StationCommunity({ tower, user, onRequireAuth, onNotice, onOpenCreateStation }: Props) {
  const { lang } = useI18n();
  const isPl = lang === 'pl';
  const [tab, setTab] = useState<'photos' | 'comments'>('photos');
  const isBtmap = tower.source === 'BTMAP' || tower.source === 'User';
  // Raw UKE permits: the comments section explains that only BTMap stations take photos and comments.
  if (!isBtmap) return <StationComments tower={tower} user={user} onRequireAuth={onRequireAuth} onNotice={onNotice} onOpenCreateStation={onOpenCreateStation} />;
  const tabs = [
    { key: 'photos' as const, label: isPl ? 'Zdjęcia' : 'Photos', icon: <Camera size={16} /> },
    { key: 'comments' as const, label: isPl ? 'Komentarze' : 'Comments', icon: <MessageSquare size={16} /> },
  ];
  return (
    <section className="station-community">
      <div className="station-community-tabs" role="tablist" aria-label={isPl ? 'Społeczność' : 'Community'}>
        {tabs.map(t => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'is-active' : ''} onClick={() => setTab(t.key)}>
            {t.icon}{t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="station-community-panel">
        {tab === 'photos'
          ? <StationPhotos key={`g:${tower.id}`} tower={tower} user={user} onRequireAuth={onRequireAuth} onNotice={onNotice} variant="gallery" />
          : <StationComments tower={tower} user={user} onRequireAuth={onRequireAuth} onNotice={onNotice} onOpenCreateStation={onOpenCreateStation} />}
      </div>
    </section>
  );
}
