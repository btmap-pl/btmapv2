import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/manrope/latin-ext-400.css';
import '@fontsource/manrope/latin-ext-500.css';
import '@fontsource/manrope/latin-ext-600.css';
import '@fontsource/manrope/latin-ext-700.css';
import '@fontsource/manrope/latin-ext-800.css';
import '@fontsource/manrope/latin-400.css';
import '@fontsource/manrope/latin-500.css';
import '@fontsource/manrope/latin-600.css';
import '@fontsource/manrope/latin-700.css';
import '@fontsource/manrope/latin-800.css';
import App from './App';
import './index.css';
class ErrorBoundary extends React.Component<{children:React.ReactNode},{failed:boolean}>{
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed?<main className="fatal-error"><h1>Nie udało się otworzyć mapy</h1><p>Odśwież stronę, aby spróbować ponownie.</p><button onClick={()=>location.reload()}>Odśwież stronę</button></main>:this.props.children;}
}
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><ErrorBoundary><App/></ErrorBoundary></React.StrictMode>);

// Installable app (PWA): the service worker caches the page shell for a quick start and offline use.
// Only in production builds, so the dev server never serves stale code.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}

import './workspace.css';
import './admin.css';
import './filters.css';
import './station.css';
import './station-history.css';
import './pem-reports.css';
import './pem-plans.css';
import './changelog.css';
import './station-submission.css';
import './terrain-profile.css';
import './area-evaluation.css';
import './azimuths.css';
import './stats.css';
import './settings.css';
import './kmz.css';
