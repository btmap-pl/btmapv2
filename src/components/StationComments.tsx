import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  MessageSquare,
  Camera,
  Image as ImageIcon,
  Send,
  Trash2,
  X,
  Lock,
  Plus,
  Loader2,
  AlertCircle,
  Maximize2,
  Download,
} from 'lucide-react';
import type { Tower, Comment, User } from '../types';
import { api, post, del, formatDate } from '../lib/api';
import { useI18n, say } from '../lib/i18n';
import { PHOTO_ACCEPT, looksLikePhoto, readablePhoto } from '../lib/photo';
import { MAX_PHOTO_BYTES } from '../../shared/uploadLimits';

interface Props {
  tower: Tower;
  user: User | null;
  onRequireAuth: () => void;
  onNotice: (msg: string) => void;
  onOpenCreateStation?: (tower: Tower) => void;
}

export default function StationComments({
  tower,
  user,
  onRequireAuth,
  onNotice,
  onOpenCreateStation,
}: Props) {
  const { t, lang } = useI18n();
  const isPl = lang === 'pl';
  const isBtmap = tower.source === 'BTMAP' || tower.source === 'User';

  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [activePhoto, setActivePhoto] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Fetch comments when tower changes
  useEffect(() => {
    if (!isBtmap) {
      setComments([]);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');

    api<Comment[]>(`/towers/${encodeURIComponent(tower.id)}/comments`)
      .then(data => {
        if (active) setComments(Array.isArray(data) ? data : []);
      })
      .catch(err => {
        if (active) setError(err.message || 'Nie udało się wczytać komentarzy.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [tower.id, isBtmap]);

  // Clean up preview object url
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const original = e.target.files?.[0];
    if (!original) return;

    if (!looksLikePhoto(original)) {
      onNotice(say('Wybierz prawidłowy plik graficzny (JPEG, PNG, WEBP).', 'Select a valid image file (JPEG, PNG, WEBP).'));
      return;
    }

    setPreparing(true);
    let file: File;
    try {
      file = await readablePhoto(original);
    } catch (err) {
      if (fileInputRef.current) fileInputRef.current.value = '';
      onNotice((err as Error).message);
      return;
    } finally {
      setPreparing(false);
    }

    if (file.size > MAX_PHOTO_BYTES) {
      onNotice(say('Zdjęcie jest za duże (maksymalnie 15 MB).', 'Image is too large (maximum 15 MB).'));
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const clearPhoto = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }

    const trimmed = text.trim();
    if (!trimmed && !selectedFile) {
      onNotice(say('Wpisz treść komentarza lub wybierz zdjęcie.', 'Enter comment text or select a photo.'));
      return;
    }

    setSubmitting(true);
    try {
      let imageBase64: string | undefined;
      if (selectedFile) {
        imageBase64 = await new Promise<string>((res, rej) => {
          const reader = new FileReader();
          reader.onload = () => res(reader.result as string);
          reader.onerror = rej;
          reader.readAsDataURL(selectedFile);
        });
      }

      const newComment = await post<Comment>(`/towers/${encodeURIComponent(tower.id)}/comments`, {
        text: trimmed,
        imageBase64,
      });

      setComments(prev => [newComment, ...prev]);
      setText('');
      clearPhoto();

      onNotice(newComment.note ? (say('Komentarz czeka na akceptację administratora.', 'The comment is awaiting approval.')) :
        selectedFile
          ? (say('Opublikowano komentarz ze zdjęciem WebP! (+15 pkt)', 'Comment posted with WebP photo! (+15 pts)'))
          : (say('Opublikowano komentarz! (+5 pkt)', 'Comment posted! (+5 pts)'))
      );
    } catch (err) {
      onNotice((err as Error).message || (say('Błąd podczas dodawania komentarza.', 'Failed to post comment.')));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    const confirmMsg = say('Czy na pewno chcesz usunąć ten komentarz?', 'Are you sure you want to delete this comment?');
    if (!window.confirm(confirmMsg)) return;

    try {
      const reply = await del<{ pending?: boolean }>(`/towers/${encodeURIComponent(tower.id)}/comments/${encodeURIComponent(commentId)}`);
      // A published comment stays until an administrator approves its deletion.
      if (reply?.pending) { onNotice(say('Usunięcie czeka na akceptację administratora.', 'The deletion is awaiting approval.')); return; }
      setComments(prev => prev.filter(c => c.id !== commentId));
      onNotice(say('Komentarz został usunięty.', 'Comment has been deleted.'));
    } catch (err) {
      onNotice((err as Error).message || (say('Nie udało się usunąć komentarza.', 'Failed to delete comment.')));
    }
  };

  // 1. UKE RAW PERMIT NOTICE (Comments only available for BTMap stations)
  if (!isBtmap) {
    return (
      <section className="station-comments-section" aria-label="Komentarze stacji">
        <div className="station-comments-header">
          <div className="station-comments-title">
            <MessageSquare size={16} />
            <h3>{say('Komentarze i zdjęcia z terenu', 'Field Comments & Photos')}</h3>
          </div>
        </div>
        <div className="station-comments-uke-card">
          <div className="uke-card-icon">
            <Lock size={20} />
          </div>
          <div className="uke-card-body">
            <h4>{say('Dostępne dla stacji w bazie BTMap', 'Available for BTMap stations')}</h4>
            <p>
              {say('Ta stacja pochodzi z surowego rejestru pozwoleń UKE. Komentarze oraz zdjęcia z terenu są włączone dla stacji zweryfikowanych w bazie społecznościowej BTMap.', 'This station is from the raw UKE permits register. Field comments and photos are available for stations verified in the BTMap community database.')}
            </p>
            {onOpenCreateStation && (
              <button
                type="button"
                className="primary-button uke-card-action"
                onClick={() => onOpenCreateStation(tower)}
              >
                <Plus size={15} />
                <span>{say('Dodaj tę stację do bazy BTMap', 'Add station to BTMap')}</span>
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  // 2. BTMAP COMMUNITY STATION COMMENTS & PHOTOS
  return (
    <section className="station-comments-section" aria-label="Komentarze i zdjęcia stacji">
      <div className="station-comments-header">
        <div className="station-comments-title">
          <MessageSquare size={16} />
          <h3>{say('Komentarze i zdjęcia z terenu', 'Field Comments & Photos')}</h3>
          <span className="comments-count-pill">{comments.length}</span>
        </div>
      </div>

      {/* Add comment form or login callout */}
      {!user ? (
        <div className="comments-auth-callout">
          <p>{say('Zaloguj się, aby dodać komentarz i zdjęcia masztu z terenu.', 'Log in to add field comments and tower photos.')}</p>
          <button type="button" className="secondary-button" onClick={onRequireAuth}>
            {say('Zaloguj się', 'Log in')}
          </button>
        </div>
      ) : (
        <form className="comments-form" onSubmit={handleSubmit}>
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder={
              say('Napisz raport z terenu (stan masztu, pasma, speedtest, dojazd drogą)...', 'Write a field report (mast condition, active bands, speedtest, access)...')
            }
            rows={3}
            maxLength={2000}
            disabled={submitting}
          />

          {/* Photo attachment preview */}
          {previewUrl && (
            <div className="comment-photo-preview-wrap">
              <div className="comment-photo-preview">
                <img src={previewUrl} alt="Podgląd zdjęcia" />
                <button
                  type="button"
                  className="comment-photo-remove"
                  onClick={clearPhoto}
                  title={say('Usuń załączone zdjęcie', 'Remove photo')}
                  aria-label={say('Usuń zdjęcie', 'Remove photo')}
                >
                  <X size={14} />
                </button>
              </div>
              <div className="comment-photo-info">
                <span className="photo-name">{selectedFile?.name}</span>
                <span className="photo-size">
                  {selectedFile ? `${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB` : ''} · WebP
                </span>
              </div>
            </div>
          )}

          <div className="comments-form-footer">
            <input
              ref={fileInputRef}
              type="file"
              accept={PHOTO_ACCEPT}
              style={{ display: 'none' }}
              onChange={handleFileChange}
              disabled={submitting}
            />
            <button
              type="button"
              className={`comment-attach-btn ${selectedFile ? 'has-file' : ''}`}
              onClick={() => fileInputRef.current?.click()}
              disabled={submitting || preparing}
              title={say('Dołącz zdjęcie masztu (konwersja do WebP)', 'Attach tower photo (WebP)')}
            >
              {preparing ? <Loader2 size={15} className="spin" /> : <Camera size={15} />}
              <span>{preparing ? say('Przygotowuję zdjęcie…', 'Preparing the photo…', 'Готую фото…') : selectedFile ? (say('Zmień zdjęcie', 'Change photo')) : (say('Dodaj zdjęcie', 'Add photo'))}</span>
            </button>

            <button
              type="submit"
              className="primary-button comment-submit-btn"
              disabled={submitting || preparing || (!text.trim() && !selectedFile)}
            >
              {submitting ? (
                <>
                  <Loader2 size={15} className="spin" />
                  <span>{say('Optymalizacja WebP…', 'Processing WebP…')}</span>
                </>
              ) : (
                <>
                  <Send size={15} />
                  <span>{say('Opublikuj', 'Post')}</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* Error state */}
      {error && (
        <div className="comments-error-state" role="alert">
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      {/* Loading state */}
      {loading && (
        <div className="comments-loading-state">
          <Loader2 size={20} className="spin" />
          <span>{say('Wczytywanie komentarzy…', 'Loading comments…')}</span>
        </div>
      )}

      {/* Empty state */}
      {!loading && comments.length === 0 && (
        <div className="comments-empty-state">
          <Camera size={28} className="empty-cam-icon" />
          <p>
            {say('Brak komentarzy dla tej stacji. Bądź pierwszy i dodaj raport z terenu lub zdjęcie masztu!', 'No comments for this station yet. Be the first to add a field report or photo!')}
          </p>
        </div>
      )}

      {/* Comments list */}
      {!loading && comments.length > 0 && (
        <div className="comments-list">
          {comments.map(c => {
            const canDelete = Boolean(user && (user.nick === c.userNick || user.role === 'ADMIN'));
            const avatarInitial = (c.userNick || 'U')[0].toUpperCase();

            return (
              <article key={c.id} className="comment-card">
                <header className="comment-card-header">
                  <div className="comment-author">
                    <span className="comment-avatar">{avatarInitial}</span>
                    <strong className="comment-nick">{c.userNick}</strong>
                    <time className="comment-date" dateTime={c.createdAt}>
                      {formatDate(c.createdAt)}
                    </time>
                    {c.status === 'PENDING' && <span className="comment-pending">{say('Czeka na akceptację', 'Awaiting approval')}</span>}
                  </div>

                  {canDelete && (
                    <button
                      type="button"
                      className="comment-delete-btn"
                      onClick={() => handleDelete(c.id)}
                      title={say('Usuń komentarz', 'Delete comment')}
                      aria-label={say('Usuń komentarz', 'Delete comment')}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </header>

                {c.text && <p className="comment-text">{c.text}</p>}

                {c.photoUrl && (
                  <div className="comment-photo-card">
                    <button
                      type="button"
                      className="comment-photo-btn"
                      onClick={() => setActivePhoto(c.photoUrl || null)}
                      title={say('Kliknij, aby powiększyć zdjęcie', 'Click to enlarge photo')}
                    >
                      <img
                        src={c.photoUrl}
                        alt={`Zdjęcie dodane przez ${c.userNick}`}
                        loading="lazy"
                        className="comment-img"
                      />
                      <span className="comment-photo-badge">
                        <Maximize2 size={12} />
                        <span>WebP</span>
                      </span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Lightbox Modal for Fullscreen Photo View */}
      {activePhoto &&
        createPortal(
          <div className="photo-lightbox-overlay" onClick={() => setActivePhoto(null)}>
            <div className="photo-lightbox-content" onClick={e => e.stopPropagation()}>
              <img src={activePhoto} alt="Zdjęcie stacji bazowej" className="photo-lightbox-img" />
              <div className="photo-lightbox-actions">
                <a
                  href={activePhoto}
                  download
                  target="_blank"
                  rel="noreferrer"
                  className="photo-lightbox-btn"
                  title={say('Pobierz zdjęcie', 'Download photo')}
                >
                  <Download size={16} />
                </a>
                <button
                  type="button"
                  className="photo-lightbox-btn"
                  onClick={() => setActivePhoto(null)}
                  title={say('Zamknij', 'Close')}
                >
                  <X size={18} />
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
}
