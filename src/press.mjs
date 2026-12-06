import { cards, limitsDefault, origins } from './cards.mjs';

export function readLimits(value) {
  if (!value || !Number.isInteger(value.cost) || value.cost < 0 || value.cost > 10 ||
      !Number.isInteger(value.quota) || value.quota < 0 || value.quota > 12 || !Array.isArray(value.denied) ||
      value.denied.some(key => !Object.hasOwn(cards, key)) || new Set(value.denied).size !== value.denied.length) {
    throw new RangeError('价限须为 0–10，抽中下限为十二对中的 0–12，停用牌必须来自实物架。');
  }
  return { cost: value.cost, quota: value.quota, denied: [...value.denied] };
}

export function emptyPack(origin, lot) {
  if (!Object.hasOwn(origins, origin) || typeof lot !== 'string' || !/^[A-Z0-9]{3,22}$/.test(lot)) {
    throw new RangeError('请使用登记过的牌匣和批次号。');
  }
  return { origin, lot, pressed: [], cost: 0 };
}

export function addCard(pack, key, constraints = limitsDefault) {
  if (!Object.hasOwn(cards, key)) throw new RangeError('牌架上没有这张原牌。');
  if (pack.pressed.length >= 4) throw new RangeError('四个实槽已装满。');
  if (pack.pressed.some(slot => slot.key === key)) throw new RangeError('这一原牌号已经在匣里。');
  const limit = readLimits(constraints);
  const card = cards[key];
  if (limit.denied.includes(key)) throw new RangeError('这一原牌本班停用。');
  const cost = pack.cost + card.cost;
  if (cost > limit.cost) throw new RangeError('加这张牌会超出本班总价。');
  const slot = { slot: pack.pressed.length + 1, key, face: card.face, cost: card.cost, costAfter: cost };
  return { ...pack, pressed: [...pack.pressed, slot], cost };
}

export function replayPress(origin, lot, keys) {
  if (!Array.isArray(keys) || keys.length > 4) throw new RangeError('牌匣实录最多四张。');
  return keys.reduce((pack, key) => addCard(pack, key), emptyPack(origin, lot));
}
