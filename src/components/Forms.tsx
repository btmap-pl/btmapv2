import {useEffect,useState} from 'react';
import {ArrowRight,CheckCircle2,Eye,LogOut,Pencil,Radio,Send,ShieldCheck} from 'lucide-react';
import Modal from './Modal';
import GoogleSignIn from './GoogleSignIn';
import {Avatar} from './Avatar';
import {ProfileEditor} from './UserProfile';
import type {Submission,Tower,User} from '../types';
import {api,formatDate,post} from '../lib/api';
import {say,useI18n} from '../lib/i18n';
import {contentLabel} from '../lib/submissions';
import {reasonOf} from '../lib/moderation';
import {AskForRole} from './ModeratorRole';

export function AuthDialog({onClose,authenticate}:{onClose:()=>void;authenticate:(mode:'login'|'register'|'google',data:unknown)=>Promise<User>}){
  const {t,lang} = useI18n();
  const [mode,setMode]=useState<'login'|'register'>('login'),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const submit=async(e:React.FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    const data=Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError('');
    try{
      await authenticate(mode,data);
      onClose();
    }catch(e){
      setError((e as Error).message);
    }finally{
      setBusy(false);
    }
  };

  const google=async(credential:string)=>{
    setBusy(true);
    setError('');
    try{
      await authenticate('google',{credential});
      onClose();
    }catch(e){
      setError((e as Error).message);
    }finally{
      setBusy(false);
    }
  };
  const theme=document.documentElement.dataset.theme==='light'?'light':'dark';

  return <Modal title={mode==='login' ? t.authWelcomeBack : t.authJoinBtmap} onClose={onClose}>
    <p className="modal-intro">{mode==='login' ? t.authIntroLogin : t.authIntroRegister}</p>
    <GoogleSignIn onCredential={google} lang={lang} theme={theme}/>
    <form className="form-stack" onSubmit={submit}>
      {mode==='register'&&<label className="field">{t.authUsername}<input name="nick" autoComplete="nickname" minLength={2} maxLength={40} required/></label>}
      <label className="field">
        {mode==='login' ? t.authLoginOrEmail : t.authEmail}
        <input name="email" type={mode==='login'?'text':'email'} autoComplete="username" maxLength={254} required placeholder={mode==='login' ? t.authPlaceholderLogin : t.authPlaceholderEmail}/>
      </label>
      <label className="field">
        {t.authPassword}
        <input name="password" type="password" autoComplete={mode==='login'?'current-password':'new-password'} minLength={mode==='register'?10:1} maxLength={128} required/>
        {mode==='register'&&<small>{t.authMinChars}</small>}
      </label>
      {error&&<p role="alert" className="form-error">{error}</p>}
      <button className="primary-button full-width" disabled={busy}>
        {busy ? t.authWait : mode==='login' ? t.authSignIn : t.authCreateAccount}
        <ArrowRight size={17}/>
      </button>
      <button className="text-button" type="button" onClick={()=>{setMode(mode==='login'?'register':'login');setError('');}}>
        {mode==='login' ? t.authNoAccount : t.authHasAccount}
      </button>
    </form>
  </Modal>;
}

export function SubmitDialog({onClose,tower,onSuccess}:{onClose:()=>void;tower:Tower;onSuccess:()=>void}){
  const {t} = useI18n();
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState(false);
  const submit=async(e:React.FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    setError('');
    setBusy(true);
    const data=Object.fromEntries(new FormData(e.currentTarget));
    try{
      await post('/submit',{type:'REPORT',data:{...data,towerId:tower.id}});
      setDone(true);
      onSuccess();
    }catch(e){
      setError((e as Error).message);
    }finally{
      setBusy(false);
    }
  };

  return <Modal title={t.submitReportTitle} onClose={onClose}>
    {done ? (
      <div className="success-state">
        <CheckCircle2 size={38}/>
        <h3>{t.submitReportSuccess}</h3>
        <p>{t.submitReportSuccessDesc}</p>
        <button className="primary-button" onClick={onClose}>{t.close}</button>
      </div>
    ) : (
      <>
        <p className="modal-intro">{tower.address}<br/>ID: {tower.stationId || tower.id}</p>
        <form className="form-stack" onSubmit={submit}>
          <label className="field">
            {t.submitCategoryLabel}
            <select name="category" required>
              <option value="location">{t.submitCatLocation}</option>
              <option value="bands">{t.submitCatBands}</option>
              <option value="other">{t.submitCatOther}</option>
            </select>
          </label>
          <label className="field">
            {t.submitNotesLabel}
            <textarea name="notes" rows={5} minLength={10} maxLength={2000} required placeholder={t.submitNotesPlaceholder}/>
          </label>
          <p className="muted report-hint">{t.submitModerationHint}</p>
          {error&&<p className="form-error" role="alert">{error}</p>}
          <button className="primary-button full-width" disabled={busy}>
            <Send size={16}/>
            {busy ? t.submitSending : t.submitSendButton}
          </button>
        </form>
      </>
    )}
  </Modal>;
}

export function ProfileDialog({user,onUserChange,onShowPublic,onClose,onLogout,onAdmin}:{user:User;onUserChange:(user:User)=>void;onShowPublic:()=>void;onClose:()=>void;onLogout:()=>Promise<void>;onAdmin:()=>void}){
  const {t} = useI18n();
  const [editing,setEditing]=useState(false);
  const [items,setItems]=useState<Submission[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  useEffect(()=>{
    api<Submission[]>('/my/submissions').then(setItems).catch(e=>setError(e.message)).finally(()=>setLoading(false));
  },[]);

  if(editing)return <Modal key="edit" title={say('Edytuj profil','Edit profile','Редагувати профіль')} onClose={onClose}><ProfileEditor user={user} onUserChange={onUserChange} onBack={()=>setEditing(false)}/></Modal>;

  return <Modal key="account" title={t.profileTitle} onClose={onClose}>
    <div className="profile-identity">
      <Avatar nick={user.nick} src={user.avatarPending??user.avatar} className="avatar large"/>
      <div>
        <h3>{user.nick}</h3>
        <p>{user.email}</p>
      </div>
    </div>
    <div className="up-own up-own-actions">
      <button className="secondary-button" onClick={()=>setEditing(true)}><Pencil size={16}/>{say('Edytuj profil','Edit profile','Редагувати')}</button>
      <button className="secondary-button" onClick={onShowPublic}><Eye size={16}/>{say('Zobacz profil','View profile','Переглянути')}</button>
    </div>
    <h3>{t.profileSubmissions}</h3>
    {error&&<p className="form-error">{error}</p>}
    {loading ? (
      <p className="muted">{t.profileLoading}</p>
    ) : items.length ? (
      <div className="submission-list">
        {items.map(i=><div key={i.id}>
          <Radio size={17}/>
          <span>
            <strong>{i.type==='REPORT' ? t.profileReportItem : i.type==='NEW_STATION' ? t.profileNewStationItem : i.type==='NODE_LINK' ? 'Przypisanie gNB/eNB' : i.type==='CELL' ? say('Komórka z logu','Cell from a log','Сота з логу') : contentLabel(i.type) ?? t.profileOlderItem}</strong>
            <small>{i.title?`${i.title} · `:''}{formatDate(i.createdAt)}</small>
            {i.reason&&<small className="submission-reason">{say('Powód','Reason','Причина')}: {i.reasonCode?reasonOf(i.reasonCode,i.reasonText):i.reason}</small>}
          </span>
          <span className={`status-tag ${i.status.toLowerCase()}`}>
            {i.status==='PENDING' ? t.profileStatusPending : i.status==='APPROVED' ? t.profileStatusApproved : t.profileStatusRejected}
          </span>
        </div>)}
      </div>
    ) : (
      <p className="muted">{t.profileNoSubmissions}</p>
    )}
    {user.role==='USER'&&<AskForRole/>}
    {(user.role==='ADMIN'||user.role==='MODERATOR')&&<button className="secondary-button full-width" onClick={onAdmin}><ShieldCheck size={16}/>{user.role==='ADMIN'?say('Panel administratora','Admin panel','Панель адміністратора'):say('Panel moderatora','Moderator panel','Панель модератора')}</button>}
    <button className="text-button logout-button" onClick={()=>onLogout().catch(e=>setError(e.message))}><LogOut size={16}/>{t.profileLogout}</button>
  </Modal>;
}
