import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { releaseIn, releases } from '../shared/changelog.ts';
import { english, ukrainian } from '../shared/changelogTexts.ts';

test('every release has an English text with the same sections and items', () => {
  for (const release of releases) {
    const text = english[release.version];
    assert.ok(text, release.version);
    for (const other of [text, ukrainian[release.version]]) if (other) assert.deepEqual(other.sections.map(s => s.items.length), release.sections.map(s => s.items.length), release.version);
    assert.doesNotMatch(JSON.stringify(text), /[ąęłśżźćń]/i, release.version);
  }
  assert.ok(ukrainian[releases[0].version], 'the newest release is in Ukrainian too');
  assert.deepEqual(Object.keys(english).sort(), releases.map(r => r.version).sort());
});

test('the newest release is the version of the site', () => {
  assert.equal(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version, releases[0].version);
  assert.deepEqual(releases.filter(r => r.isLatest).map(r => r.version), [releases[0].version]);
});

test('a release is shown in the chosen language, in English where there is no Ukrainian text', () => {
  const [latest] = releases, older = releases.find(r => !ukrainian[r.version])!;
  assert.equal(releaseIn(latest, 'pl'), latest);
  assert.equal(releaseIn(latest, 'uk').title, ukrainian[latest.version].title);
  assert.equal(releaseIn(older, 'uk').title, english[older.version].title);
  assert.deepEqual(releaseIn(latest, 'en').sections.map(s => s.id), latest.sections.map(s => s.id));
});
