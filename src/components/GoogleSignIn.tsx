import {useEffect,useRef,useState} from 'react';
import { say } from '../lib/i18n';
import {api} from '../lib/api';

/** Minimal typing of Google Identity Services (accounts.google.com/gsi/client). */
interface GoogleId {
  initialize(options:{client_id:string;callback:(r:{credential:string})=>void;ux_mode?:'popup';use_fedcm_for_prompt?:boolean}):void;
  renderButton(el:HTMLElement,options:Record<string,unknown>):void;
}
declare global { interface Window { google?: { accounts: { id: GoogleId } } } }

let script: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  script ??= new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = 'https://accounts.google.com/gsi/client';
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => { script = null; reject(new Error('Nie udało się wczytać logowania Google.')); };
    document.head.appendChild(el);
  });
  return script;
}

let clientId: Promise<string | null> | null = null;

/**
 * "Sign in with Google" button. Shown only when the server has a Google client ID; the ID token
 * Google returns goes to [onCredential], which sends it to /api/auth/google.
 */
export default function GoogleSignIn({onCredential,lang,theme}:{onCredential:(credential:string)=>void;lang:string;theme:'dark'|'light'}){
  const box = useRef<HTMLDivElement>(null);
  const callback = useRef(onCredential);
  callback.current = onCredential;
  const [state, setState] = useState<'loading'|'ready'|'off'|'error'>('loading');
  useEffect(() => {
    let alive = true;
    clientId ??= api<{googleClientId:string|null}>('/auth/config').then(c => c.googleClientId).catch(() => null);
    clientId.then(async id => {
      if (!alive) return;
      if (!id) { setState('off'); return; }
      await loadGis();
      if (!alive || !box.current || !window.google) return;
      window.google.accounts.id.initialize({ client_id: id, callback: r => callback.current(r.credential), ux_mode: 'popup' });
      window.google.accounts.id.renderButton(box.current, {
        type: 'standard', theme: theme === 'dark' ? 'filled_black' : 'outline', size: 'large', shape: 'pill',
        text: 'continue_with', locale: lang, width: box.current.clientWidth || 320,
      });
      setState('ready');
    }).catch(() => alive && setState('error'));
    return () => { alive = false; };
  }, [lang, theme]);
  if (state === 'off') return null;
  return <div className="google-signin">
    <div ref={box} className="google-signin-button" aria-busy={state==='loading'}/>
    {state==='error'&&<p className="form-error">{say('Nie udało się wczytać logowania Google.', 'Could not load Google sign-in.')}</p>}
    <div className="auth-divider"><span>{lang==='pl'?'albo':'or'}</span></div>
  </div>;
}
