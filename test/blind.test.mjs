import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sealPack } from '../src/evidence.mjs';
import { replayPress } from '../src/press.mjs';
import * as B from '../src/blind.mjs';

const LOT = 'BLINDTEST01';
const table = (options = {}) => B.createSession({ lot: LOT, chipsInitial: 3, ...options });
function playToDecide(session, ticket, goal = 'guarantee1', now = 1000) {
  let s = B.startRound(session, { ticket, goal, source: 'host' }, now);
  s = B.drawSecond(s, s.activeId, now + 100);
  return { s, round: B.activeRound(s) };
}
function lockBlue(s, round, sealedAt = 5_000_000) {
  return B.confirmDecision(s, round.id, { kind: 'rush', color: 'B' }, sealedAt);
}
function reveal(s, roundId, at = 6_000_000) {
  return B.revealRight(s, roundId, at);
}

test('blind | 标准桌实际依槽装 R0 R1 X0 B0，走原装牌流程并出包号', () => {
  const s = table();
  assert.deepEqual(s.pack.pressed.map(c => c.key), B.STANDARD_KEYS);
  assert.deepEqual(s.pack.pressed.map(c => c.slot), [1, 2, 3, 4]);
  assert.deepEqual(s.pack.pressed.map(c => [...c.face]), [['R', 'R'], ['R', 'R'], ['R', 'B'], ['B', 'B']]);
  assert.equal(s.pack.cost, 1 + 4 + 0 + 1);
  const reference = replayPress('aligned', LOT, ['R0', 'R1', 'X0', 'B0']);
  assert.deepEqual(s.pack, reference);
  assert.equal(s.packSeal, sealPack(reference).seal);
  assert.match(s.packSeal, /^TW-[0-9A-F]{8}$/);
});

test('blind | 复演号 0/1 分别实抽 R0+R1 与 R0+X0，且第二张只公开左窗', () => {
  const a = playToDecide(table(), 0);
  const b = playToDecide(table(), 1);
  assert.deepEqual(a.round.draw.draws.map(d => d.key), ['R0', 'R1']);
  assert.deepEqual(b.round.draw.draws.map(d => d.key), ['R0', 'X0']);
  assert.equal(a.round.stage, 'decide');
  assert.equal(B.publicEvidence(a.round).secondLeft, 'R');
  assert.equal(B.publicEvidence(b.round).secondLeft, 'R');
  // 公开投影里没有 ticket，也没有第二张牌号/右窗
  const ev = B.publicEvidence(a.round);
  assert.deepEqual(Object.keys(ev).sort(), ['first', 'hasSecond', 'secondLeft']);
  assert.equal(ev.secondLeft, 'R');
  assert.equal(ev.first.key, 'R0');
  assert.deepEqual(B.compatibleSeconds(a.s, a.round).map(c => c.key), ['R1', 'X0']);
  assert.deepEqual(B.compatibleSeconds(b.s, b.round).map(c => c.key), ['R1', 'X0']);
});

test('blind | 同公开证据下建议完全一致，主持人复验号不影响推荐', () => {
  const a = playToDecide(table(), 0);
  const b = playToDecide(table(), 1);
  const adviceA = B.adviceForRound(a.s, a.round);
  const adviceB = B.adviceForRound(b.s, b.round);
  assert.notEqual(a.round.ticket, b.round.ticket);
  assert.deepEqual(adviceA, adviceB);
  assert.equal(adviceA.recommendedId, 'steady');
  assert.equal(adviceA.choices[0].rows.map(r => r.score).join(','), '1,1');
  const blue = adviceA.choices.find(c => c.id === 'rush-B');
  assert.deepEqual(blue.rows.map(r => r.score), [0, 3]); // R1 右红 -> 0；X0 右蓝 -> 3
  assert.deepEqual(blue.rows.map(r => r.balance), [2, 2]);
  const red = adviceA.choices.find(c => c.id === 'rush-R');
  assert.deepEqual(red.rows.map(r => r.score), [3, 0]);
  assert.equal(blue.worst, 0);
  assert.equal(blue.best, 3);
});

test('blind | 目标一推荐稳收，且无合法锁报可保证拿分', () => {
  const { s, round } = playToDecide(table(), 0, 'guarantee1');
  const advice = B.adviceForRound(s, round);
  assert.equal(advice.goal, 'guarantee1');
  assert.equal(advice.recommendedId, 'steady');
  assert.equal(advice.choices[0].guaranteed, true);
  assert.ok(advice.choices.filter(c => c.kind === 'rush').every(c => c.guaranteed === false));
  assert.ok(advice.statements.some(t => t.includes('没有任何合法锁报可以保证拿分')));
});

test('blind | 目标二展示争 3 路径并明示最坏 0', () => {
  const { s, round } = playToDecide(table(), 1, 'chase3');
  const advice = B.adviceForRound(s, round);
  assert.equal(advice.blocking.length, 0);
  assert.ok(advice.statements.some(t => t.includes('最坏 0')));
  assert.equal(advice.recommendedId, null); // 红蓝证据对称，不替玩家选色
  assert.equal(advice.choices.find(c => c.id === 'rush-B').compliant, true);
});

test('blind | 筹为 0 且目标二：无合规操作可达 3，实牌不变', () => {
  const s0 = table({ chipsInitial: 0 });
  const { s, round } = playToDecide(s0, 0, 'chase3');
  assert.equal(s.chips, 0);
  const advice = B.adviceForRound(s, round);
  assert.equal(advice.blocking[0].code, 'no-chips-for-3');
  assert.ok(advice.blocking[0].detail.includes('本轮实牌'));
  assert.ok(advice.choices.filter(c => c.kind === 'rush').every(c => c.compliant === false));
  assert.throws(() => B.confirmDecision(s, round.id, { kind: 'rush', color: 'B' }, 1234), /牌筹不足/);
  assert.equal(s.chips, 0);
  assert.equal(B.activeRound(s).stage, 'decide');
  assert.equal(B.activeRound(s).draw.draws[1].key, 'R1'); // 不改本轮实牌
  // 稳收仍可执行并得 1
  const settled = B.confirmDecision(s, round.id, { kind: 'steady' }, 1234);
  assert.equal(B.activeRound(settled).score, 1);
  assert.equal(settled.chips, 0);
});

test('blind | 不完整/取消式确认不扣筹，且一次决定后不能改口', () => {
  const { s, round } = playToDecide(table(), 0);
  assert.throws(() => B.confirmDecision(s, round.id, null, 1), /确认不完整/);
  assert.throws(() => B.confirmDecision(s, round.id, { kind: 'rush' }, 1), /确认不完整/);
  assert.equal(s.chips, 3);
  const locked = lockBlue(s, round, 5_000_000);
  const lr = B.activeRound(locked);
  assert.equal(locked.chips, 2); // 实耗 1 筹
  assert.equal(lr.stage, 'locked');
  assert.equal(lr.decision.color, 'B');
  assert.match(lr.decision.seal, /^RPT-[0-9A-F]{8}$/);
  assert.equal(lr.decision.sealedAt, 5_000_000);
  assert.throws(() => B.confirmDecision(locked, lr.id, { kind: 'steady' }, 5_100_000), /只接受一次/);
  assert.throws(() => B.confirmDecision(locked, lr.id, { kind: 'rush', color: 'R' }, 5_100_000), /只接受一次/);
  assert.equal(locked.chips, 2);
});

test('blind | 复演 0 报蓝复开后揭得 0；复演 1 报蓝复开后揭得 3，两局筹都已扣', () => {
  function archivedBlue(ticket) {
    const { s, round } = playToDecide(table({ lot: `REPLAY${ticket}01` }), ticket);
    const locked = lockBlue(s, round, 5_000_000);
    return { file: B.serializeSession(locked), lockedId: round.id };
  }
  const case0 = archivedBlue(0);
  const reopen0 = B.restoreBlind(JSON.parse(case0.file));
  const r0 = B.activeRound(reopen0);
  assert.equal(r0.stage, 'locked');
  assert.equal(r0.decision.color, 'B');
  assert.equal(reopen0.chips, 2);
  assert.equal(B.publicEvidence(r0).secondLeft, 'R');
  const done0 = reveal(reopen0, r0.id, 6_000_000);
  assert.equal(B.activeRound(done0).score, 0);
  assert.equal(B.activeRound(done0).draw.draws[1].key, 'R1');

  const case1 = archivedBlue(1);
  const reopen1 = B.restoreBlind(JSON.parse(case1.file));
  const r1 = B.activeRound(reopen1);
  assert.equal(r1.stage, 'locked');
  assert.equal(r1.decision.color, 'B');
  assert.equal(reopen1.chips, 2);
  const done1 = reveal(reopen1, r1.id, 6_000_000);
  assert.equal(B.activeRound(done1).score, 3);
  assert.equal(B.activeRound(done1).draw.draws[1].key, 'X0');
});

test('blind | 稳收两局在相同证据下都得 1，且不耗筹', () => {
  for (const ticket of [0, 1]) {
    const { s, round } = playToDecide(table({ lot: `STEADY${ticket}0` }), ticket, 'guarantee1');
    const done = B.confirmDecision(s, round.id, { kind: 'steady' }, 4000);
    const r = B.activeRound(done);
    assert.equal(r.score, 1);
    assert.equal(r.decision.leftSame, true);
    assert.equal(done.chips, 3);
    assert.equal(r.stage, 'scored');
    assert.equal(r.revealed, false); // 稳收不揭右窗
  }
});

test('blind | 存档改分/改筹/改封章都会被复开拒绝', () => {
  const { s, round } = playToDecide(table({ lot: 'TAMPER0001' }), 1);
  const done = reveal(lockBlue(s, round, 5_000_000), round.id, 6_000_000);
  const data = JSON.parse(B.serializeSession(done));
  data.rounds[0].score = 1;
  assert.throws(() => B.restoreBlind(data), /定分|不符|被改/);
  const data2 = JSON.parse(B.serializeSession(done));
  data2.chips = 3;
  assert.throws(() => B.restoreBlind(data2), /牌筹扣减/);
  const data3 = JSON.parse(B.serializeSession(done));
  data3.rounds[0].decision.seal = 'RPT-DEADBEEF';
  assert.throws(() => B.restoreBlind(data3), /封章/);
});

test('gate | 普通门只收实得至少 1：稳收 1 收，抢错报 0 退，抢报 3 收', () => {
  const tSteady = playToDecide(table({ lot: 'GATEST0001' }), 0, 'guarantee1');
  const steadyDone = B.confirmDecision(tSteady.s, tSteady.round.id, { kind: 'steady' }, 4000);
  assert.equal(B.evaluateNormal(B.activeRound(steadyDone)).verdict, '收');

  const tMiss = playToDecide(table({ lot: 'GATEMISS01' }), 0, 'chase3');
  const missDone = reveal(lockBlue(tMiss.s, tMiss.round, 5_000_000), tMiss.round.id, 6_000_000);
  assert.equal(B.evaluateNormal(B.activeRound(missDone)).verdict, '退');

  const tHit = playToDecide(table({ lot: 'GATEHIT001' }), 1, 'chase3');
  const hitDone = reveal(lockBlue(tHit.s, tHit.round, 5_000_000), tHit.round.id, 6_000_000);
  assert.equal(B.evaluateNormal(B.activeRound(hitDone)).verdict, '收');

  const pending = playToDecide(table(), 0).round;
  assert.equal(B.evaluateNormal(pending).verdict, '待补');
});

test('gate-race | 同一报蓝得 3 真完局：实读晚于封章收、等于封章退、未读待补', () => {
  function hitGame(readAt) {
    const { s, round } = playToDecide(table({ lot: 'RACEREAD01' }), 1, 'chase3');
    const locked = lockBlue(s, round, 5_000_000);
    const done = reveal(locked, round.id, 6_000_000);
    if (readAt === 'none') return { session: done, round: B.activeRound(done) };
    const registered = B.registerRaceRead(done, round.id, { photoId: 'LOCAL-1', readAt, rightRead: 'B' }, 6_100_000);
    return { session: registered, round: B.activeRound(registered) };
  }
  const after = hitGame(5_001_000);
  const rAfter = B.evaluateRace(after.session, after.round);
  assert.equal(rAfter.verdict, '收');
  assert.ok(rAfter.checks.every(c => c.ok));

  const equal = hitGame(5_000_000);
  const rEqual = B.evaluateRace(equal.session, equal.round);
  assert.equal(rEqual.verdict, '退');
  const timing = rEqual.checks.find(c => c.label.includes('晚于封章'));
  assert.equal(timing.ok, false);

  const unread = hitGame('none');
  const rUnread = B.evaluateRace(unread.session, unread.round);
  assert.equal(rUnread.verdict, '待补');

  const before = hitGame(4_999_999);
  assert.equal(B.evaluateRace(before.session, before.round).verdict, '退');
});

test('gate-race | 稳收 1 局竞速门退；抢错报 0 局竞速门退', () => {
  const st = playToDecide(table({ lot: 'RACEST0001' }), 0, 'guarantee1');
  const stDone = B.confirmDecision(st.s, st.round.id, { kind: 'steady' }, 4000);
  assert.equal(B.evaluateRace(stDone, B.activeRound(stDone)).verdict, '退');

  const miss = playToDecide(table({ lot: 'RACEMISS01' }), 0, 'chase3');
  const missDone = reveal(lockBlue(miss.s, miss.round, 5_000_000), miss.round.id, 6_000_000);
  const registered = B.registerRaceRead(missDone, miss.round.id, { readAt: 5_001_000, rightRead: 'R' });
  assert.equal(B.evaluateRace(registered, B.activeRound(registered)).verdict, '退');
});

test('gate-race | 实读绑定包号/两张真牌/同局封章；挪用他局实读签字被拒且复开报错', () => {
  const sA = playToDecide(table({ lot: 'BINDA00001' }), 1, 'chase3');
  const lockedA = lockBlue(sA.s, sA.round, 5_000_000);
  const doneA = reveal(lockedA, sA.round.id, 6_000_000);
  const withReadA = B.registerRaceRead(doneA, sA.round.id, { photoId: 'PA', readAt: 5_001_000, rightRead: 'B' }, 6_100_000);
  const roundA = B.activeRound(withReadA);
  assert.equal(B.evaluateRace(withReadA, roundA).verdict, '收');

  // 同一会话开 B 局：同样抽号 1（R0+X0，报蓝得 3），但封章时刻/局号不同
  const startedB = B.startRound(withReadA, { ticket: 1, goal: 'chase3' }, 7_000_000);
  const decB = B.drawSecond(startedB, startedB.activeId, 7_100_000);
  const lockedB = B.confirmDecision(decB, decB.activeId, { kind: 'rush', color: 'B' }, 8_000_000);
  const doneB = B.revealRight(lockedB, lockedB.activeId, 9_000_000);
  const roundB = B.activeRound(doneB);
  assert.deepEqual(roundB.draw.draws.map(d => d.key), ['R0', 'X0']);
  assert.notEqual(roundA.decision.seal, roundB.decision.seal);

  // 把 A 局的实读拿到 B 局名下验门：牌相同但同局封章不符 → 退
  const cross = B.evaluateRace(doneB, roundB, roundA.raceRead);
  assert.equal(cross.verdict, '退');
  assert.ok(cross.checks.find(c => c.label.includes('同局实报封章') && !c.ok));

  // 伪造一张绑定到 R0+R1 的实读验 B 局 → 两张真牌绑定不符
  const fakeRead = JSON.parse(JSON.stringify(roundA.raceRead));
  fakeRead.bind.cards = ['R0', 'R1'];
  fakeRead.bind.reportSeal = roundB.decision.seal;
  const fake = B.evaluateRace(doneB, roundB, fakeRead);
  assert.equal(fake.verdict, '退');
  assert.ok(fake.checks.find(c => c.label.includes('两张真牌') && !c.ok));

  // 直接改档把 A 的实读塞进抽号 0 的 R0+R1 局：restore 对账拒绝
  const sC = playToDecide(table({ lot: 'BINDC00001' }), 0, 'chase3');
  const lockedC = lockBlue(sC.s, sC.round, 5_000_000);
  const doneC = reveal(lockedC, sC.round.id, 6_000_000);
  const data = JSON.parse(B.serializeSession(doneC));
  data.rounds[0].raceRead = JSON.parse(JSON.stringify(roundA.raceRead));
  assert.throws(() => B.restoreBlind(data), /挪用他局实读|绑定/);

  // 实读颜色与真右窗不符也退
  const wrongColor = B.registerRaceRead(doneA, sA.round.id, { readAt: 5_001_000, rightRead: 'R' });
  const rWrong = B.evaluateRace(wrongColor, B.activeRound(wrongColor));
  assert.equal(rWrong.verdict, '退');
});

test('gate-race | 合法实读随蒙局档复开后仍判收', () => {
  const { s, round } = playToDecide(table({ lot: 'PERSISTR1' }), 1, 'chase3');
  const locked = lockBlue(s, round, 5_000_000);
  const done = reveal(locked, round.id, 6_000_000);
  const withRead = B.registerRaceRead(done, round.id, { photoId: 'LOCAL-9', readAt: 5_002_000, rightRead: 'B' });
  const reopened = B.restoreBlind(JSON.parse(B.serializeSession(withRead)));
  const r = B.activeRound(reopened);
  assert.equal(r.raceRead.photoId, 'LOCAL-9');
  assert.equal(B.evaluateRace(reopened, r).verdict, '收');
  assert.equal(B.evaluateNormal(r).verdict, '收');
});

test('host | 主持人独立复验按原双抽规则给号 0/1 对照，且不触碰进行中的局', () => {
  const s = table({ lot: 'HOSTVERIFY1' });
  assert.deepEqual(B.hostRehearsal(s, 0).draws.map(d => d.key), ['R0', 'R1']);
  assert.deepEqual(B.hostRehearsal(s, 1).draws.map(d => d.key), ['R0', 'X0']);
  assert.throws(() => B.hostRehearsal(s, 12), /0–11/);
  // 复验调用后 session 不产生任何轮次
  assert.equal(s.rounds.length, 0);
});
