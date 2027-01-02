export const OPERATORS = [
  { name: 'Orange', color: '#ff7900' },
  { name: 'T-Mobile', color: '#e20074' },
  { name: 'Play', color: '#6c43bf' },
  { name: 'Plus', color: '#13fb76' },
  { name: 'PKP PLK', color: '#0066cc' },
  { name: 'Inne', color: '#788992' },
] as const;

/** Operators outside Poland, kept apart so "Orange RO" never folds into the Polish Orange. */
const FOREIGN_OPERATORS = [
  { name: 'Orange RO', color: '#ff7900' },
  { name: 'Vodafone RO', color: '#e60000' },
  { name: 'Telekom RO', color: '#e20074' },
  { name: 'Digi RO', color: '#1f6fd1' },
  { name: 'Kyivstar', color: '#00a3e0' },
  { name: 'Vodafone UA', color: '#e60000' },
  { name: 'lifecell', color: '#f5b800' },
  { name: 'Vodafone EG', color: '#e60000' },
  { name: 'Orange EG', color: '#ff7900' },
  { name: 'Etisalat EG', color: '#7ab800' },
  { name: 'WE', color: '#8a4fd0' },
] as const;

export function operatorName(value: string) {
  const foreign = FOREIGN_OPERATORS.find(op => op.name.toLowerCase() === value.trim().toLowerCase());
  if (foreign) return foreign.name;
  const name = value.trim().toLocaleLowerCase('pl-PL').replace(/[\u2010-\u2015]/g, '-');
  if (/\borange\b/.test(name)) return 'Orange';
  if (/\bt[\s-]*mobile\b/.test(name)) return 'T-Mobile';
  if (/\bplay\b|\bp4\b|\bon\s*tower\s+poland\b/.test(name)) return 'Play';
  if (/\bplus\b|\bpolkomtel\b|\btowerlink\b|\baero\s*2\b/.test(name)) return 'Plus';
  if (/\bpkp\b|\bplk\b/.test(name)) return 'PKP PLK';
  return 'Inne';
}

export const operatorColor = (name: string) =>
  [...OPERATORS, ...FOREIGN_OPERATORS].find(op => op.name === operatorName(name))?.color || '#788992';
