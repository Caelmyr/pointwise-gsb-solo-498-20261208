import { drawNext, startDraw } from './draw.mjs';
import { passNext, startGate } from './gate.mjs';
import { readLimits, replayPress } from './press.mjs';

const encode = value => JSON.stringify(value);

export function saveSession(pack, limits, round, logs, selected) {
  return { format: 'twin-draw-v1', pack, limits: readLimits(limits), round, logs, selected };
}

export function restoreSession(data) {
  if (data?.format !== 'twin-draw-v1' || !Array.isArray(data.pack?.pressed) || !Array.isArray(data.logs) || data.logs.length > 3) {
    throw new Error('这是不同工作台或缺页的班档。');
  }
  const pack = replayPress(data.pack.origin, data.pack.lot, data.pack.pressed.map(card => card.key));
  if (encode(pack) !== encode(data.pack)) throw new Error('封匣原牌号或实槽已改。');
  const limits = readLimits(data.limits);
  let round = null;
  if (data.round !== null) {
    if (!Array.isArray(data.round?.draws) || data.round.draws.length > 2) throw new Error('实际抽记录不齐。');
    round = startDraw(pack, data.round.ticket);
    for (const _ of data.round.draws) round = drawNext(round);
    if (encode(round) !== encode(data.round)) throw new Error('实际抽牌顺序或余牌已改。');
  }
  const keys = new Set();
  const logs = data.logs.map(raw => {
    if (!Array.isArray(raw?.rows) || raw.rows.length > 4 || keys.has(raw.key)) throw new Error('同一验门或实读页重复。');
    keys.add(raw.key);
    let run = startGate(pack, raw.key);
    for (const _ of raw.rows) run = passNext(pack, run);
    if (encode(run) !== encode(raw)) throw new Error('实封、实际验门或当张原读与存档不符。');
    return run;
  });
  if (data.selected !== null && !keys.has(data.selected)) throw new Error('存档指向未有记录的验门。');
  return { pack, limits, round, logs, selected: data.selected };
}
