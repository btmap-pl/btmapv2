import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../server/database.ts';
import { getTowers } from '../server/query.ts';
import { fitsFilters } from '../shared/stationFilter.ts';

test('stations still to be confirmed are filtered like those of the database', () => {
  const db = openDatabase(':memory:');
  try {
    const cell = (tech: string, band: string, mode?: string) => ({ tech, band, ...(mode ? { mode } : {}) });
    const stations = [
      [{ name: 'Kyivstar', bands: [cell('LTE', '1800 (b3)'), cell('LTE', '900 (b8)')] }],
      [{ name: 'Vodafone UA', bands: [cell('LTE', '2600 (b7)'), cell('NR', '3500 (n78)', 'NSA')] }, { name: 'lifecell', bands: [cell('UMTS', '2100 (b1)')] }],
      [{ name: 'lifecell', bands: [cell('5G', '700 (n28)', 'SA'), cell('GSM', '900')] }],
      [{ name: 'Hutnictwo', bands: [cell('LTE', '1800')] }],
      [{ name: 'Kyivstar', bands: [] }],
      [],
    ];
    const put = db.prepare("INSERT INTO towers(id,stationId,address,province,lat,lng,operators,source,status,createdAt,country) VALUES(?,?,'x','',49,31,?,'BTMAP','APPROVED','2026-12-12','UA')");
    stations.forEach((s, i) => put.run(`t${i}`, `s${i}`, JSON.stringify(s)));
    let compared = 0, some = 0;
    for (const operators of [[], ['Kyivstar'], ['lifecell'], ['Inne'], ['Inne', 'Vodafone UA']])
      for (const techs of [[], ['LTE'], ['5G'], ['UMTS', 'GSM']])
        for (const bands of [[], ['1800'], ['900', '2100'], ['3500']])
          for (const modes5g of [[], ['SA'], ['NSA', 'SA']]) {
            const filters = { operators, techs, bands, modes5g };
            const fromServer = getTowers(db, { operators: operators.join(','), techs: techs.join(','), bands: bands.join(','), modes5g: modes5g.join(','), limit: '100' }).items.map(t => String(t.id)).sort();
            assert.deepEqual(stations.flatMap((s, i) => (fitsFilters(s, filters) ? [`t${i}`] : [])), fromServer, JSON.stringify(filters));
            compared++; if (fromServer.length) some++;
          }
    assert.ok(compared === 240 && some > 60, `${some} of ${compared}`);
    assert.equal(fitsFilters(stations[0], { operators: [], techs: [], bands: [], source: 'UKE' }), false);
    assert.equal(fitsFilters(stations[0], { operators: [], techs: [], bands: [], source: 'BTMAP' }), true);
  } finally { db.close(); }
});
