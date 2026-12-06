import { gates } from './cards.mjs';
import { csv, sealPack } from './evidence.mjs';

export function startGate(pack, key) {
  if (!Object.hasOwn(gates, key)) throw new RangeError('请用实际登记的验门。');
  return { key, source: sealPack(pack), rows: [] };
}

export function passNext(pack, run) {
  if (sealPack(pack).seal !== run.source.seal) throw new Error('实封匣与本门记录不是同一件。');
  const index = run.rows.length;
  if (index >= pack.pressed.length) throw new RangeError('本门已走完四个实槽。');
  const fixture = gates[run.key];
  const tile = pack.pressed[index];
  const [left, right] = [...tile.face];
  const visible = index !== fixture.maskedIndex;
  const open = visible ? (fixture.kind === 'together' ? left === 'R' && right === 'R' : left !== right) : null;
  const row = { slot: tile.slot, id: tile.key, left, right: visible ? right : null, open };
  return { ...run, rows: [...run.rows, row] };
}

export function legacy(run) {
  if (run.rows.length !== 4 || run.rows.some(row => row.right === null)) return { status: 'pending', sixteenths: null };
  const left = run.rows.filter(row => row.left === 'R').length;
  const right = run.rows.filter(row => row.right === 'R').length;
  const numerator = gates[run.key].kind === 'together' ? left * right : left * (4 - right) + (4 - left) * right;
  return { status: numerator >= 4 ? 'accept' : 'reject', sixteenths: numerator };
}

export function gateCsv(run) {
  const old = legacy(run);
  return csv(['source_seal', 'gate_serial', 'real_slot', 'card_id', 'left_read', 'right_read', 'gate_open', 'legacy_sixteenths', 'legacy'],
    run.rows.map(row => [run.source.seal, gates[run.key].serial, row.slot, row.id, row.left, row.right, row.open, old.sixteenths, old.status]));
}
