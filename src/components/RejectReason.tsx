import {useState} from 'react';
import {X} from 'lucide-react';
import {say} from '../lib/i18n';

/** Refusing a submission: the reason is optional, and its author reads it among their submissions. */
export function RejectReason({busy,onCancel,onReject}:{busy:boolean;onCancel:()=>void;onReject:(reason:string)=>void}){
  const [reason,setReason]=useState('');
  return <form className="reject-reason" onSubmit={e=>{e.preventDefault();onReject(reason.trim());}}>
    <label>
      <span>{say('Powód odrzucenia','Reason for rejecting','Причина відхилення')}</span>
      <textarea autoFocus rows={3} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} placeholder={say('Na przykład: zły adres, stacja stoi po drugiej stronie ulicy','For example: wrong address, the station is across the street','Наприклад: неправильна адреса, станція по інший бік вулиці')}/>
    </label>
    <p className="muted">{say('Autor zobaczy go w swoim profilu. Możesz zostawić puste.','The author will see it in their profile. You can leave it empty.','Автор побачить її у своєму профілі. Можна залишити порожнім.')}</p>
    <div className="moderation-actions">
      <button type="button" className="secondary-button" disabled={busy} onClick={onCancel}>{say('Anuluj','Cancel','Скасувати')}</button>
      <button className="primary-button" disabled={busy}><X size={16}/>{busy?say('Zapisuję…','Saving…','Зберігаю…'):say('Odrzuć zgłoszenie','Reject submission','Відхилити заявку')}</button>
    </div>
  </form>;
}
