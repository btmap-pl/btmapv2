import { REASON_TEXT, type ReasonCode } from '../../shared/moderation';
import { say } from './i18n';

export const reasonLabel = (code: ReasonCode): string => { const [pl, en, uk] = REASON_TEXT[code]; return say(pl, en, uk); };
/** The reason of a refusal: the one picked, in the reader's language, and what was added to it. */
export const reasonOf = (code: string | null | undefined, text: string | null | undefined): string =>
  [code && Object.hasOwn(REASON_TEXT, code) ? reasonLabel(code as ReasonCode) : '', text].filter(Boolean).join('. ');

/** What the server refused, in the reader's language. */
export const modError = (e: unknown): string => {
  const { code, message } = e as { code?: string; message?: string };
  switch (code) {
    case 'decided': return say('To jest już rozpatrzone.', 'This has been decided already.', 'Це вже розглянуто.');
    case 'barred': return say('To zgłoszenie rozpatruje administrator.', 'This submission is for the administrator.', 'Цю заявку розглядає адміністратор.');
    case 'changed': return say('To zgłoszenie się zmieniło. Sprawdź je jeszcze raz.', 'This submission has changed. Check it once more.', 'Ця заявка змінилася. Перевірте її ще раз.');
    case 'dayLimit': return say('Dzisiejszy limit decyzji jest wykorzystany.', 'Today’s limit of decisions is used up.', 'Сьогоднішній ліміт рішень вичерпано.');
    case 'authorLimit': return say('Dzisiejszy limit decyzji dla tej osoby jest wykorzystany.', 'Today’s limit of decisions about this person is used up.', 'Сьогоднішній ліміт рішень щодо цієї особи вичерпано.');
    case 'late': return say('Na cofnięcie tej decyzji jest już za późno.', 'It is too late to take this decision back.', 'Скасувати це рішення вже запізно.');
    case 'gone': return say('Autor usunął to w międzyczasie.', 'Its author has removed it in the meantime.', 'Автор тим часом це видалив.');
    case 'suspended': return say('Rola moderatora jest zawieszona.', 'The moderator role is suspended.', 'Роль модератора призупинено.');
    case 'role': return say('To konto nie ma teraz takiej roli.', 'This account does not have that role now.', 'Цей обліковий запис зараз не має такої ролі.');
    case 'conditions': return say('Nie spełniasz jeszcze warunków albo prośba już czeka.', 'You do not meet the conditions yet, or your request is waiting already.', 'Ви ще не відповідаєте умовам або запит уже очікує.');
    default: return message ?? '';
  }
};
