import {useEffect,useRef} from 'react';
import {X} from 'lucide-react';
import {say} from '../lib/i18n';
export default function Modal({title,onClose,children,wide=false}:{title:string;onClose:()=>void;children:React.ReactNode;wide?:boolean}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const dialog=ref.current!;dialog.showModal();return()=>dialog.close();},[]);
  return <dialog ref={ref} className={`modal ${wide?'modal-wide':''}`} onCancel={event=>{event.preventDefault();onClose();}} onKeyDown={event=>{/* Escape closes this window only, not the one under it. */if(event.key==='Escape')event.stopPropagation();}} onClick={event=>{if(event.target===event.currentTarget){const box=event.currentTarget.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)onClose();}}} aria-labelledby="modal-title"><div className="modal-heading"><h2 id="modal-title">{title}</h2><button className="icon-button" aria-label={say('Zamknij okno','Close the window','Закрити вікно')} onClick={onClose}><X size={20}/></button></div>{children}</dialog>;
}
