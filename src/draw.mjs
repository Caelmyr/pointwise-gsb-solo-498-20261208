const orderedRules = Object.freeze({ RR: 'BB', BB: 'RR' });

export function startDraw(pack, ticket) {
  if (pack.pressed.length !== 4 || !Number.isInteger(ticket) || ticket < 0 || ticket > 11) {
    throw new RangeError('请用实装四张牌的匣和有效的 0–11 抽号。');
  }
  return { ticket, remaining: [...pack.pressed], draws: [] };
}

export function drawNext(round) {
  const step = round.draws.length;
  if (step >= 2) throw new RangeError('本轮已经实抽两次。');
  const take = step ? round.ticket % 3 : Math.floor(round.ticket / 3);
  const remaining = [...round.remaining];
  const [card] = remaining.splice(take, 1);
  return { ...round, remaining, draws: [...round.draws, { ...card, ordinal: step + 1, take }] };
}

export function drawResult(round) {
  if (round.draws.length !== 2) return 'pending';
  const [a, b] = round.draws;
  return orderedRules[a.face] === b.face ? 'hit' : 'miss';
}

export function fairTicket(getRandom) {
  let value;
  do {
    value = getRandom();
    if (!Number.isInteger(value) || value < 0 || value > 255) throw new RangeError('需要一个真实随机字节。');
  } while (value >= 252);
  return value % 12;
}
