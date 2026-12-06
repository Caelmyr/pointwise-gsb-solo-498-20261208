import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cards, gates, limitsDefault, origins } from '../src/cards.mjs';
import { drawNext, drawResult, fairTicket, startDraw } from '../src/draw.mjs';
import { drawCsv, marginal, packCsv, sealPack } from '../src/evidence.mjs';
import { gateCsv, legacy, passNext, startGate } from '../src/gate.mjs';
import { addCard, emptyPack, readLimits, replayPress } from '../src/press.mjs';
import { restoreSession, saveSession } from '../src/session.mjs';

const good = ['R0', 'R1', 'B0', 'B1'];
const opposed = ['X0', 'Y0', 'X1', 'Y1'];
const cheap = ['R0', 'B0', 'X0', 'Y0'];
const lot = 'TABLE123';
const pack = (keys = good, origin = 'work') => replayPress(origin, lot, keys);
const draw = (value, ticket, count = 2) => Array.from({ length: count }).reduce(drawNext, startDraw(value, ticket));
const door = (key, count = 4, value = pack()) => Array.from({ length: count }).reduce(previous => passNext(value, previous), startGate(value, key));

test('cards | printed faces keep eight distinct inventory IDs', () => assert.equal(Object.keys(cards).length, 8));
test('cards | cards with identical faces have independent costs', () => assert.deepEqual([cards.R0.face, cards.R1.face, cards.R0.cost, cards.R1.cost], ['RR','RR',1,4]));
test('cards | every printed card has precisely two windows', () => assert.ok(Object.values(cards).every(card => /^[RB]{2}$/.test(card.face))));
test('cards | the two independent fixtures have different gates', () => assert.notEqual(gates.split.kind, gates.together.kind));
test('cards | three original bins stay independently named', () => assert.equal(Object.values(origins).length, 3));

test('press | one real card cannot occupy two slots', () => assert.throws(() => addCard(pack(['R0']), 'R0'), /已经在匣里/));
test('press | original card ID and actual paid cost survive each press', () => assert.deepEqual(pack(['R0','R1']).pressed, [
  { slot: 1,key:'R0',face:'RR',cost:1,costAfter:1 },{ slot:2,key:'R1',face:'RR',cost:4,costAfter:5 },
]));
test('press | changed costing retains the already locked card', () => assert.throws(() => addCard(pack(['R0']), 'R1', { ...limitsDefault,cost:4 }), /总价/));
test('press | an individually different loaned-out card is unavailable', () => assert.throws(() => addCard(pack(['R0']), 'B0', { ...limitsDefault,denied:['B0'] }), /停用/));
test('press | invalid origin, ratio or fifth card is refused', () => {
  assert.throws(() => emptyPack('bogus',lot), /批次号/);
  assert.throws(() => readLimits({ ...limitsDefault,quota:1.5 }), /抽中下限/);
  assert.throws(() => addCard(pack(),'X0'), /装满/);
});

test('draw | drawing removes that exact card before second draw', () => {
  const first = draw(pack(),0,1);
  assert.equal(first.draws[0].key,'R0');
  assert.deepEqual(first.remaining.map(x=>x.key),['R1','B0','B1']);
  assert.deepEqual(drawNext(first).draws.map(x=>x.key),['R0','R1']);
});
test('draw | twelve ticket positions cover twelve unique physical ordered pairs', () => {
  const pairs=Array.from({length:12},(_,key)=>draw(pack(),key).draws.map(card=>card.key).join('/'));
  assert.equal(new Set(pairs).size,12);
  assert.ok(pairs.every(pair=>{const [first,second]=pair.split('/');return first!==second;}));
});
test('draw | equal marginals can have eight wins or no wins', () => {
  const resolve = value => Array.from({length:12},(_,key)=>drawResult(draw(value,key))).filter(result=>result==='hit').length;
  assert.deepEqual([resolve(pack()),resolve(pack(opposed,'opposed'))],[8,0]);
});
test('draw | short rounds remain pending and a third draw is rejected', () => {
  assert.equal(drawResult(draw(pack(),3,1)),'pending');
  assert.throws(()=>drawNext(draw(pack(),3)),/已经实抽/);
});
test('draw | fair bytes reject biased tail', () => {
  const bytes=[255,253,252,251];
  assert.equal(fairTicket(()=>bytes.shift()),11);
  assert.equal(bytes.length,0);
});

test('evidence | both originals have exactly equal left and right marginals', () => assert.deepEqual(marginal(pack(good,'aligned')),marginal(pack(opposed,'opposed'))));
test('evidence | the same marginal chart never supplies source identity', () => assert.notEqual(sealPack(pack(good,'aligned')).seal,sealPack(pack(opposed,'opposed')).seal));
test('evidence | real low and high routes get different seals of the same lot', () => assert.notEqual(sealPack(pack(cheap)).seal,sealPack(pack()).seal));
test('evidence | pack export preserves the unique slot, card face and summed cost', () => assert.match(packCsv(pack()), /work,TABLE123,4,B1,B,B,4,10/));
test('evidence | draw export has original and remaining-index positions', () => assert.match(drawCsv(pack(),draw(pack(),1)), /,1,2,3,B0,B,B,2/));

test('gate | identical old marginal data signs both actual fixtures', () => assert.deepEqual(['together','split'].map(x=>legacy(door(x))),[{status:'accept',sixteenths:4},{status:'accept',sixteenths:8}]));
test('gate | real split gates close for equal two-window colours', () => assert.deepEqual(door('split').rows.map(row=>row.open),[false,false,false,false]));
test('gate | door observations are from actual matching tile IDs', () => assert.deepEqual(door('together').rows.map(row=>[row.id,row.open]),[['R0',true],['R1',true],['B0',false],['B1',false]]));
test('gate | coverage is no right reading and no actual gate result', () => {
  assert.equal(door('covered').rows.at(-1).right,null);
  assert.equal(door('covered').rows.at(-1).open,null);
  assert.equal(legacy(door('covered')).status,'pending');
});
test('gate | original or same marginal counterfeit cannot substitute the live pack', () => assert.throws(()=>passNext(pack(opposed,'opposed'),startGate(pack(),'split')),/同一件/));

test('session | cold partial pack retains paid money and the original first slot', () => {
  const current=pack(['R0']);
  const restored=restoreSession(saveSession(current,{...limitsDefault,cost:2},null,[],null));
  assert.deepEqual(restored.pack,current);
  assert.equal(restored.limits.cost-restored.pack.cost,1);
});
test('session | with one draw removed, reopening gives the same residual pool', () => {
  const partial=draw(pack(),1,1);
  const record=saveSession(pack(),limitsDefault,partial,[],null);
  assert.deepEqual(restoreSession(record).round,partial);
});
test('session | measured row belongs to its exact original door', () => {
  const records=[door('together',1),door('split',2)];
  const reopened=restoreSession(saveSession(pack(),limitsDefault,null,records,'split'));
  assert.deepEqual(reopened.logs,records);
  assert.equal(reopened.selected,'split');
});
test('session | a modified native scan is rejected instead of keeping its old signature', () => {
  const read=door('covered');read.rows[3].right='B';
  assert.throws(()=>restoreSession(saveSession(pack(),limitsDefault,null,[read],'covered')), /当张原读/);
});
test('session | gate export and reload keep the first witnessed slot and source', () => {
  const read=door('together',1);
  const restored=restoreSession(saveSession(pack(),limitsDefault,null,[read],'together'));
  assert.match(gateCsv(restored.logs[0]), /,JOIN-17,1,R0,R,R,true,,pending/);
});
