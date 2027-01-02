import { useEffect, useRef } from 'react';

/** What closes each open window, the newest last. */
const open: Array<() => void> = [];
const onKey = (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || !open.length) return;
  e.stopImmediatePropagation(); e.preventDefault();
  open[open.length - 1]();
};

/**
 * Escape for a window drawn over the page. It is taken before the page hears it, which would close the
 * station card underneath as well. Of several such windows the one opened last answers.
 */
export function useEscape(onEscape: () => void) {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    const answer = () => latest.current();
    if (!open.length) window.addEventListener('keydown', onKey, true);
    open.push(answer);
    return () => {
      open.splice(open.indexOf(answer), 1);
      if (!open.length) window.removeEventListener('keydown', onKey, true);
    };
  }, []);
}
