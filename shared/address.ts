/**
 * Town and street from a station address: "Warszawa, ul. Prosta 5" (UKE), or with a Romanian
 * county code first as NetMonster users write it ("MM ,Baia Mare ,Str. Culturii").
 */
export function splitAddress(value: string): { city: string; street: string } {
  const parts = value.split(',').map(p => p.trim()).filter(Boolean);
  if (parts.length > 1 && /^[A-Z]{1,2}$/.test(parts[0])) parts.shift();
  return { city: parts[0] || '', street: parts.slice(1).join(', ') };
}
