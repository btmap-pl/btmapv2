import {say} from './i18n';

/** Comments and photos waiting for a decision (server/content.ts), as the queue and their authors see them. */
const CONTENT:Record<string,()=>string>={
  COMMENT:()=>say('Nowy komentarz','New comment','Новий коментар'),
  PHOTO:()=>say('Nowe zdjęcie','New photo','Нове фото'),
  PHOTO_EDIT:()=>say('Zmiana opisu zdjęcia','Photo caption change','Зміна опису фото'),
  PHOTO_MAIN:()=>say('Zmiana zdjęcia głównego','Main photo change','Зміна головного фото'),
  PHOTO_DELETE:()=>say('Usunięcie zdjęcia','Photo deletion','Видалення фото'),
  AVATAR:()=>say('Zdjęcie profilowe','Profile photo','Фото профілю'),
  COMMENT_DELETE:()=>say('Usunięcie komentarza','Comment deletion','Видалення коментаря'),
};
export const contentLabel=(type:string)=>CONTENT[type]?.();
