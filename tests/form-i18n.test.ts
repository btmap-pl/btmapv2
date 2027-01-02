import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setFormLang, tf } from '../src/lib/formI18n.ts';

test('no text of the station form skips the translation', () => {
  const source = readFileSync(new URL('../src/components/StationSubmissionDialog.tsx', import.meta.url), 'utf8');
  setFormLang('en');
  // On narrow screens the names of the cell fields come from data-label.
  for (const [, attribute, value] of source.matchAll(/\b(data-label|title|placeholder|aria-label)="([^"]+)"/g)) {
    assert.ok(tf(value) === value && !/[ąćęłńóśźż]/i.test(value), `${attribute}="${value}" is always Polish`);
  }
  for (const [, pl] of source.matchAll(/data-label=\{tf\('([^']+)'\)\}/g)) assert.notEqual(tf(pl), pl, `${pl} has no translation`);
  // Text written straight into the page, outside tf() and tr().
  const bare = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\bt(?:f|r|p|msg)\((?:[^()]|\([^()]*\))*\)/g, '');
  assert.deepEqual(bare.match(/>[^<>\n]*[ąćęłńóśźż][^<>\n]*</gi) ?? [], []);
  setFormLang('pl');
});
