// 蒙右窗抢报 —— 纯逻辑引擎（无 DOM 依赖，可被 node:test 与页面共用）。
// 复用原项目的装牌（press）、不放回双抽（draw）与封匣包号（evidence）模块，
// 因此新局里的 R0/R1/X0/B0 是“依槽实装”的同一批原牌，抽号规则与普通双抽完全一致。
import { sealPack } from './evidence.mjs';
import { drawNext, startDraw } from './draw.mjs';
import { replayPress } from './press.mjs';

export const BLIND_FORMAT = 'twin-blind-v1';
export const BLIND_VERSION = 1;

// 题目指定：先实际依槽装 R0、R1、X0、B0（槽 1→4）。
export const STANDARD_KEYS = Object.freeze(['R0', 'R1', 'X0', 'B0']);
export const RUSH_COST = 1;
export const RUSH_SCORE = 3;
export const STEADY_SCORE = 1;
export const DEFAULT_CHIPS = 3;

export const GOALS = Object.freeze({
  guarantee1: { id: 'guarantee1', name: '目标一 · 本轮最坏至少 1 分' },
  chase3: { id: 'chase3', name: '目标二 · 尽量争 3 分（最坏 0）' },
});

const HEX = '0123456789ABCDEF';

export function freshLot() {
  const bytes = new Uint8Array(8);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function randomSuffix(len = 6) {
  const bytes = new Uint8Array(len);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < len; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map(b => HEX[b % 16]).join('');
}

// 与 evidence.sealPack 相同的 FNV-1a 风格封章，前缀区分“实报封章”。
export function fnvSeal(prefix, parts) {
  const text = [prefix, ...parts].join('|');
  let sum = 2166136261;
  for (const char of text) sum = Math.imul(sum ^ char.charCodeAt(0), 16777619);
  return `${prefix}-${(sum >>> 0).toString(16).padStart(8, '0').toUpperCase()}`;
}

const isMs = value => Number.isFinite(value) && value >= 0;

function cloneRound(round) {
  return JSON.parse(JSON.stringify(round));
}

/**
 * 开一张蒙局牌桌：通过真实装牌流程把四个原牌依槽压入实匣并封出包号。
 * 返回的 session 是可序列化的普通数据。
 */
export function createSession(options = {}) {
  const chipsInitial = options.chipsInitial ?? DEFAULT_CHIPS;
  if (!Number.isInteger(chipsInitial) || chipsInitial < 0 || chipsInitial > 99) {
    throw new RangeError('牌筹初始数须为 0–99 的整数。');
  }
  const goal = GOALS[options.goal] ? options.goal : 'guarantee1';
  const lot = options.lot ?? freshLot();
  const origin = options.origin ?? 'aligned';
  const keys = options.keys ? [...options.keys] : [...STANDARD_KEYS];
  if (keys.length !== 4 || new Set(keys).size !== 4) {
    throw new RangeError('蒙局须依槽实装四张互不相同的原牌。');
  }
  // 走原装牌路径：逐张 addCard（含原牌价、总价限、槽位与 costAfter）。
  const pack = replayPress(origin, lot, keys);
  const packSeal = sealPack(pack).seal;
  const now = options.now ?? Date.now();
  return {
    format: BLIND_FORMAT,
    version: BLIND_VERSION,
    lot,
    origin,
    pack,
    packSeal,
    chipsInitial,
    chips: chipsInitial,
    goal,
    rounds: [],
    activeId: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function activeRound(session) {
  if (!session || !Array.isArray(session.rounds)) return null;
  return session.rounds.find(round => round.id === session.activeId) ?? session.rounds.at(-1) ?? null;
}

function touch(session, patch = {}) {
  return { ...session, ...patch, updatedAt: Date.now() };
}

function replaceRound(session, round) {
  const rounds = session.rounds.map(one => (one.id === round.id ? round : one));
  return { ...session, rounds, activeId: round.id, updatedAt: Date.now() };
}

/**
 * 主持人用复演抽号（或随机抽号）开新一抽局，并“实际”抽出第一张：
 * 第一张两窗全亮（其牌号也随全亮公开）。
 */
export function startRound(session, payload = {}, now = Date.now()) {
  if (session?.format !== BLIND_FORMAT) throw new Error('这不是蒙右窗抢报的牌桌档。');
  const ticket = payload.ticket;
  if (!Number.isInteger(ticket) || ticket < 0 || ticket > 11) {
    throw new RangeError('复演抽号须为 0–11 的整数。');
  }
  const goal = GOALS[payload.goal] ? payload.goal : (GOALS[session.goal] ? session.goal : 'guarantee1');
  const draw = drawNext(startDraw(session.pack, ticket)); // 第一张实抽
  const id = `BR-${randomSuffix(6)}`;
  const round = {
    id,
    seq: session.rounds.length + 1,
    packSeal: session.packSeal,
    goal,
    ticket,                 // 私档：揭窗前绝不由玩家视图渲染
    ticketSource: payload.source === 'random' ? 'random' : 'host',
    draw,                   // 私档：draw.draws[1] 尚不存在；第二张抽后其 key/right 仍属私档
    stage: 'first',         // first -> decide -> locked -> scored
    decision: null,
    revealed: false,
    revealAt: null,
    score: null,
    raceRead: null,
    createdAt: now,
  };
  const next = touch(session, { goal });
  return replaceRound({ ...next, rounds: [...next.rounds, round] }, round);
}

/** 从实匣不放回抽第二张；玩家侧只得到其左窗。 */
export function drawSecond(session, roundId = session?.activeId, now = Date.now()) {
  const round = session.rounds.find(one => one.id === roundId);
  if (!round) throw new Error('没有这一抽局。');
  if (round.stage !== 'first' || round.draw.draws.length !== 1) {
    throw new RangeError('第二张只能在第一张已实抽后抽取一次。');
  }
  const draw = drawNext(round.draw); // 原双抽引擎保证不放回
  return replaceRound(session, { ...round, draw, stage: 'decide' });
}

/** 公开观测：只含玩家在当前阶段允许看见的内容。 */
export function publicEvidence(round) {
  const draws = round?.draw?.draws ?? [];
  const first = draws[0]
    ? { key: draws[0].key, left: draws[0].face[0], right: draws[0].face[1], face: [...draws[0].face] }
    : null;
  const secondLeft = draws[1] ? draws[1].face[0] : null; // 第二张仅左窗公开
  return { first, secondLeft, hasSecond: draws.length === 2 };
}

/**
 * 与当前公开观测相容的全部实装第二张候选（公开实装牌架 + 第一张全亮 + 第二张左窗）。
 * 这是“揭窗前能看见所有相容实牌”的唯一数据来源；不读取 ticket，也不读取真实第二张。
 */
export function compatibleSeconds(session, round) {
  const evidence = publicEvidence(round);
  if (!evidence.hasSecond) return [];
  return session.pack.pressed
    .filter(card => card.key !== evidence.first.key) // 第一张已实抽离匣
    .filter(card => card.face[0] === evidence.secondLeft) // 第二张左窗颜色公开
    .map(card => ({ key: card.key, face: [...card.face], left: card.face[0], right: card.face[1] }));
}

export function twoLeftSame(round) {
  const draws = round.draw.draws;
  if (draws.length !== 2) return null;
  return draws[0].face[0] === draws[1].face[0];
}

/** 某个合规选择在各相容真牌上的分数与筹账。 */
export function choiceRows(choice, candidates, chips) {
  const cost = choice.kind === 'rush' ? RUSH_COST : 0;
  return candidates.map(card => {
    let score;
    if (choice.kind === 'steady') {
      // 稳收比对两张左窗；候选的左窗都等于公开的第二左窗。
      score = choice.leftSame ? STEADY_SCORE : 0;
    } else {
      score = card.right === choice.color ? RUSH_SCORE : 0;
    }
    return { key: card.key, face: card.face, score, chipDelta: -cost, balance: chips - cost };
  });
}

function summarize(rows) {
  const scores = rows.map(row => row.score);
  return { worst: scores.length ? Math.min(...scores) : null, best: scores.length ? Math.max(...scores) : null };
}

/**
 * 根据“可见证据 + 目标 + 剩余筹”给出可执行操作与逐相容真牌的分数/筹矩阵。
 * 纯函数：刻意不接收 ticket / 真实第二张，主持人复验号无法影响推荐。
 */
export function buildAdvice({ goal, chips, first, secondLeft, candidates, leftSame }) {
  const isGoalOne = goal !== 'chase3';
  const base = [
    { id: 'steady', kind: 'steady', color: null, label: '稳收', cost: 0, compliant: true },
    { id: 'rush-R', kind: 'rush', color: 'R', label: '抢报红', cost: RUSH_COST, compliant: chips >= RUSH_COST },
    { id: 'rush-B', kind: 'rush', color: 'B', label: '抢报蓝', cost: RUSH_COST, compliant: chips >= RUSH_COST },
  ];
  const choices = base.map(choice => {
    const rows = choiceRows(
      choice.kind === 'steady' ? { ...choice, leftSame } : choice,
      candidates,
      chips,
    );
    const { worst, best } = summarize(rows);
    return { ...choice, rows, worst, best, guaranteed: worst === null ? null : worst >= 1 };
  });

  const blocking = [];
  if (!isGoalOne && chips < RUSH_COST) {
    blocking.push({
      code: 'no-chips-for-3',
      title: '牌筹为 0，没有合规操作可以争 3 分',
      detail: '抢报锁色必须实耗 1 枚牌筹；当前剩余 0 筹，锁报按钮不合规。稳收最多按两张左窗同色记 1 分，不能达到 3 分目标。本轮实牌与蒙窗状态保持不变。',
    });
  }

  const statements = [];
  const steady = choices[0];
  const rushR = choices[1];
  const rushB = choices[2];

  if (isGoalOne) {
    if (steady.worst !== null && steady.worst >= 1) {
      statements.push('目标一：稳收在所有相容真牌上都得 1 分，是本轮唯一可保证最坏 ≥1 的合规操作，且不花牌筹。');
    } else {
      statements.push('目标一：当前两张左窗不同色，稳收为 0 分；需查看是否存在能保证得分的锁报。');
    }
    const guaranteedRush = choices.filter(c => c.kind === 'rush' && c.compliant && c.guaranteed);
    if (guaranteedRush.length === 0) {
      statements.push('没有任何合法锁报可以保证拿分：每种抢报都至少在一张相容真牌上得 0 分（封章后不可改口）。');
    } else {
      statements.push(`可保证 ≥1 的锁报：${guaranteedRush.map(c => c.label).join('、')}（所有相容右窗同色）。`);
    }
  } else {
    statements.push('目标二：抢报红／蓝都可能命中真实右窗而得 3 分，但每个锁报在至少一张相容真牌上得 0 分——必须接受最坏 0。');
    if (chips < RUSH_COST) {
      statements.push('当前筹不足 1 枚，抢报不合规；无法执行任何可达 3 分的操作。');
    }
    if (rushR.best === 3 && rushB.best === 3 && rushR.worst === 0 && rushB.worst === 0) {
      statements.push('现有公开证据对红、蓝对称（相容真牌的右窗红蓝各一），证据本身无法区分实际第二张；主持人复验号不参与本建议。');
    }
  }

  let recommendedId = null;
  let headline = '';
  if (isGoalOne) {
    if (steady.compliant && steady.guaranteed) {
      recommendedId = 'steady';
      headline = '建议执行：稳收（保底 1 分，不扣筹）。';
    } else {
      const gr = choices.find(c => c.kind === 'rush' && c.compliant && c.guaranteed);
      if (gr) {
        recommendedId = gr.id;
        headline = `建议执行：${gr.label}（证据保证 3 分）。`;
      } else {
        headline = '目标一下没有能保证 ≥1 的合规选择；请按矩阵自行权衡。';
      }
    }
  } else if (!blocking.length) {
    const guarantee3 = choices.find(c => c.kind === 'rush' && c.compliant && c.worst === 3);
    if (guarantee3) {
      recommendedId = guarantee3.id;
      headline = `证据支持：${guarantee3.label} 可保证 3 分。`;
    } else {
      headline = '目标二：在「抢报红」「抢报蓝」中按对右窗的判断选择；两者最好 3、最坏 0。';
    }
  } else {
    headline = '目标二无法在当前筹账下合规达标。';
  }

  return {
    goal,
    first,
    secondLeft,
    candidates,
    choices,
    blocking,
    statements,
    recommendedId,
    headline,
  };
}

export function adviceForRound(session, round) {
  const evidence = publicEvidence(round);
  const candidates = compatibleSeconds(session, round);
  return buildAdvice({
    goal: round.goal,
    chips: session.chips,
    first: evidence.first,
    secondLeft: evidence.secondLeft,
    candidates,
    leftSame: twoLeftSame(round) === true,
  });
}

/** 待确认的锁报草稿是否完整（缺色/空草稿都不得扣筹）。 */
export function isCompleteDraft(draft) {
  return !!draft && (
    draft.kind === 'steady' ||
    (draft.kind === 'rush' && (draft.color === 'R' || draft.color === 'B'))
  );
}

/**
 * 接受一次决定。稳收立即定分；抢报先锁色并“实耗 1 筹”、盖实报封章，
 * 然后才允许揭右窗。任何校验失败都在产生新状态前抛出，不扣筹、不改牌。
 */
export function confirmDecision(session, roundId, draft, now = Date.now()) {
  const round = session.rounds.find(one => one.id === roundId);
  if (!round) throw new Error('没有这一抽局。');
  if (round.stage !== 'decide' || round.decision) {
    throw new RangeError('扶窗决定只接受一次；本局已经封章，不能改口。');
  }
  if (!isCompleteDraft(draft)) {
    throw new RangeError('确认不完整：请先选定稳收或抢报颜色；本次不扣牌筹。');
  }

  if (draft.kind === 'steady') {
    const same = twoLeftSame(round);
    if (same === null) throw new Error('第二张尚未实抽，不能稳收定分。');
    const score = same ? STEADY_SCORE : 0;
    const seal = fnvSeal('ST', [session.packSeal, round.id, 'steady', String(now)]);
    const decision = { kind: 'steady', confirmedAt: now, seal, leftSame: same, score, cost: 0 };
    const settled = { ...round, decision, score, stage: 'scored' };
    return replaceRound(session, settled);
  }

  // 抢报：先锁选色 + 实耗筹，再允许揭窗。
  if (session.chips < RUSH_COST) {
    throw new RangeError('牌筹不足 1 枚，无法锁抢报；本次确认不扣筹。');
  }
  const color = draft.color;
  const sealedAt = now;
  const seal = fnvSeal('RPT', [session.packSeal, round.id, color, String(sealedAt)]);
  const decision = { kind: 'rush', color, sealedAt, seal, cost: RUSH_COST, paid: true };
  const locked = { ...round, decision, stage: 'locked' };
  const paid = { ...session, chips: session.chips - RUSH_COST, updatedAt: now };
  return replaceRound(paid, locked);
}

/** 锁报后揭开真实右窗并定分（猜对 3 / 猜错 0）。 */
export function revealRight(session, roundId = session.activeId, now = Date.now()) {
  const round = session.rounds.find(one => one.id === roundId);
  if (!round) throw new Error('没有这一抽局。');
  if (round.stage !== 'locked' || round.decision?.kind !== 'rush') {
    throw new RangeError('只有已锁色且右窗仍蒙的抢报局才能揭右窗。');
  }
  if (round.revealed) throw new RangeError('右窗已经揭开。');
  const second = round.draw.draws[1];
  const actualRight = second.face[1];
  const score = actualRight === round.decision.color ? RUSH_SCORE : 0;
  const settled = { ...round, revealed: true, revealAt: now, score, stage: 'scored' };
  return replaceRound(session, settled);
}

/** 主持人独立复验：另外输入原抽号，用原双抽规则算出完整两牌（不接触进行中的局）。 */
export function hostRehearsal(session, ticket) {
  if (!Number.isInteger(ticket) || ticket < 0 || ticket > 11) {
    throw new RangeError('复验抽号须为 0–11 的整数。');
  }
  const round = drawNext(drawNext(startDraw(session.pack, ticket)));
  return {
    ticket,
    packSeal: session.packSeal,
    draws: round.draws.map(entry => ({ ordinal: entry.ordinal, key: entry.key, face: [...entry.face], take: entry.take, slot: entry.slot })),
  };
}

/** 登记赛场门所需的“当地独立首次揭右窗实读”，并把绑定快照钉到本局。 */
export function registerRaceRead(session, roundId, input = {}, now = Date.now()) {
  const round = session.rounds.find(one => one.id === roundId);
  if (!round) throw new Error('没有这一抽局。');
  if (round.decision?.kind !== 'rush') {
    throw new RangeError('只有真实抢报局才需要竞速门首次揭窗实读。');
  }
  const readAt = input.readAt;
  if (!isMs(readAt)) throw new RangeError('实读时刻须为非负毫秒时间戳。');
  const [first, second] = round.draw.draws;
  const rightRead = input.rightRead === 'R' || input.rightRead === 'B' ? input.rightRead : '';
  const read = {
    id: `RD-${randomSuffix(6)}`,
    photoId: String(input.photoId ?? '').slice(0, 64),
    readAt: Math.trunc(readAt),
    rightRead,
    registeredAt: now,
    bind: {
      packSeal: round.packSeal,
      cards: [first.key, second.key],
      reportSeal: round.decision.seal,
    },
  };
  return replaceRound(session, { ...round, raceRead: read });
}

export function clearRaceRead(session, roundId = session.activeId) {
  const round = session.rounds.find(one => one.id === roundId);
  if (!round) return session;
  return replaceRound(session, { ...round, raceRead: null });
}

/** 普通门：只收实得至少 1 分的已定分局。 */
export function evaluateNormal(round) {
  if (!round || round.stage !== 'scored' || !Number.isInteger(round.score)) {
    return { code: 'pending', verdict: '待补', status: 'pending', score: round?.score ?? null, reasons: ['本局尚未已定分。'] };
  }
  if (round.score >= 1) {
    return { code: 'accept', verdict: '收', status: 'accept', score: round.score, reasons: [`普通门只认实得 ≥1：本局实得 ${round.score} 分。`] };
  }
  return { code: 'reject', verdict: '退', status: 'reject', score: round.score, reasons: [`普通门只收实得至少 1；本局实得 ${round.score} 分。`] };
}

function check(label, ok, detail) {
  return { label, ok: !!ok, detail };
}

/**
 * 竞速门：真抢报到 3 + 当地独立首次揭右窗实读，且实读严格晚于实报封章拍，
 * 并与原档包号、两张真牌、同局封章全部绑定一致。
 * 无实读 → 待补；有实读但任一硬条件不符 → 退。
 */
export function evaluateRace(session, round, read = round?.raceRead ?? null) {
  if (!round) return { code: 'pending', verdict: '待补', status: 'pending', checks: [], reasons: ['没有选择抽局。'] };
  const [first, second] = round.draw?.draws ?? [];
  const decision = round.decision ?? null;
  const rush3 = decision?.kind === 'rush' && round.revealed === true && round.score === RUSH_SCORE;

  // 非“真实抢报到 3”的完局（含稳收 1 分、抢错报 0、尚未揭窗）：竞速门直接退/待补，
  // 不因缺少实读而把稳收局误判成待补。
  if (!rush3) {
    const checks = [check('真的抢报到 3', false,
      decision?.kind === 'steady' ? `稳收局实得 ${round.score ?? 0} 分，从未抢报`
        : decision?.kind === 'rush' ? `抢报局实得 ${round.score ?? '未定'} 分`
        : '本局尚未完成抢报定分')];
    if (round.stage === 'scored' || decision?.kind === 'steady' || (decision?.kind === 'rush' && round.revealed)) {
      return { code: 'reject', verdict: '退', status: 'reject', checks, reasons: ['竞速门要求真的抢报到 3；本局不满足。'] };
    }
    return { code: 'pending', verdict: '待补', status: 'pending', checks, reasons: ['本局尚未揭窗定分，不能交竞速门。'] };
  }

  if (!read) {
    return {
      code: 'pending', verdict: '待补', status: 'pending',
      checks: [],
      reasons: ['未登记当地独立的首次揭右窗实读拍；请补登记实读时刻与拍号。'],
    };
  }
  const checks = [];
  checks.push(check('真的抢报到 3', true, `锁色 ${decision.color}，实得 3 分`));
  checks.push(check('绑定原档包号', read.bind?.packSeal === round.packSeal && round.packSeal === session?.packSeal,
    `实读包号 ${read.bind?.packSeal ?? '—'} ／ 原档包号 ${round.packSeal}`));
  const actualCards = first && second ? [first.key, second.key] : null;
  checks.push(check('绑定两张真牌', Array.isArray(read.bind?.cards) && actualCards !== null &&
    read.bind.cards.length === 2 && read.bind.cards.every((key, i) => key === actualCards[i]),
    `实读绑定 ${(read.bind?.cards ?? []).join('+') || '—'} ／ 真牌 ${actualCards?.join('+') ?? '—'}`));
  checks.push(check('绑定同局实报封章', !!decision?.seal && read.bind?.reportSeal === decision.seal,
    `实读封章 ${read.bind?.reportSeal ?? '—'} ／ 本局封章 ${decision?.seal ?? '—'}`));
  const later = isMs(read.readAt) && decision?.sealedAt != null && read.readAt > decision.sealedAt;
  checks.push(check('首次揭窗实读晚于封章拍', later,
    `实读 ${read.readAt ?? '—'} ms ／ 封章 ${decision?.sealedAt ?? '—'} ms（须严格大于）`));
  if (read.rightRead) {
    const actualRight = second?.face?.[1];
    checks.push(check('实读右窗与真牌一致', read.rightRead === actualRight,
      `实读右窗 ${read.rightRead} ／ 真右窗 ${actualRight ?? '—'}`));
  }
  const failed = checks.filter(item => !item.ok);
  if (failed.length === 0) {
    return { code: 'accept', verdict: '收', status: 'accept', checks, reasons: ['竞速门四项绑定与时刻全部通过，且真抢报 3 分。'] };
  }
  return {
    code: 'reject', verdict: '退', status: 'reject', checks,
    reasons: failed.map(item => `不通过：${item.label}（${item.detail}）`),
  };
}

export function serializeSession(session) {
  return JSON.stringify(session, null, 2);
}

/**
 * 复开蒙局档：重建实匣与每一轮实抽并逐项对账，任何改分、换牌、改封章、
 * 挪用他局实读都会抛错。返回干净的 session。
 */
export function restoreBlind(data) {
  if (!data || data.format !== BLIND_FORMAT) throw new Error('这不是蒙右窗抢报的蒙局档。');
  if (!Array.isArray(data.pack?.pressed) || data.pack.pressed.length !== 4) {
    throw new Error('蒙局档缺少依槽实装的四张牌。');
  }
  const pack = replayPress(data.origin, data.pack.lot, data.pack.pressed.map(card => card.key));
  if (JSON.stringify(pack) !== JSON.stringify(data.pack)) {
    throw new Error('蒙局档的实槽、原牌号或实付筹与原装牌流程不符。');
  }
  const packSeal = sealPack(pack).seal;
  if (data.packSeal !== packSeal) throw new Error('蒙局档包号与实匣封匣不符。');
  if (!Number.isInteger(data.chipsInitial) || data.chipsInitial < 0) throw new Error('牌筹初始账损坏。');
  if (!Number.isInteger(data.chips) || data.chips < 0) throw new Error('剩余牌筹账损坏。');
  if (!Array.isArray(data.rounds)) throw new Error('蒙局档缺少抽局记录。');

  const rounds = data.rounds.map(raw => restoreRound(raw, pack, packSeal));
  const rushCount = rounds.filter(round => round.decision?.kind === 'rush').length;
  const expectedChips = data.chipsInitial - rushCount * RUSH_COST;
  if (data.chips !== expectedChips) throw new Error('牌筹扣减与已封章抢报次数不符（不能改筹）。');

  if (data.activeId != null && !rounds.some(round => round.id === data.activeId)) {
    throw new Error('蒙局档指向不存在的抽局。');
  }
  return {
    format: BLIND_FORMAT,
    version: BLIND_VERSION,
    lot: data.lot,
    origin: data.origin,
    pack,
    packSeal,
    chipsInitial: data.chipsInitial,
    chips: data.chips,
    goal: GOALS[data.goal] ? data.goal : 'guarantee1',
    rounds,
    activeId: data.activeId ?? rounds.at(-1)?.id ?? null,
    createdAt: data.createdAt ?? Date.now(),
    updatedAt: data.updatedAt ?? Date.now(),
  };
}

function restoreRound(raw, pack, packSeal) {
  if (!raw || !/^BR-[0-9A-F]{6}$/.test(raw.id ?? '')) throw new Error('抽局编号损坏。');
  if (raw.packSeal !== packSeal) throw new Error(`抽局 ${raw.id} 与原档包号不是同一件。`);
  if (!Number.isInteger(raw.ticket) || raw.ticket < 0 || raw.ticket > 11) throw new Error('复演抽号损坏。');
  const drawCount = raw.draw?.draws?.length;
  if (drawCount !== 1 && drawCount !== 2) throw new Error('实际抽牌记录不齐（须为一或两张）。');
  let rebuilt = startDraw(pack, raw.ticket);
  for (let i = 0; i < drawCount; i += 1) rebuilt = drawNext(rebuilt);
  if (JSON.stringify(rebuilt) !== JSON.stringify(raw.draw)) {
    throw new Error(`抽局 ${raw.id} 的实际抽牌顺序或余牌与实匣不符。`);
  }
  const round = cloneRound({ ...raw, draw: rebuilt });

  // 阶段与决定对账。
  if (drawCount === 1) {
    if (round.stage !== 'first' || round.decision !== null) throw new Error(`抽局 ${round.id} 阶段记录不符。`);
    return round;
  }
  const same = twoLeftSame(round);
  const [first, second] = rebuilt.draws;
  if (!round.decision) {
    if (round.stage !== 'decide' || round.score !== null || round.revealed) {
      throw new Error(`抽局 ${round.id} 蒙窗待决状态不符。`);
    }
    if (round.raceRead) throw new Error('未决定的抽局不应有竞速实读。');
    return round;
  }
  const d = round.decision;
  if (d.kind === 'steady') {
    const expectSeal = fnvSeal('ST', [packSeal, round.id, 'steady', String(d.confirmedAt)]);
    if (d.seal !== expectSeal || d.leftSame !== same || d.score !== (same ? STEADY_SCORE : 0)) {
      throw new Error(`稳收局 ${round.id} 的封章或定分被改。`);
    }
    if (round.stage !== 'scored' || round.score !== d.score || round.revealed !== false) {
      throw new Error(`稳收局 ${round.id} 的定分状态不符。`);
    }
    if (round.raceRead) throw new Error('稳收局不应登记竞速门实读。');
    return round;
  }
  if (d.kind === 'rush') {
    if (d.color !== 'R' && d.color !== 'B') throw new Error(`抢报颜色损坏（${round.id}）。`);
    const expectSeal = fnvSeal('RPT', [packSeal, round.id, d.color, String(d.sealedAt)]);
    if (d.seal !== expectSeal || d.cost !== RUSH_COST || d.paid !== true) {
      throw new Error(`抢报局 ${round.id} 的封章或筹账被改。`);
    }
    const expectScore = round.revealed ? (second.face[1] === d.color ? RUSH_SCORE : 0) : null;
    if (!round.revealed) {
      if (round.stage !== 'locked' || round.score !== null || round.revealAt !== null) {
        throw new Error(`抢报局 ${round.id} 应保持蒙窗已锁状态。`);
      }
    } else {
      if (round.stage !== 'scored' || round.score !== expectScore || !Number.isFinite(round.revealAt)) {
        throw new Error(`抢报局 ${round.id} 的揭窗定分与真牌不符。`);
      }
    }
    if (round.raceRead) verifyRaceRead(round.raceRead, round, packSeal, [first.key, second.key]);
    return round;
  }
  throw new Error(`抽局 ${round.id} 的决定类型无法识别。`);
}

function verifyRaceRead(read, round, packSeal, cards) {
  if (!read || !/^RD-[0-9A-F]{6}$/.test(read.id ?? '')) throw new Error('竞速实读编号损坏。');
  if (!isMs(read.readAt)) throw new Error('竞速实读时刻损坏。');
  const bind = read.bind;
  if (!bind || bind.packSeal !== packSeal ||
      JSON.stringify(bind.cards) !== JSON.stringify(cards) ||
      bind.reportSeal !== round.decision.seal) {
    throw new Error(`抽局 ${round.id} 的当地实读与包号／真牌／封章绑定不符（疑似挪用他局实读）。`);
  }
}
