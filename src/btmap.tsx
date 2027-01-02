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
const isStaleBundle=(e:unknown)=>/dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk|MIME type/i.test(String((e as Error)?.message??e));
function reportCrash(error:unknown,component?:string){
  try{
    const body=JSON.stringify({message:String((error as Error)?.message??error),stack:String((error as Error)?.stack??''),component,url:location.pathname+location.search});
    navigator.sendBeacon?.('/api/client-errors',new Blob([body],{type:'application/json'}));
  }catch{/* reporting must never fail the page */}
}
/**
 * Last line of defence. A one-off error (e.g. a reply cut off while the server restarts) redraws the
 * app instead of leaving the error screen; only an error that repeats right away shows it. A bundle
 * missing after a new release reloads the page once. Every crash is reported to the server log.
 */
class ErrorBoundary extends React.Component<{children:React.ReactNode},{failed:boolean;showError:boolean;attempt:number;message:string}>{
  state={failed:false,showError:false,attempt:0,message:''};
  private lastCrash=0;
  static getDerivedStateFromError(error:unknown){return {failed:true,message:String((error as Error)?.message??error)};}
  componentDidCatch(error:unknown,info:React.ErrorInfo){
    reportCrash(error,info.componentStack?.slice(0,800));
    const now=Date.now();
    if(isStaleBundle(error)){
      let last=0;try{last=Number(sessionStorage.getItem('btmap.reloadAt')||0);}catch{/* private mode */}
      if(now-last>30000){try{sessionStorage.setItem('btmap.reloadAt',String(now));}catch{/* private mode */}location.reload();return;}
    }
    const repeated=now-this.lastCrash<10000;
    this.lastCrash=now;
    if(repeated)this.setState({showError:true});
    else setTimeout(()=>this.setState(s=>({failed:false,showError:false,attempt:s.attempt+1})),300);
  }
  render(){
    if(!this.state.failed)return <React.Fragment key={this.state.attempt}>{this.props.children}</React.Fragment>;
    if(!this.state.showError)return null;
    return <main className="fatal-error"><h1>Nie udało się otworzyć mapy</h1><p>Odśwież stronę, aby spróbować ponownie.</p><p className="fatal-error-detail">{this.state.message}</p><button onClick={()=>location.reload()}>Odśwież stronę</button></main>;
  }
}
window.addEventListener('unhandledrejection',e=>{if(isStaleBundle(e.reason))reportCrash(e.reason,'unhandledrejection');});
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
import './own-stations.css';
import './operator-picker.css';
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
import './photos.css';
