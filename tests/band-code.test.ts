import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandCode } from '../shared/radioBands.ts';

test('a cell is labelled with the code of its band', () => {
  // As entered in the form, by the channel, and by the frequency alone (UKE registry).
  assert.equal(bandCode('LTE', '1800 (b3)'), 'B3');
  assert.equal(bandCode('LTE', 'b28'), 'B28');
  assert.equal(bandCode('5G', '3500 (n78)'), 'n78');
  assert.equal(bandCode('5G', 'n41'), 'n41');
  assert.equal(bandCode('LTE', '', 3000), 'B7');
  assert.equal(bandCode('LTE', '2600', 37900), 'B38');
  assert.equal(bandCode('LTE', '800'), 'B20');
  assert.equal(bandCode('5G', '3600'), 'n78');
  // No code is made up, and 2G and 3G have none on the map.
  assert.equal(bandCode('LTE', '450'), null);
  assert.equal(bandCode('LTE', null), null);
  assert.equal(bandCode('UMTS', '2100 (b1)', 10700), null);
  assert.equal(bandCode('GSM', '900', 62), null);
});
