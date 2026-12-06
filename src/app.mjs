import { cards, gates, limitsDefault, origins } from './cards.mjs';
import { drawNext, drawResult, fairTicket, startDraw } from './draw.mjs';
import { drawCsv, marginal, packCsv, sealPack } from './evidence.mjs';
import { gateCsv, legacy, passNext, startGate } from './gate.mjs';
import { addCard, emptyPack, readLimits } from './press.mjs';
import { restoreSession, saveSession } from './session.mjs';

const get = id => document.getElementById(id);
const freshLot = () => Array.from(crypto.getRandomValues(new Uint32Array(2)), item => item.toString(36).padStart(7, '0')).join('').toUpperCase();
let pack = emptyPack('aligned', freshLot());
let limits = { ...limitsDefault };
let round = null;
let logs = new Map();
let selected = null;
const receipt = { accept: '旧边柱签收', reject: '旧边柱拒收', pending: '待补实窗' };
const face = value => `<span class="face">${[...value].map(color => `<span class="chip" data-color="${color}">${color === 'R' ? '红' : '蓝'}</span>`).join('')}</span>`;
const stamp = () => pack.pressed.length === 4 ? sealPack(pack).seal : null;

function showOld() {
  const ctx = get('old-plot').getContext('2d');
  ctx.fillStyle = '#312447';
  ctx.fillRect(0, 0, 160, 96);
  for (const [index, group] of marginal(pack).entries()) {
    const x = 14 + index * 74;
    ctx.fillStyle = '#CE614D';
    ctx.fillRect(x, 79 - 13 * group.red, 24, 13 * group.red);
    ctx.fillStyle = '#6496CB';
    ctx.fillRect(x + 28, 79 - 13 * group.blue, 24, 13 * group.blue);
    ctx.fillStyle = '#E7CDD8';
    ctx.fillRect(x, 82, 52, 2);
  }
}

function showPress(key) {
  get('origin').value = pack.origin;
  get('case-id').textContent = `${origins[pack.origin]} · ${pack.lot}`;
  get('shelf').innerHTML = Object.entries(cards).map(([id, card]) => `<li><button data-card="${id}"${(pack.pressed.some(one => one.key === id) || limits.denied.includes(id)) ? ' disabled' : ''}><b>${id}</b>${face(card.face)}<span class="small">${card.cost} 币</span></button></li>`).join('');
  get('slots').innerHTML = Array.from({ length: 4 }, (_, index) => {
    const card = pack.pressed[index];
    return `<li><div${card ? '' : ' class="empty"'}><span class="small">槽 ${index + 1}</span>${card ? `<b>${card.key}</b>${face(card.face)}` : '<span>空</span>'}</div></li>`;
  }).join('');
  get('cost').textContent = `已花 ${pack.cost} / ${limits.cost} 币 · 实装 ${pack.pressed.length} / 4`;
  get('seal').textContent = key ? `真封匣 ${key}` : '未装满';
  get('limit-cost').value = limits.cost;
  get('limit-quota').value = limits.quota;
  get('limit-denied').value = limits.denied[0] ?? '';
  get('limits-readback').textContent = `最低接受 ${limits.quota} / 12 · ${limits.denied.length ? `当前停用 ${limits.denied.join('、')}` : '原牌可用'}`;
  showOld();
}

function showDraw(key) {
  get('draw-source').textContent = key ? `封匣 ${key}` : '实装满四张才可开抽';
  get('start-draw').disabled = !key;
  get('random').disabled = !key;
  get('draw-next').disabled = !round || round.draws.length === 2;
  get('draw-csv').disabled = !round || !round.draws.length;
  get('draw-progress').textContent = round ? `已用抽号 ${round.ticket} · 尚在匣 ${round.remaining.length} 张` : '尚未抽牌';
  get('reveals').innerHTML = round ? round.draws.map(entry => `<li><div><span class="small">第 ${entry.ordinal} 抽</span><b>${entry.key}</b>${face(entry.face)}</div></li>`).join('') : '';
  const result = round && drawResult(round);
  get('draw-status').textContent = ({ hit: '抽验合格', miss: '抽验未合', pending: '待读下一抽' })[result] ?? '';
}

function showGate(key) {
  const current = logs.get(selected);
  get('gate-source').textContent = key ? `封匣 ${key}` : '实装满四张才可接门';
  get('start-gate').disabled = !key;
  get('gate-next').disabled = !current || current.rows.length === 4;
  get('gate-csv').disabled = !current;
  if (selected) get('gate-select').value = selected;
  const old = current && legacy(current);
  get('gate-status').textContent = current ? `${receipt[old.status]}${old.sixteenths === null ? '' : ` · 旧估 ${old.sixteenths}/16`}` : '请先接上封匣';
  get('readings').innerHTML = current?.rows.map(row => `<tr><td>${row.slot}</td><td>${row.id}</td><td>${row.left}</td><td>${row.right ?? '遮盖'}</td><td>${row.open === null ? '待补' : row.open ? '实开' : '实闭'}</td></tr>`).join('') ?? '';
  get('logs').innerHTML = [...logs.values()].map(run => `<li><button data-gate="${run.key}">${gates[run.key].name} · ${run.source.seal} · 实读 ${run.rows.length}/4</button></li>`).join('');
}

function render() {
  const key = stamp();
  showPress(key);
  showDraw(key);
  showGate(key);
}

function handle(action) {
  try {
    action();
    get('message').textContent = '';
    render();
  } catch (error) {
    get('message').textContent = error.message;
  }
}

function download(name, bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

get('origin').innerHTML = Object.entries(origins).map(([key, label]) => `<option value="${key}">${label}</option>`).join('');
get('gate-select').innerHTML = Object.entries(gates).map(([key, gate]) => `<option value="${key}">${gate.name} · ${gate.serial}</option>`).join('');
get('limit-denied').innerHTML = '<option value="">均可用</option>' + Object.keys(cards).map(key => `<option>${key}</option>`).join('');
for (const button of document.querySelectorAll('nav button')) button.addEventListener('click', () => {
  for (const tab of document.querySelectorAll('nav button')) {
    tab.setAttribute('aria-selected', String(tab === button));
    get(tab.dataset.tab).hidden = button !== tab;
  }
});
get('new').addEventListener('click', () => handle(() => {
  pack = emptyPack(get('origin').value, freshLot());
  round = null;
  logs = new Map();
  selected = null;
}));
get('shelf').addEventListener('click', event => {
  const key = event.target.closest('button')?.dataset.card;
  if (key) handle(() => { pack = addCard(pack, key, limits); });
});
get('limits').addEventListener('submit', event => {
  event.preventDefault();
  handle(() => {
    const excluded = get('limit-denied').value;
    limits = readLimits({ cost: get('limit-cost').valueAsNumber, quota: get('limit-quota').valueAsNumber, denied: excluded ? [excluded] : [] });
  });
});
get('start-draw').addEventListener('click', () => handle(() => { round = startDraw(pack, get('draw-ticket').valueAsNumber); }));
get('random').addEventListener('click', () => handle(() => {
  const ticket = fairTicket(() => crypto.getRandomValues(new Uint8Array(1))[0]);
  round = startDraw(pack, ticket);
}));
get('draw-next').addEventListener('click', () => handle(() => { round = drawNext(round); }));
get('start-gate').addEventListener('click', () => handle(() => {
  const key = get('gate-select').value;
  if (!logs.has(key)) logs.set(key, startGate(pack, key));
  selected = key;
}));
get('gate-next').addEventListener('click', () => handle(() => { logs.set(selected, passNext(pack, logs.get(selected))); }));
get('logs').addEventListener('click', event => {
  const key = event.target.closest('button')?.dataset.gate;
  if (key) handle(() => { selected = key; });
});
get('old-png').addEventListener('click', () => get('old-plot').toBlob(blob => download(`${pack.lot}-old.png`, blob, 'image/png')));
get('pack-csv').addEventListener('click', () => download(`${pack.lot}-original.csv`, packCsv(pack), 'text/csv'));
get('draw-csv').addEventListener('click', () => download(`${pack.lot}-draw.csv`, drawCsv(pack, round), 'text/csv'));
get('gate-csv').addEventListener('click', () => download(`${pack.lot}-${selected}-gate.csv`, gateCsv(logs.get(selected)), 'text/csv'));
get('save').addEventListener('click', () => download(`${pack.lot}-shift.json`, JSON.stringify(saveSession(pack, limits, round, [...logs.values()], selected), null, 2), 'application/json'));
get('open').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 256 * 1024) throw new RangeError('班档超出本台容量。');
    const restored = restoreSession(JSON.parse(await file.text()));
    handle(() => {
      ({ pack, limits, round, selected } = restored);
      logs = new Map(restored.logs.map(one => [one.key, one]));
    });
  } catch (error) {
    get('message').textContent = error.message;
  } finally {
    event.target.value = '';
  }
});
render();
