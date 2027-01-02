// What only this car's cards do. The tests shared with the other repo are in core.test.js.
import assert from 'node:assert/strict';
import { register as hooks } from 'node:module';
import test from 'node:test';

// The 3D model is bundled by esbuild. Here an empty one will do.
hooks(`data:text/javascript,${encodeURIComponent(`export const load = (url, context, next) => (url.endsWith('.glb')
  ? { format: 'module', source: 'export default new Uint8Array()', shortCircuit: true } : next(url, context));`)}`);
globalThis.HTMLElement = class {};
globalThis.window = {};
const defined = [];
globalThis.customElements = { get: () => undefined, define: (_, card) => defined.push(card) };
const { Reader } = await import('../src/core.js');
await import('../src/car.js');
const [{ car }] = defined;

const full = { startTime: 1767000000, displayedStartSoc: 20, displayedSoc: 100, totalChargingDurationSec: 5400, energyConsumedFromPowerGridKwh: 4.7 };
// The status tile and the list row for one charge.
function charge(session, config = { price: 0.2 }) {
  const [domain, name] = car.entities.sessions;
  const id = `${domain}.${car.prefix}_${name}`;
  const r = new Reader(car).update({ states: { [id]: { entity_id: id, state: '1', attributes: { sessions: [session] } } }, config: {} }, config);
  return { tile: car.tiles(r, r.view()).find((t) => t.icon === 'mdi:ev-station'), row: car.list(r)[0] };
}

test('a charge shows its energy and cost', () => {
  const { tile, row } = charge(full);
  assert.equal(tile.title, 'Charged 4.7 kWh');
  assert.match(tile.sub, /^20% to 100% · .+ · ≈/);
  assert.match(row[1], /^20% to 100% · 90 min$/);
  assert.equal(row[2], '4.7 kWh');
});
test('a charge with readings missing leaves them out', () => {
  for (const missing of [undefined, null]) {
    for (const key of ['energyConsumedFromPowerGridKwh', 'displayedStartSoc', 'displayedSoc', 'totalChargingDurationSec']) {
      for (const config of [{ price: 0.2 }, { price: false }]) {
        const { tile, row } = charge({ ...full, [key]: missing }, config);
        assert.doesNotMatch([tile.title, tile.sub, ...row].join(' | '), /undefined|null|NaN|Infinity/, key);
      }
    }
  }
  const { tile, row } = charge({ ...full, energyConsumedFromPowerGridKwh: undefined });
  assert.equal(tile.title, 'Charged');
  assert.doesNotMatch(tile.sub, /≈/);
  assert.deepEqual(row.slice(2), ['–', '']);
});
