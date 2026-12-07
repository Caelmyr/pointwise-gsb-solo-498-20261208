// 蒙右窗抢报 —— 页面控制器（原生 JS，无框架）。
// 同时服务于 index.html 的“蒙右窗”标签页与独立页 blind.html。
import { fairTicket } from './draw.mjs';
import * as B from './blind.mjs';

const AUTOSAVE_KEY = 'twin-blind-v1-autosave';
const COLOR_NAME = { R: '红', B: '蓝' };
const getRoot = () => document.getElementById('blind-root');

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function msText(ms) {
  if (ms == null) return '—';
  return `${Number(ms)}（${new Date(Number(ms)).toLocaleString('zh-CN', { hour12: false })}）`;
}
function msToLocalInput(ms) {
  const d = new Date(Number(ms));
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function download(name, bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function mountBlind(root) {
  if (!root || root.dataset.bdMounted === '1') return;
  root.dataset.bdMounted = '1';

  const initial = loadInitial();
  let session = initial.session;
  let restoredAutosave = initial.restored;
  let draft = null; // 待确认的抢报草稿 {kind:'rush', color}
  let gateRoundId = session.activeId;
  const uiMessage = { text: '', kind: '' };

  function loadInitial() {
    try {
      const raw = localStorage.getItem(AUTOSAVE_KEY);
      if (raw) return { session: B.restoreBlind(JSON.parse(raw)), restored: true };
    } catch { /* 本机暂存损坏时退回新桌 */ }
    return { session: B.createSession({ chipsInitial: 3 }), restored: false };
  }

  function persist() {
    try { localStorage.setItem(AUTOSAVE_KEY, B.serializeSession(session)); } catch { /* 隐私模式等忽略 */ }
  }
  function flash(text, kind = '') {
    uiMessage.text = text;
    uiMessage.kind = kind;
    renderMessage();
  }
  function renderMessage() {
    const node = root.querySelector('[data-bd="message"]');
    if (!node) return;
    node.textContent = uiMessage.text;
    node.className = `bd-msg${uiMessage.kind === 'ok' ? ' bd-msg-ok' : ''}`;
  }

  root.innerHTML = `
  <div class="bd-root">
    <div class="bd-head">
      <div>
        <h2>蒙右窗抢报</h2>
        <p class="bd-sub">依槽实装 R0·R1·X0·B0 原牌 · 第一张两窗全亮 · 第二张只露左窗 · 扶窗一次决定</p>
      </div>
      <div class="bd-btnrow">
        <button class="bd-btn bd-btn-ghost" type="button" data-bd="save">存蒙局档</button>
        <label class="bd-btn bd-btn-ghost bd-file-label" for="bd-file-open">重开蒙局档<input id="bd-file-open" class="bd-file-input" data-bd="file-open" type="file" accept=".json,application/json"></label>
        <a class="bd-btn bd-btn-ghost" href="blind.html" target="_blank" rel="noopener">另页打开 · blind.html</a>
      </div>
    </div>
    <div data-bd="autosave-slot"></div>
    <p class="bd-msg" data-bd="message" role="status" aria-live="polite"></p>

    <section class="bd-panel" aria-label="实装牌架与牌桌">
      <div class="bd-head" style="margin-bottom:.3rem">
        <h3>公开实装牌架（依槽实压，可查看）</h3>
        <div class="bd-btnrow" style="margin:0">
          <label class="bd-sub" for="bd-chips-init">新桌牌筹
            <input id="bd-chips-init" data-bd="chips-init" type="number" min="0" max="99" step="1" value="${session.chipsInitial}" style="width:5.5rem;min-height:2.2rem"> 枚
          </label>
          <button class="bd-btn bd-btn-ghost" type="button" data-bd="install-standard">依槽实装 R0·R1·X0·B0 开新桌</button>
        </div>
      </div>
      <div data-bd="rack"></div>
      <div class="bd-kv" data-bd="table-meta"></div>
    </section>

    <div class="bd-grid" style="margin-top:.9rem">
      <section class="bd-panel" aria-label="抢报牌桌">
        <div class="bd-badges" data-bd="round-badges"></div>
        <div data-bd="stage"></div>
        <div data-bd="evidence"></div>
        <div data-bd="decision"></div>
      </section>

      <div style="display:grid;gap:.9rem;min-width:0">
        <section class="bd-panel bd-host" aria-label="主持人抽号台">
          <h3>主持人抽号台（私有的复演号不进入玩家推荐）</h3>
          <p class="small">开局抽号决定原双抽的取位；玩家在揭窗前看不到复演号与第二张牌号／右窗。</p>
          <div class="bd-form">
            <label>复演抽号 0–11
              <input data-bd="host-ticket" type="number" min="0" max="11" step="1" value="0">
            </label>
            <div class="bd-radio-group" role="radiogroup" aria-label="本轮目标">
              <label class="bd-radio"><input type="radio" name="bd-goal" value="guarantee1" ${session.goal === 'guarantee1' ? 'checked' : ''}>目标一·保底 1</label>
              <label class="bd-radio"><input type="radio" name="bd-goal" value="chase3" ${session.goal === 'chase3' ? 'checked' : ''}>目标二·争 3</label>
            </div>
          </div>
          <div class="bd-btnrow">
            <button class="bd-btn" type="button" data-bd="start-host">用此抽号开新抽局（实抽第一张）</button>
            <button class="bd-btn bd-btn-ghost" type="button" data-bd="start-random">取随机抽号开局</button>
          </div>
          <hr style="border:0;border-top:1px solid #4b3568;margin:.7rem 0">
          <h3>主持人独立复验（另外输入原抽号）</h3>
          <p class="small">与进行中的局无关：用原普通双抽规则复算，仅供主持人核验 R0+R1（号 0）与 R0+X0（号 1）。</p>
          <div class="bd-form">
            <label>原抽号
              <input data-bd="verify-ticket" type="number" min="0" max="11" step="1" value="0">
            </label>
            <button class="bd-btn bd-btn-ghost" type="button" data-bd="verify-run">输入原抽号复验</button>
          </div>
          <div data-bd="verify-out" class="small"></div>
        </section>

        <section class="bd-panel bd-archive" aria-label="蒙局存档">
          <h3>蒙局存档（与原班档并存）</h3>
          <p class="small">「存蒙局档」下载 JSON；在另一个页面打开 blind.html 后用「重开蒙局档」复开。锁报未揭时复开仍保持蒙窗、已报颜色与剩余筹，页面不渲染私档右窗。</p>
          <details class="bd-details">
            <summary>粘贴 JSON 复开 / 复制当前档</summary>
            <div class="bd-archive">
              <textarea data-bd="json-text" placeholder="把蒙局档 JSON 粘贴到这里"></textarea>
              <div class="bd-btnrow">
                <button class="bd-btn bd-btn-ghost" type="button" data-bd="load-json">从粘贴 JSON 复开</button>
                <button class="bd-btn bd-btn-ghost" type="button" data-bd="copy-json">复制当前蒙局档</button>
              </div>
            </div>
          </details>
          <details class="bd-details">
            <summary>本局规则与复演对照</summary>
            <div class="bd-footnote">
              <p>① 标准桌依槽实装 R0(RR,1币)、R1(RR,4币)、X0(RB,0币)、B0(BB,1币)，包号由原封匣规则生成。</p>
              <p>② 抽号 0 的前两张为 <b>R0+R1</b>；抽号 1 为 <b>R0+X0</b>。两次公开证据相同：第一张 R0 两窗全红，第二张仅见左窗红。</p>
              <p>③ 稳收比对两张左窗：两局都同色（红＝红），各记 1 分、不耗筹。</p>
              <p>④ 锁报蓝并实扣 1 筹后揭右窗：号 0 的 R1 右窗为红 → 0 分；号 1 的 X0 右窗为蓝 → 3 分；两局筹都已扣。</p>
              <p>⑤ 决定一次有效，确认前可取消；取消或确认不完整不扣筹。主持人复验号不会传给玩家建议。</p>
              <p>⑥ 赛场普通门只收实得 ≥1；竞速门另需晚于实报封章拍的当地首次揭右窗实读，且真抢报 3，并与包号、两张真牌、同局封章绑定。</p>
            </div>
          </details>
        </section>
      </div>
    </div>

    <section class="bd-panel" style="margin-top:.9rem" aria-label="赛场门" data-bd="gate-panel"></section>
  </div>`;

  const $ = selector => root.querySelector(selector);
  const active = () => B.activeRound(session);

  function renderAutosaveBanner() {
    const slot = $('[data-bd="autosave-slot"]');
    slot.innerHTML = restoredAutosave
      ? `<div class="bd-banner bd-info">已恢复本机自动暂存的蒙局（包号 <code>${esc(session.packSeal)}</code>，共 ${session.rounds.length} 局）。也可用「重开蒙局档」打开下载的存档。
         <span class="bd-btnrow" style="display:inline-flex;margin-left:.6rem"><button class="bd-btn bd-btn-ghost" type="button" data-bd="discard-autosave" style="min-height:2rem;padding:.2rem .6rem">弃用并新开标准桌</button></span></div>`
      : '';
  }

  function renderRack() {
    $('[data-bd="rack"]').innerHTML = `<ul class="bd-rack" style="list-style:none;margin:0;padding:0">${session.pack.pressed.map(card => {
      const round = active();
      const drawn1 = round?.draw.draws[0]?.key === card.key;
      const isCand = round && (round.stage === 'decide' || round.stage === 'locked') &&
        B.compatibleSeconds(session, round).some(c => c.key === card.key);
      const actual2 = round?.revealed && round.draw.draws[1]?.key === card.key;
      const flags = [];
      if (drawn1) flags.push('<span class="bd-rack-flag">第一张已抽</span>');
      if (isCand) flags.push('<span class="bd-rack-flag bd-flag-gold">相容候选</span>');
      if (actual2) flags.push('<span class="bd-rack-flag">实际第二张</span>');
      return `<li class="bd-rack-card ${drawn1 ? 'bd-rack-drawn1' : ''} ${isCand ? 'bd-rack-candidate' : ''} ${actual2 ? 'bd-rack-actual' : ''}">
        ${flags.join('')}
        <span class="small">槽 ${card.slot}</span>
        <b>${esc(card.key)}</b>
        <span class="bd-mini-face">${[...card.face].map(c => `<span class="chip" data-color="${c}">${COLOR_NAME[c]}</span>`).join('')}</span>
        <span class="small">${card.cost} 币</span>
      </li>`;
    }).join('')}</ul>`;
    $('[data-bd="table-meta"]').innerHTML = `
      <dt>原牌匣 / 批次</dt><dd>${esc(session.origin)} · ${esc(session.lot)}</dd>
      <dt>包号（原档封匣）</dt><dd><code>${esc(session.packSeal)}</code></dd>
      <dt>实装总价</dt><dd>${session.pack.cost} / 班限 10 币 · 四槽实压 4/4</dd>
      <dt>剩余牌筹</dt><dd><strong data-bd="chips-balance" style="font-size:1.05rem">${session.chips}</strong> 枚（新桌初始 ${session.chipsInitial}，每次确认抢报实耗 ${B.RUSH_COST}）</dd>`;
  }

  function badge(text, cls) { return `<span class="bd-badge ${cls}">${esc(text)}</span>`; }

  function renderBadges(round) {
    const box = $('[data-bd="round-badges"]');
    if (!round) { box.innerHTML = badge('尚无抽局', 'bd-badge-stage'); return; }
    const goalName = B.GOALS[round.goal]?.name ?? round.goal;
    const stageName = { first: '第一张已全亮', decide: '第二张仅露左窗 · 待扶窗', locked: '已锁报封章 · 右窗蒙着', scored: '已定分' }[round.stage] ?? round.stage;
    let html = badge(`第 ${round.seq} 抽局 · ${round.id}`, 'bd-badge-stage');
    html += badge(goalName, round.goal === 'chase3' ? 'bd-badge-goal3' : 'bd-badge-goal1');
    html += badge(stageName, round.stage === 'locked' ? 'bd-badge-lock' : 'bd-badge-stage');
    if (round.decision?.kind === 'rush') html += badge(`已报${COLOR_NAME[round.decision.color]} · 封章 ${round.decision.seal}`, 'bd-badge-lock');
    if (round.stage === 'scored' && Number.isInteger(round.score)) {
      html += `<span class="bd-badge bd-badge-score bd-score-${round.score}">实得 ${round.score} 分</span>`;
    }
    box.innerHTML = html;
  }

  function windowChip(kind, color, label) {
    if (kind === 'covered') {
      return `<div class="bd-window bd-win-covered"><span class="bd-win-label">${label}</span><span class="bd-win-color">?</span><span class="bd-cover-tag">右窗蒙住</span></div>`;
    }
    return `<div class="bd-window bd-win-${color === 'R' ? 'R' : 'B'}"><span class="bd-win-label">${label}</span><span class="bd-win-color">${COLOR_NAME[color]}</span></div>`;
  }

  function tileFirst(card) {
    return `<div class="bd-tile" data-bd="first-card">
      <span class="bd-tile-tag">第一张 · 两窗全亮（牌号公开）</span>
      <span class="bd-cardid">${esc(card.key)}</span>
      <div class="bd-windows">${windowChip('open', card.face[0], '左窗')}${windowChip('open', card.face[1], '右窗')}</div>
      <span class="bd-tile-note">实抽第 1 张 · 已从实匣离匣</span>
    </div>`;
  }

  function tileSecond(round) {
    if (!round || round.draw.draws.length < 2) {
      return `<div class="bd-tile bd-tile-back">
        <span class="bd-tile-tag">第二张 · 尚未实抽</span>
        <span class="bd-cardid">？？</span>
        <div class="bd-windows">${windowChip('covered', null, '左窗')}${windowChip('covered', null, '右窗')}</div>
        <span class="bd-tile-note">点「抽第二张」从实匣不放回抽取</span>
      </div>`;
    }
    const second = round.draw.draws[1];
    const revealed = round.revealed && round.decision?.kind === 'rush';
    if (revealed) {
      return `<div class="bd-tile" data-bd="second-actual-revealed">
        <span class="bd-tile-tag">第二张 · 已揭右窗（实际牌号）</span>
        <span class="bd-cardid">${esc(second.key)}</span>
        <div class="bd-windows">${windowChip('open', second.face[0], '左窗')}${windowChip('open', second.face[1], '右窗')}</div>
        <span class="bd-tile-note">揭窗时刻 ${esc(msText(round.revealAt))}</span>
      </div>`;
    }
    const note = round.stage === 'locked'
      ? `已锁报${COLOR_NAME[round.decision.color]} · 封章后不可改口；揭窗前不显示实际牌号与右窗`
      : round.stage === 'scored' && round.decision?.kind === 'steady'
        ? '稳收已按两张左窗定分；本局按规则不揭第二张右窗'
        : '只展示左窗；第二张的牌号、右窗与复演号对抢报玩家封存';
    return `<div class="bd-tile bd-tile-mask" data-bd="second-actual">
      <span class="bd-tile-tag">第二张 · 仅示左窗</span>
      <span class="bd-cardid bd-hidden-id" aria-label="第二张牌号隐藏">？？</span>
      <div class="bd-windows">${windowChip('open', second.face[0], '左窗')}${windowChip('covered', null, '右窗')}</div>
      <span class="bd-tile-note">${esc(note)}</span>
    </div>`;
  }

  function renderStage(round) {
    const stage = $('[data-bd="stage"]');
    if (!round) {
      stage.innerHTML = `<div class="bd-stage"><div class="bd-tile bd-tile-back"><span class="bd-tile-tag">第一张</span><span class="bd-cardid">？？</span><div class="bd-windows">${windowChip('covered')}${windowChip('covered')}</div></div>
      <div class="bd-tile bd-tile-back"><span class="bd-tile-tag">第二张</span><span class="bd-cardid">？？</span><div class="bd-windows">${windowChip('covered')}${windowChip('covered')}</div></div></div>
      <p class="bd-sub">请在右侧主持人台输入复演抽号（或取随机号）并开新抽局。</p>`;
      return;
    }
    const first = round.draw.draws[0];
    let actions = '';
    if (round.stage === 'first') {
      actions = `<div class="bd-btnrow" style="justify-content:center"><button class="bd-btn bd-btn-steady" type="button" data-bd="draw-second">从实匣抽第二张（不放回）</button></div>`;
    }
    stage.innerHTML = `<div class="bd-stage">${tileFirst(first)}${tileSecond(round)}</div>${actions}`;
  }

  function renderEvidence(round) {
    const box = $('[data-bd="evidence"]');
    if (!round || round.draw.draws.length < 2) { box.innerHTML = ''; return; }
    const advice = B.adviceForRound(session, round);
    const candHtml = advice.candidates.length
      ? `<div class="bd-table-wrap"><table class="bd-matrix" aria-label="与公开观测相容的实牌">
          <thead><tr><th>相容实牌（公开牌架）</th><th>左窗（公开）</th><th>右窗（作为相容可能）</th><th>说明</th></tr></thead>
          <tbody>${advice.candidates.map(c => `<tr data-bd="candidate-card" data-card="${esc(c.key)}">
            <td class="bd-choice"><b>${esc(c.key)}</b></td>
            <td><span class="bd-win-mini bd-win-${c.left === 'R' ? 'R' : 'B'}">${COLOR_NAME[c.left]}</span></td>
            <td><span class="bd-win-mini bd-win-${c.right === 'R' ? 'R' : 'B'}">${COLOR_NAME[c.right]}</span></td>
            <td class="small">若实际抽到它，第二张即此牌</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="bd-banner bd-warn">当前公开观测下没有相容实牌（档案可能与牌架不一致）。</p>';
    box.innerHTML = `<h3 style="margin-top:.7rem">公开证据与相容实牌</h3>
      <p class="bd-sub">公开证据：第一张 <b>${esc(round.draw.draws[0].key)}</b> 两窗为 ${COLOR_NAME[round.draw.draws[0].face[0]]}／${COLOR_NAME[round.draw.draws[0].face[1]]}（全亮）；第二张仅左窗 <b>${COLOR_NAME[advice.secondLeft]}</b>。以下是与这些观测及公开牌架全部相容的实牌：</p>
      ${candHtml}`;
  }

  function matrixHtml(advice) {
    const cols = advice.candidates.map(c => `<th>${esc(c.key)}<br><span class="small">${c.face.join('')}</span></th>`).join('');
    const rows = advice.choices.map(choice => {
      const cells = choice.rows.map(row => {
        const win = row.score >= 3 || (choice.kind === 'steady' && row.score === 1);
        const lose = row.score === 0;
        return `<td class="${win ? 'bd-cell-win' : lose ? 'bd-cell-lose' : ''}">${row.score} 分<span class="bd-cell-sub">扣筹后余 ${row.balance}</span></td>`;
      }).join('');
      const disabled = !choice.compliant;
      return `<tr class="${disabled ? 'bd-choice-disabled' : ''}">
        <td class="bd-choice">${esc(choice.label)}${choice.cost ? ` <span class="small">耗 ${choice.cost} 筹</span>` : ' <span class="small">不耗筹</span>'}${disabled ? '<br><span class="bd-badge bd-badge-stage">筹不足·不合规</span>' : ''}</td>
        ${cells}
        <td><b>${choice.worst ?? '—'}</b></td>
        <td><b>${choice.best ?? '—'}</b></td>
      </tr>`;
    }).join('');
    return `<div class="bd-table-wrap"><table class="bd-matrix"><thead><tr>
      <th>合规选择</th>${cols}<th>最坏</th><th>最好</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function renderDecision(round) {
    const box = $('[data-bd="decision"]');
    if (!round) { box.innerHTML = ''; return; }

    if (round.stage === 'decide') {
      const advice = B.adviceForRound(session, round);
      const blocks = advice.blocking.map(b => `<div class="bd-banner bd-err" data-bd="goal-block"><b>${esc(b.title)}</b><br>${esc(b.detail)}</div>`).join('');
      const statements = advice.statements.map(s => `<li>${esc(s)}</li>`).join('');
      const confirm = draft?.kind === 'rush' ? `
        <div class="bd-confirm-box" data-bd="confirm-box">
          <p><b>待确认锁报：抢报${COLOR_NAME[draft.color]}。</b>确认后立即实耗 ${B.RUSH_COST} 枚牌筹（${session.chips} → ${session.chips - B.RUSH_COST}），盖上实报封章且不能改口；之后才能揭开真实右窗。</p>
          <div class="bd-btnrow">
            <button class="bd-btn bd-btn-rush-${draft.color === 'R' ? 'r' : 'b'}" type="button" data-bd="confirm-lock">确认封章锁报（扣 ${B.RUSH_COST} 筹）</button>
            <button class="bd-btn bd-btn-ghost" type="button" data-bd="cancel-lock">取消（不扣筹）</button>
          </div>
        </div>` : '';
      box.innerHTML = `
        <h3 style="margin-top:.8rem">扶窗决定（仅此一次）</h3>
        <div class="bd-banner bd-info" data-bd="advice-headline">${esc(advice.headline)}</div>
        <ul class="bd-checks">${statements}</ul>
        ${blocks}
        ${matrixHtml(advice)}
        <div class="bd-btnrow" data-bd="action-row">
          <button class="bd-btn bd-btn-steady" type="button" data-bd="act-steady" ${draft ? 'disabled' : ''}>稳收：两张左窗同色记 1，否则 0 · 不花筹</button>
          <button class="bd-btn bd-btn-rush-r" type="button" data-bd="act-rush-R" ${session.chips < B.RUSH_COST || draft ? 'disabled' : ''} title="${session.chips < 1 ? '剩余牌筹为 0，锁报不合规' : ''}">抢报红：锁色扣 1 筹 · 右窗红得 3</button>
          <button class="bd-btn bd-btn-rush-b" type="button" data-bd="act-rush-B" ${session.chips < B.RUSH_COST || draft ? 'disabled' : ''} title="${session.chips < 1 ? '剩余牌筹为 0，锁报不合规' : ''}">抢报蓝：锁色扣 1 筹 · 右窗蓝得 3</button>
        </div>
        ${confirm}
        <p class="bd-footnote">点抢报按钮只是起草；必须再点「确认封章锁报」才扣筹。取消或确认内容不完整均不扣筹。</p>`;
      return;
    }

    if (round.stage === 'locked' && round.decision?.kind === 'rush') {
      const d = round.decision;
      box.innerHTML = `
        <h3 style="margin-top:.8rem">已封章 · 蒙右窗待揭</h3>
        <div class="bd-banner bd-warn" data-bd="lock-cert">
          <b>实报封章：抢报${COLOR_NAME[d.color]}</b>　封章号 <code>${esc(d.seal)}</code><br>
          封章时刻 <code data-bd="seal-at-ms">${d.sealedAt}</code> ms（${esc(msText(d.sealedAt))}）<br>
          已实耗 ${d.cost} 枚牌筹，当前剩余 <strong>${session.chips}</strong> 枚；同一决定不能改口。
        </div>
        <div class="bd-btnrow">
          <button class="bd-btn bd-btn-steady" type="button" data-bd="reveal">揭开真实右窗并定分</button>
          <button class="bd-btn bd-btn-ghost" type="button" data-bd="save">先存蒙局档，到另页复开再揭</button>
        </div>
        <p class="bd-footnote">存档里虽含私档真值，但复开后的玩家页面在揭窗前只呈现蒙窗、已报颜色与剩余筹。</p>`;
      return;
    }

    if (round.stage === 'scored') {
      const d = round.decision;
      let summary = '';
      if (d.kind === 'steady') {
        summary = `稳收定分：两张左窗${d.leftSame ? '同色' : '异色'}（${COLOR_NAME[round.draw.draws[0].face[0]]} 对 ${COLOR_NAME[round.draw.draws[1].face[0]]}）→ <b>${round.score} 分</b>；未耗牌筹，第二张右窗按规则不揭。`;
      } else {
        const second = round.draw.draws[1];
        const hit = round.score === B.RUSH_SCORE;
        summary = `抢报${COLOR_NAME[d.color]}${hit ? '命中' : '未中'}：实际第二张 <b>${esc(second.key)}</b>，右窗为 ${COLOR_NAME[second.face[1]]} → <b>${round.score} 分</b>；揭窗时刻 ${esc(msText(round.revealAt))}。`;
      }
      box.innerHTML = `
        <h3 style="margin-top:.8rem">本局已定分，可交赛场门</h3>
        <div class="bd-banner ${round.score >= 1 ? 'bd-ok' : 'bd-err'}" data-bd="final-summary">${summary}</div>
        <div class="bd-btnrow">
          <button class="bd-btn" type="button" data-bd="next-round">按当前目标与主持抽号开下一抽局</button>
          <a class="bd-btn bd-btn-ghost" href="#bd-gate-anchor">去赛场门验门 ↓</a>
        </div>`;
      return;
    }
    box.innerHTML = '';
  }

  function checksHtml(checks) {
    return `<ul class="bd-checks">${checks.map(c => `<li><span class="${c.ok ? 'bd-ok' : 'bd-no'}">${c.ok ? '✓' : '✗'}</span><span><b>${esc(c.label)}</b><br><span class="small">${esc(c.detail)}</span></span></li>`).join('')}</ul>`;
  }
  function verdictPill(result) {
    return `<span class="bd-verdict-pill bd-verdict-${result.status === 'accept' ? 'accept' : result.status === 'reject' ? 'reject' : 'pending'}" data-bd="verdict-pill">${esc(result.verdict)}</span>`;
  }

  function renderGate() {
    const panel = $('[data-bd="gate-panel"]');
    if (!session.rounds.length) {
      panel.innerHTML = `<h3 id="bd-gate-anchor">赛场门</h3><p class="bd-sub">还没有已定分的抽局；完成一局后在此交门。普通门收实得 ≥1；竞速门还要当地独立首次揭右窗实读。</p>`;
      return;
    }
    if (!session.rounds.some(r => r.id === gateRoundId)) gateRoundId = session.activeId ?? session.rounds.at(-1).id;
    const round = session.rounds.find(r => r.id === gateRoundId) ?? session.rounds.at(-1);
    const normal = B.evaluateNormal(round);
    const race = B.evaluateRace(session, round);
    const isRush3 = round.decision?.kind === 'rush' && round.revealed && round.score === 3;
    const read = round.raceRead;
    const gateSettled = round.stage === 'scored';
    const stageLabel = { first: '第一张已抽', decide: '蒙窗待决', locked: '已锁报待揭', scored: '已定分' }[round.stage] ?? round.stage;
    const pairText = gateSettled ? round.draw.draws.map(d => d.key).join(' + ') : '定分交门后才显示';
    const gateNote = round.decision?.kind === 'steady'
      ? '这是得 1 分的稳收局：可过普通门，竞速门退（无抢报 3 与首次揭窗拍资格）。'
      : round.stage === 'scored' && round.decision?.kind === 'rush' && round.score !== 3
        ? '本局抢报未中得 0 分：普通门与竞速门均退。'
        : round.stage !== 'scored'
          ? '本局尚未已定分：先在牌桌完成决定与（抢报的）揭窗，再到此处登记竞速实读。'
          : '';

    panel.innerHTML = `
      <div class="bd-head"><h3 id="bd-gate-anchor">赛场门</h3>
        <label class="bd-sub">交门抽局
          <select class="bd-round-pick" data-bd="gate-round" style="min-height:2.5rem;margin-left:.4rem">
            ${session.rounds.map(r => {
              const st = { first: '第一张已抽', decide: '蒙窗待决', locked: '已锁报待揭', scored: '已定分' }[r.stage] ?? r.stage;
              const decisionLabel = r.decision?.kind === 'steady' ? '稳收' : r.decision?.kind === 'rush' ? `抢报${COLOR_NAME[r.decision.color]}` : '未决定';
              return `<option value="${esc(r.id)}" ${r.id === round.id ? 'selected' : ''}>第 ${r.seq} 局 · ${B.GOALS[r.goal]?.name.split(' · ')[0] ?? r.goal} · ${decisionLabel} · ${r.stage === 'scored' ? `${r.score} 分` : st}</option>`;
            }).join('')}
          </select>
        </label>
      </div>
      <div class="bd-gate-grid">
        <article class="bd-gate-card bd-gate-normal" data-bd="normal-gate">
          <h3>普通门</h3>
          <p class="small">只收实得至少 1 分的已定分局；不要求揭右窗或照片。</p>
          <div class="bd-btnrow"><button class="bd-btn" type="button" data-bd="normal-run">交普通门验门</button></div>
          <div style="display:flex;gap:.8rem;align-items:center;flex-wrap:wrap">
            ${verdictPill(normal)}
            <div data-bd="normal-reasons">${normal.reasons.map(r => `<p class="small">${esc(r)}</p>`).join('')}</div>
          </div>
        </article>

        <article class="bd-gate-card bd-gate-race" data-bd="race-gate">
          <h3>竞速门</h3>
          <p class="small">还需<b>当地独立实读的首次揭右窗拍</b>：实读时刻必须<b>严格晚于</b>实报封章拍，且本局真的抢报到 3；实读绑定原档包号、两张真牌与同局封章，不能改分或挪用他局实读。</p>
          <div class="bd-kv">
            <dt>包号（原档）</dt><dd><code>${esc(round.packSeal)}</code></dd>
            <dt>两张真牌</dt><dd data-bd="gate-pair">${gateSettled ? `<code>${esc(pairText)}</code>` : `<span class="small">${esc(pairText)}（蒙窗未揭，不提前公开实际第二张）</span>`}</dd>
            <dt>同局封章</dt><dd>${round.decision?.seal ? `<code>${esc(round.decision.seal)}</code> · 封章 <code data-bd="seal-at-ms">${round.decision.sealedAt ?? '—'}</code> ms` : '—（本局尚无实报封章）'}</dd>
          </div>
          <div class="bd-form">
            <label>实拍拍号 <input data-bd="read-photo" type="text" maxlength="64" value="${esc(read?.photoId ?? '')}" placeholder="如 LOCAL-READ-001"></label>
            <label>首次揭窗实读时刻（本地）<input data-bd="read-at" type="datetime-local" step="1" value="${read?.readAt ? msToLocalInput(read.readAt) : ''}"></label>
            <label>实读毫秒 <input data-bd="read-at-ms" type="number" step="1" value="${read?.readAt ?? ''}" placeholder="封章后更晚"></label>
            <label>实读右窗
              <select data-bd="read-right">
                <option value="">未记录颜色</option>
                <option value="R" ${read?.rightRead === 'R' ? 'selected' : ''}>红</option>
                <option value="B" ${read?.rightRead === 'B' ? 'selected' : ''}>蓝</option>
              </select>
            </label>
          </div>
          <div class="bd-btnrow">
            <button class="bd-btn" type="button" data-bd="race-register" ${!isRush3 ? 'disabled' : ''}>登记当地实读并验竞速门</button>
            <button class="bd-btn bd-btn-ghost" type="button" data-bd="read-after" ${!round.decision?.sealedAt ? 'disabled' : ''}>填：封章后 +1 秒</button>
            <button class="bd-btn bd-btn-ghost" type="button" data-bd="read-equal" ${!round.decision?.sealedAt ? 'disabled' : ''}>填：等于封章时刻</button>
            <button class="bd-btn bd-btn-danger-ghost" type="button" data-bd="race-clear">清除实读（按未读处理）</button>
          </div>
          <p class="bd-footnote" data-bd="read-hint"></p>
          <div style="display:flex;gap:.8rem;align-items:flex-start;flex-wrap:wrap;margin-top:.4rem">
            ${verdictPill(race)}
            <div style="min-width:16rem;flex:1" data-bd="race-detail">
              ${race.checks.length ? checksHtml(race.checks) : `<p class="small">${race.reasons.map(r => esc(r)).join('<br>')}</p>`}
              ${race.reasons.length && race.checks.length ? `<p class="small">${race.reasons.map(esc).join('<br>')}</p>` : ''}
            </div>
          </div>
          ${gateNote ? `<p class="bd-banner ${round.decision?.kind === 'steady' ? 'bd-warn' : round.stage === 'scored' ? 'bd-err' : 'bd-info'}" style="margin-bottom:0">${esc(gateNote)}</p>` : ''}
        </article>
      </div>`;
    updateReadHint();
  }

  function readFormValues() {
    const msNode = $('[data-bd="read-at-ms"]');
    const dtNode = $('[data-bd="read-at"]');
    let readAt = Number(msNode?.value);
    if (!Number.isFinite(readAt) || msNode?.value === '') {
      readAt = dtNode?.value ? Date.parse(dtNode.value) : NaN;
    }
    return {
      photoId: $('[data-bd="read-photo"]')?.value ?? '',
      readAt,
      rightRead: $('[data-bd="read-right"]')?.value ?? '',
    };
  }
  function fillReadTime(ms) {
    const msNode = $('[data-bd="read-at-ms"]');
    const dtNode = $('[data-bd="read-at"]');
    if (msNode) msNode.value = String(ms);
    if (dtNode) dtNode.value = msToLocalInput(ms);
    updateReadHint();
  }
  function updateReadHint() {
    const hint = $('[data-bd="read-hint"]');
    const round = active() && session.rounds.find(r => r.id === gateRoundId);
    if (!hint || !round?.decision?.sealedAt) return;
    const { readAt } = readFormValues();
    if (!Number.isFinite(readAt)) { hint.textContent = `实报封章拍 = ${round.decision.sealedAt} ms；请输入更晚的实读时刻。`; return; }
    const delta = readAt - round.decision.sealedAt;
    hint.textContent = delta > 0 ? `实读比封章晚 ${delta} ms（满足严格晚于）。`
      : delta === 0 ? '实读时刻与封章相等：不满足“必须晚于”，竞速门将退。'
        : `实读比封章早 ${-delta} ms：竞速门将退。`;
  }

  function render() {
    renderAutosaveBanner();
    renderRack();
    const round = active();
    renderBadges(round);
    renderStage(round);
    renderEvidence(round);
    renderDecision(round);
    renderGate();
    renderMessage();
  }

  function commit(next, text, kind = 'ok') {
    session = next;
    if (!session.rounds.some(r => r.id === gateRoundId)) gateRoundId = session.activeId;
    draft = null;
    persist();
    render();
    if (text) flash(text, kind);
  }

  // ---------- 事件委托 ----------
  root.addEventListener('click', event => {
    const node = event.target.closest('[data-bd]');
    if (!node || !root.contains(node)) return;
    const action = node.dataset.bd;
    try {
      switch (action) {
        case 'save': {
          download(`${session.lot}-blind.json`, B.serializeSession(session), 'application/json');
          flash('蒙局档已下载；可在另页 blind.html 用「重开蒙局档」复开。', 'ok');
          break;
        }
        case 'discard-autosave': {
          if (session.rounds.length && !window.confirm('弃用当前蒙局并新开标准桌？本机暂存与当前页面状态会被清空（已下载的存档不受影响）。')) break;
          const chips = Number($('[data-bd="chips-init"]')?.value ?? 3);
          session = B.createSession({ chipsInitial: Number.isInteger(chips) && chips >= 0 ? chips : 3 });
          gateRoundId = session.activeId; draft = null; restoredAutosave = false;
          try { localStorage.removeItem(AUTOSAVE_KEY); } catch { /* ignore */ }
          persist(); render(); flash('已新开标准桌：R0·R1·X0·B0 依槽实装。', 'ok');
          break;
        }
        case 'install-standard': {
          if (session.rounds.length && !window.confirm('按牌筹初始值重新依槽实装 R0·R1·X0·B0 并开新桌？当前所有抽局将从本页清除（请先存盘）。')) break;
          const rawChips = Number($('[data-bd="chips-init"]')?.value);
          const chips = Number.isInteger(rawChips) && rawChips >= 0 && rawChips <= 99 ? rawChips : 3;
          session = B.createSession({ chipsInitial: chips });
          gateRoundId = session.activeId; draft = null; restoredAutosave = false;
          persist(); render();
          flash(`已走原装牌流程依槽实装 ${B.STANDARD_KEYS.join('、')}，包号 ${session.packSeal}；牌筹 ${chips} 枚。`, 'ok');
          break;
        }
        case 'start-host':
        case 'next-round': {
          const ticket = Number($('[data-bd="host-ticket"]').value);
          const goal = root.querySelector('input[name="bd-goal"]:checked')?.value ?? 'guarantee1';
          const started = B.startRound(session, { ticket, goal, source: 'host' });
          gateRoundId = started.activeId;
          commit(started, `主持人抽号已受理，第 ${started.rounds.length} 抽局已实抽第一张（两窗全亮）；复演号已封存，不进入玩家证据与推荐。`);
          break;
        }
        case 'start-random': {
          const ticket = fairTicket(() => crypto.getRandomValues(new Uint8Array(1))[0]);
          const goal = root.querySelector('input[name="bd-goal"]:checked')?.value ?? 'guarantee1';
          const started = B.startRound(session, { ticket, goal, source: 'random' });
          gateRoundId = started.activeId;
          commit(started, `随机抽号已开第 ${started.rounds.length} 局并实抽第一张。`, 'ok');
          break;
        }
        case 'verify-run': {
          const ticket = Number($('[data-bd="verify-ticket"]').value);
          const result = B.hostRehearsal(session, ticket);
          $('[data-bd="verify-out"]').innerHTML = `<div class="bd-banner bd-info" style="margin:.3rem 0">主持人复验（不参与推荐）：抽号 <b>${result.ticket}</b> → 包号 ${esc(result.packSeal)}<br>${result.draws.map(d => `第 ${d.ordinal} 抽 <b>${esc(d.key)}</b> 两窗 ${d.face.map(c => COLOR_NAME[c]).join('／')}（原槽 ${d.slot}，取位 ${d.take + 1}）`).join('<br>')}</div>`;
          break;
        }
        case 'draw-second': {
          const next = B.drawSecond(session, active()?.id);
          commit(next, '第二张已从实匣不放回抽出：页面只展示其左窗；牌号、右窗与复演号已封存。');
          break;
        }
        case 'act-steady': {
          const next = B.confirmDecision(session, active().id, { kind: 'steady' });
          commit(next, '已选择稳收并定分；决定不可改口。', 'ok');
          break;
        }
        case 'act-rush-R':
        case 'act-rush-B': {
          const color = action === 'act-rush-R' ? 'R' : 'B';
          if (session.chips < B.RUSH_COST) { flash('剩余牌筹为 0，抢报锁报不合规；请改用稳收或开新桌。', 'err'); break; }
          draft = { kind: 'rush', color };
          render();
          break;
        }
        case 'cancel-lock': {
          draft = null;
          render();
          flash('已取消锁报草稿，未扣牌筹；仍可重新选择。');
          break;
        }
        case 'confirm-lock': {
          const next = B.confirmDecision(session, active().id, draft);
          const color = draft?.color;
          commit(next, `已封章锁报${COLOR_NAME[color]}并实扣 1 筹；现在可以揭开真实右窗。`, 'ok');
          break;
        }
        case 'reveal': {
          const next = B.revealRight(session, active().id);
          const round = B.activeRound(next);
          commit(next, round.score === 3 ? `揭窗完成：抢报命中，本局实得 3 分！` : `揭窗完成：抢报未中，本局实得 0 分；筹已扣。`, round.score === 3 ? 'ok' : 'err');
          break;
        }
        case 'normal-run': {
          const round = session.rounds.find(r => r.id === gateRoundId);
          const result = B.evaluateNormal(round);
          flash(`普通门验门结果：${result.verdict} —— ${result.reasons.join(' ')}`, result.code === 'accept' ? 'ok' : 'err');
          renderGate();
          break;
        }
        case 'race-register': {
          const roundId = gateRoundId;
          const values = readFormValues();
          const next = B.registerRaceRead(session, roundId, values);
          session = next; persist();
          const round = session.rounds.find(r => r.id === roundId);
          const result = B.evaluateRace(session, round);
          render();
          flash(`竞速门结果：${result.verdict} —— ${result.reasons.join(' ')}`, result.code === 'accept' ? 'ok' : result.code === 'pending' ? '' : 'err');
          break;
        }
        case 'race-clear': {
          const next = B.clearRaceRead(session, gateRoundId);
          commit(next, '已清除当地实读记录，竞速门按「未读 · 待补」处理。');
          break;
        }
        case 'read-after': {
          const round = session.rounds.find(r => r.id === gateRoundId);
          if (round?.decision?.sealedAt != null) fillReadTime(round.decision.sealedAt + 1000);
          break;
        }
        case 'read-equal': {
          const round = session.rounds.find(r => r.id === gateRoundId);
          if (round?.decision?.sealedAt != null) fillReadTime(round.decision.sealedAt);
          break;
        }
        case 'copy-json': {
          const text = B.serializeSession(session);
          if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => flash('当前蒙局档 JSON 已复制。', 'ok')).catch(() => flash('复制失败，请用「存蒙局档」下载。', 'err'));
          else { $('[data-bd="json-text"]').value = text; flash('已把 JSON 放入文本框，可手动复制。'); }
          break;
        }
        case 'load-json': {
          const text = $('[data-bd="json-text"]')?.value?.trim();
          if (!text) { flash('请先粘贴蒙局档 JSON。', 'err'); break; }
          try {
            session = B.restoreBlind(JSON.parse(text));
            gateRoundId = session.activeId; draft = null; restoredAutosave = false;
            persist(); render();
            flash(`粘贴复开成功：包号 ${session.packSeal}，${session.rounds.length} 局，剩余筹 ${session.chips}。`, 'ok');
          } catch (error) { flash(error.message, 'err'); }
          break;
        }
        default:
          break;
      }
    } catch (error) {
      flash(error.message || String(error), 'err');
    }
  });

  root.addEventListener('change', event => {
    const node = event.target.closest('[data-bd]');
    if (!node) return;
    if (node.dataset.bd === 'gate-round') {
      gateRoundId = node.value;
      renderGate();
      return;
    }
    if (node.dataset.bd === 'file-open') {
      const file = node.files?.[0];
      if (!file) return;
      if (file.size > 512 * 1024) { flash('蒙局档超出 512KB 容量。', 'err'); node.value = ''; return; }
      file.text().then(text => {
        session = B.restoreBlind(JSON.parse(text));
        gateRoundId = session.activeId; draft = null; restoredAutosave = false;
        persist(); render();
        flash(`蒙局档已在本页复开：包号 ${session.packSeal}；当前局阶段保持，剩余牌筹 ${session.chips}。`, 'ok');
      }).catch(error => flash(error.message || String(error), 'err')).finally(() => { node.value = ''; });
    }
  });

  root.addEventListener('input', event => {
    if (event.target.dataset.bd === 'read-at-ms' || event.target.dataset.bd === 'read-at') updateReadHint();
  });

  render();
}

const root = getRoot();
if (root) {
  mountBlind(root);
  // 从原页面以 index.html#blind 深链进入时，自动切到蒙右窗标签（原导航处理器负责显隐）。
  if (location.hash === '#blind') {
    document.querySelector('nav button[data-tab="blind"]')?.click();
  }
}
