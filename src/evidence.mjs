export function marginal(pack) {
  return Array.from({ length: 2 }, (_, index) => ({
    red: pack.pressed.filter(card => card.face[index] === 'R').length,
    blue: pack.pressed.filter(card => card.face[index] === 'B').length,
  }));
}

export function sealPack(pack) {
  if (pack.pressed.length !== 4) throw new RangeError('四个原槽实压满后才能封匣。');
  const keys = pack.pressed.map(c => c.key);
  const text = [pack.origin, pack.lot, ...keys].join('|');
  let sum = 2166136261;
  for (const char of text) sum = Math.imul(sum ^ char.charCodeAt(0), 16777619);
  return { seal: `TW-${(sum >>> 0).toString(16).padStart(8, '0').toUpperCase()}`, origin: pack.origin, lot: pack.lot, keys };
}

export function csv(fields, rows) {
  return `${[fields, ...rows].map(row => row.map(value => value ?? '').join(',')).join('\n')}\n`;
}

export function packCsv(pack) {
  return csv(['origin', 'lot', 'slot', 'card_id', 'left', 'right', 'cost', 'total'], pack.pressed.map(card => [
    pack.origin, pack.lot, card.slot, card.key, ...card.face, card.cost, card.costAfter,
  ]));
}

export function drawCsv(pack, round) {
  return csv(['source_seal', 'ticket', 'ordinal', 'original_slot', 'card_id', 'left', 'right', 'reindexed_slot'],
    round.draws.map(entry => [sealPack(pack).seal, round.ticket, entry.ordinal, entry.slot, entry.key, ...entry.face, entry.take + 1]));
}
