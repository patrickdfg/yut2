// 게임 진행: 설정 화면, 팀·차례, 던지기, 말 옮기기(포물선 점프·잡기·업기·특수 칸), UI·연출 연결
import * as rules from './rules.js';
import { S } from './sound.js';
import { createScene } from './scene.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wait = ms => new Promise(r => setTimeout(r, ms));
const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const GOAL_CONF = [0, 2.6, -5.6];

let scene = null;
let state = null;      // 화면에 보이는 상태 (설정 화면에서는 미리보기, 게임 중에는 실제 판)
let live = null;       // 게임 중 설정 화면을 열 때 보관해 두는 판 { state, history }
let history = [];      // 되돌리기 스냅샷 (JSON 문자열)
let view = 'setup';    // 'setup' | 'play'
let inGame = false;
let phase = 'throw';   // 'throw' | 'move' | 'over'
let busy = false;
let options = [];
let charging = null;

const cfg = {
  mode: 'digital',
  teamCount: 2,
  pieces: 4,
  names: rules.TEAM_PRESETS.map(t => t.name),
  specialPositions: { ...rules.DEFAULT_SPECIAL_POSITIONS },
};

/* =========================================================================
 * 시작
 * ========================================================================= */
function boot() {
  try {
    scene = createScene($('cv'));
  } catch (err) {
    console.error(err);
    if (window.__yutShowErr) window.__yutShowErr('이 브라우저에서는 3D(WebGL) 화면을 열지 못했습니다. 다른 브라우저나 기기에서 다시 시도해 주세요.');
    else $('err').hidden = false;
    return;
  }
  window.__yutReady = true;
  scene.setFrameHook(() => S.beat());
  buildStaticUI();
  bindUI();
  openSetup(false);
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(() => layout());
    ro.observe($('teams'));
    ro.observe($('ctl'));
    ro.observe($('fm'));
  }
  addEventListener('resize', layout);
  addEventListener('orientationchange', () => setTimeout(layout, 150));
  layout();
}

function buildStaticUI() {
  $('tae').innerHTML = [['#c92f1c', 0], ['#1f5fb8', 120], ['#f0bf4c', 240]]
    .map(([c, a]) => `<path transform="rotate(${a})" fill="${c}" d="M0 0A20 20 0 0 1 0 -40A40 40 0 0 1 34.64 20A20 20 0 0 1 0 0Z"/>`).join('');
  $('yt').innerHTML = rules.YUT_ORDER.map(steps => {
    const r = rules.YUT_RESULTS[steps];
    const sticks = rules.sticksFor(steps);
    const cells = sticks.map((flat, i) => `<u class="${steps === -1 && i === 0 ? 'x' : flat ? 'f' : ''}"></u>`).join('');
    return `<div><b>${r.name}</b><i>${cells}</i><small>${esc(r.desc.replace(' · 한 번 더!', ' +한번더'))}</small></div>`;
  }).join('');
  $('cntSeg').innerHTML = [2, 3, 4].map(n => `<label><input type="radio" name="teamCount" value="${n}" ${cfg.teamCount === n ? 'checked' : ''}><span>${n}팀</span></label>`).join('');
  $('pcSeg').innerHTML = [2, 3, 4].map(n => `<label><input type="radio" name="pieceCount" value="${n}" ${cfg.pieces === n ? 'checked' : ''}><span>${n}개</span></label>`).join('');
  $('realRes').innerHTML = rules.YUT_ORDER.map(steps => `<button type="button" data-steps="${steps}">${rules.YUT_RESULTS[steps].name}</button>`).join('');
  $('names').innerHTML = rules.TEAM_PRESETS.map((p, i) => `<div class="nm-row" data-team="${i}" style="--c:${p.color}"><span class="nm-dot" aria-hidden="true">${p.short}</span><input type="text" id="nm${i}" maxlength="10" aria-label="${p.name} 이름" value="${esc(cfg.names[i])}"></div>`).join('');
}

/* =========================================================================
 * 설정 화면
 * ========================================================================= */
function openSetup(fromPlay) {
  if (fromPlay && inGame) live = { state, history };
  else live = null;
  view = 'setup';
  inGame = false;
  busy = false;
  if (charging) { cancelAnimationFrame(charging.raf); charging = null; }
  options = [];
  phase = 'throw';
  hideBanner();
  $('big').classList.remove('on');
  state = rules.createGame({
    teamCount: cfg.teamCount, piecesPerTeam: cfg.pieces, teamNames: cfg.names,
    playMode: cfg.mode, specialPositions: cfg.specialPositions,
  });
  history = [];
  $('setup').hidden = false;
  $('teams').hidden = true;
  $('ctl').hidden = true;
  $('bUndo').hidden = true;
  $('bSpecial').hidden = true;
  $('bNew').hidden = true;
  $('spBack').hidden = !live;
  const editable = rules.canEditSpecial(state);
  renderSpecialRows($('spRows'), state.specialPositions, editable, 'setup');
  $('spDef').disabled = $('spRnd').disabled = !editable;
  syncSetupUI();
  scene.clearTargets(); scene.clearSourceRings();
  scene.setFocus(null);
  scene.setActiveTeams(cfg.teamCount);
  scene.setSpecialPositions(state.specialPositions, false);
  scene.buildTokens(state);
  scene.sticksIdle();
  scene.resetView();
  layout();
}

function syncSetupUI() {
  document.querySelectorAll('input[name=mode]').forEach(el => { el.checked = el.value === cfg.mode; });
  $('modeHint').textContent = cfg.mode === 'digital'
    ? '던지기 버튼을 누르고 있으면 힘이 모이고, 떼면 3D 윷가락이 튀어 오릅니다. 결과로 갈 수 있는 빛나는 칸만 고를 수 있어요.'
    : '실제 윷을 던져 나온 결과(빽도~모)를 누르면 3D 윷가락에 그 결과가 나오고, 빛나는 칸으로 말을 옮깁니다.';
  document.querySelectorAll('input[name=teamCount]').forEach(el => { el.checked = +el.value === cfg.teamCount; });
  document.querySelectorAll('input[name=pieceCount]').forEach(el => { el.checked = +el.value === cfg.pieces; });
  document.querySelectorAll('#names .nm-row').forEach(row => { row.classList.toggle('hide', +row.dataset.team >= cfg.teamCount); });
}

function readSetupInputs() {
  const mode = document.querySelector('input[name=mode]:checked');
  if (mode) cfg.mode = mode.value;
  const tc = document.querySelector('input[name=teamCount]:checked');
  if (tc) cfg.teamCount = +tc.value;
  const pc = document.querySelector('input[name=pieceCount]:checked');
  if (pc) cfg.pieces = +pc.value;
  rules.TEAM_PRESETS.forEach((p, i) => { const el = $('nm' + i); if (el) cfg.names[i] = el.value; });
}

function syncPreview() {
  state = rules.createGame({
    teamCount: cfg.teamCount, piecesPerTeam: cfg.pieces, teamNames: cfg.names,
    playMode: cfg.mode, specialPositions: state.specialPositions,
  });
  scene.setActiveTeams(cfg.teamCount);
  scene.buildTokens(state);
  renderSpecialRows($('spRows'), state.specialPositions, rules.canEditSpecial(state), 'setup');
  layout();
}

function backToGame() {
  if (!live) return;
  state = live.state; history = live.history; live = null;
  inGame = true; view = 'play';
  $('setup').hidden = true;
  $('teams').hidden = false;
  $('ctl').hidden = false;
  $('bUndo').hidden = false;
  $('bSpecial').hidden = false;
  $('bNew').hidden = false;
  scene.setActiveTeams(state.teams.length);
  scene.setSpecialPositions(state.specialPositions, false);
  scene.buildTokens(state);
  layout();
  renderAll();
  evaluatePhase();
}

/* =========================================================================
 * 특수 칸 편집 UI
 * ========================================================================= */
function renderSpecialRows(container, positions, enabled, where) {
  container.innerHTML = rules.SPECIAL_SPACES.map(sp => {
    const opts = rules.NODES.map(n => `<option value="${n.id}" ${positions[sp.key] === n.id ? 'selected' : ''}>${esc(n.title)}</option>`).join('');
    return `<div class="sp-row"><span class="sp-ic" aria-hidden="true">${sp.icon}</span><span class="sp-nm"><b>${sp.name}</b><i>${sp.effect}</i></span><select data-sp="${sp.key}" data-where="${where}" aria-label="${sp.name} 위치" ${enabled ? '' : 'disabled'}>${opts}</select></div>`;
  }).join('');
}

function renderAllSpecialUI() {
  const editable = state ? rules.canEditSpecial(state) : false;
  if (state) {
    renderSpecialRows($('spRows'), state.specialPositions, editable, 'setup');
    renderSpecialRows($('spRows2'), state.specialPositions, editable, 'dialog');
  }
  $('spDef').disabled = $('spRnd').disabled = !editable;
  $('spDef2').disabled = $('spRnd2').disabled = !editable;
  $('spLock').textContent = editable
    ? '모든 말이 대기석에 있어 위치를 바꿀 수 있습니다. 다른 특수 칸이 있는 칸을 고르면 서로 자리를 바꿉니다.'
    : '첫 말이 출발해 잠겼습니다. 되돌리기로 모든 말이 대기석에 돌아오면 다시 바꿀 수 있습니다.';
}

function onSpecialsChanged() {
  if (!state) return;
  if (inGame) history = []; // 특수 칸을 바꾸면 이전 되돌리기 기록은 지운다
  cfg.specialPositions = { ...state.specialPositions };
  scene.setSpecialPositions(state.specialPositions);
  renderAllSpecialUI();
  if (inGame) {
    scene.syncTokens(state);
    toast('특수 칸 위치를 옮겼어요');
    renderAll();
  } else {
    layout();
  }
}

/* =========================================================================
 * 게임 시작 · 화면 그리기
 * ========================================================================= */
function startGame() {
  readSetupInputs();
  live = null;
  state = rules.createGame({
    teamCount: cfg.teamCount, piecesPerTeam: cfg.pieces, teamNames: cfg.names,
    playMode: cfg.mode, specialPositions: state ? state.specialPositions : cfg.specialPositions,
  });
  cfg.specialPositions = { ...state.specialPositions };
  history = []; options = []; busy = false; phase = 'throw';
  inGame = true; view = 'play';
  $('setup').hidden = true;
  $('teams').hidden = false;
  $('ctl').hidden = false;
  $('bUndo').hidden = false;
  $('bSpecial').hidden = false;
  $('bNew').hidden = false;
  scene.setActiveTeams(state.teams.length);
  scene.setSpecialPositions(state.specialPositions, false);
  scene.buildTokens(state);
  scene.sticksIdle();
  scene.clearTargets(); scene.clearSourceRings();
  scene.setFocus(null);
  S.on();
  S.gong();
  layout();
  renderAll();
  evaluatePhase();
  banner('🎲', '놀이 시작!', `${state.teams[state.currentTeamId].name}부터 — ${cfg.mode === 'real' ? '실제 윷 결과를 고르세요' : '윷을 던지세요'}`, '#ffd34d');
}

function say(text) { $('say').textContent = text; }

function renderTeams() {
  if (!state) return;
  const box = $('teams');
  box.style.setProperty('--n', state.teams.length);
  box.innerHTML = state.teams.map((t, i) => {
    const preset = t.preset || rules.TEAM_PRESETS[i];
    const dots = t.pieces.map(p => `<s class="${p.status === 'finished' ? 'done' : p.status === 'board' ? 'on' : ''}"></s>`).join('');
    const fin = t.pieces.filter(p => p.status === 'finished').length;
    const skip = (state.skipTurns[i] || 0) > 0 ? `<span class="skip" title="경천섬 — 다음 차례에 한 번 쉬기">🏝️×${state.skipTurns[i]}</span>` : '';
    const now = i === state.currentTeamId && view === 'play' && state.winnerTeamId === null;
    return `<div class="tm${now ? ' now' : ''}" style="--c:${preset.color}">
      <span class="tm-ic" aria-hidden="true">${preset.short}</span>
      <div class="tm-b"><b>${esc(t.name)}</b><i aria-label="완주 ${fin}개">${dots}</i></div>${skip}
    </div>`;
  }).join('');
}

function renderChips() {
  if (!state) return;
  $('chips').innerHTML = state.pendingThrows.map(t => {
    const sel = t.id === state.selectedThrowId;
    const label = t.steps === -1 ? '빽도' : `${t.name} · ${t.steps}칸`;
    return `<button type="button" data-id="${t.id}" aria-pressed="${sel}">${label}${t.isBonus ? ' ✨' : ''}</button>`;
  }).join('');
}

function updateControls() {
  if (!state || view !== 'play') return;
  const real = cfg.mode === 'real';
  const canThrow = !busy && phase !== 'over' && state.winnerTeamId === null && rules.canThrowNow(state);
  $('go').hidden = real;
  $('realRes').hidden = !real;
  $('go').disabled = !canThrow;
  const bonusNow = state.yutThrowCredits > 0 && (phase === 'throw' || state.pendingThrows.length > 0);
  $('goTxt').textContent = bonusNow ? '한 번 더!' : '던지기';
  $('realRes').querySelectorAll('button').forEach(b => { b.disabled = !canThrow; });
  const sel = rules.selectedThrow(state);
  const showDiscard = phase === 'move' && !!sel && !busy;
  $('discard').hidden = !showDiscard;
  if (sel) $('discard').textContent = `'${sel.name}' 버리기`;
  $('bUndo').disabled = busy || history.length === 0;
  $('bSpecial').disabled = false;
  scene.setCurrentTeam(phase === 'over' || state.winnerTeamId !== null ? -1 : state.currentTeamId);
}

let layoutRaf = 0;
function layoutSoon() {
  if (layoutRaf) return;
  layoutRaf = requestAnimationFrame(() => { layoutRaf = 0; layout(); });
}

function renderAll() {
  if (!state) return;
  renderTeams();
  renderChips();
  updateControls();
  layoutSoon();
}

/* =========================================================================
 * 차례 판정
 * ========================================================================= */
function evaluatePhase() {
  if (!state || view !== 'play') return;
  options = [];
  scene.clearTargets();
  scene.clearSourceRings();
  if (state.winnerTeamId !== null) {
    phase = 'over';
    updateControls();
    return;
  }
  const team = state.teams[state.currentTeamId];

  if (state.pendingThrows.length === 0) {
    phase = 'throw';
    if (cfg.mode === 'real') say(`${team.name} — 실제 윷 결과를 고르세요`);
    else if (state.yutThrowCredits > 0) say(`${team.name} — 보너스! 한 번 더 던지세요`);
    else say(`${team.name} 차례 — 윷을 던지세요`);
    renderTeams(); renderChips(); updateControls();
    return;
  }

  phase = 'move';
  let t = rules.selectedThrow(state);
  if (!t || rules.legalMoves(state, state.currentTeamId, t.steps).length === 0) {
    const alt = state.pendingThrows.find(x => rules.legalMoves(state, state.currentTeamId, x.steps).length > 0);
    if (alt) { rules.selectThrow(state, alt.id); t = alt; }
  }
  state.selectedThrowId = t ? t.id : null;
  const legal = t ? rules.legalMoves(state, state.currentTeamId, t.steps) : [];
  options = legal.map(o => ({ ...o, throwId: t.id, steps: t.steps, bonusThrow: !!t.isBonus }));
  renderTeams(); renderChips();
  layoutSoon();
  if (options.length === 0) {
    say(`'${t ? t.name : ''}'으로 움직일 수 있는 말이 없어요 — 버리기를 누르세요`);
    updateControls();
    return;
  }
  scene.showTargets(options.map(o => ({ toNode: o.target.type === 'goal' ? null : o.target.nodeId })));
  const src = [];
  options.forEach(o => o.pieceIds.forEach(id => src.push({ teamId: state.currentTeamId, pieceId: id, index: options.indexOf(o), isWaiting: o.fromNodeId === null })));
  scene.showSourceRings(src);
  const label = t.steps === -1 ? '빽도' : `${t.name}(${t.steps}칸)`;
  if (state.pendingThrows.length > 1) say(`'${label}' — 결과와 옮길 말을 고르세요`);
  else if (options.length === 1) say(`'${label}' — 빛나는 칸을 눌러 이동`);
  else say(`'${label}' — 옮길 말과 빛나는 칸을 고르세요`);
  updateControls();
}

/* =========================================================================
 * 연출 도우미
 * ========================================================================= */
function shout(name, sub, color) {
  const b = $('big');
  b.style.setProperty('--k', color || '#fff');
  b.children[0].textContent = name;
  b.children[1].textContent = sub || '';
  b.classList.remove('on');
  void b.offsetWidth;
  b.classList.add('on');
  return wait(reduced ? 820 : 1050).then(() => b.classList.remove('on'));
}

let bannerTimer = 0;
function banner(icon, title, sub, color, ms = 2200) {
  const el = $('banner');
  el.style.setProperty('--ac', color || '#f0bf4c');
  $('bnIc').textContent = icon || '';
  $('bnT').textContent = title || '';
  $('bnS').textContent = sub || '';
  el.classList.remove('on');
  void el.offsetWidth;
  el.classList.add('on');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => el.classList.remove('on'), ms);
}
function hideBanner() {
  clearTimeout(bannerTimer);
  $('banner').classList.remove('on');
}

let toastTimer = 0;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 2300);
}

/* =========================================================================
 * 던지기
 * ========================================================================= */
function startCharge() {
  if (charging || busy || view !== 'play' || phase === 'over') return;
  if (!state || state.winnerTeamId !== null || !rules.canThrowNow(state)) return;
  S.on();
  charging = { t0: performance.now(), raf: 0, lastSnd: 0 };
  $('go').classList.add('hold');
  scene.setCharging(true);
  const tick = () => {
    if (!charging) return;
    const now = performance.now();
    const p = Math.min(1, (now - charging.t0) / 900);
    $('go').style.setProperty('--p', p.toFixed(3));
    scene.setChargePower(p);
    if (now - charging.lastSnd > 110 + (1 - p) * 180) { charging.lastSnd = now; S.clack(0.12 + p * 0.12); }
    charging.raf = requestAnimationFrame(tick);
  };
  charging.raf = requestAnimationFrame(tick);
}

function endCharge() {
  if (!charging) return 0.4;
  const held = (performance.now() - charging.t0) / 1000;
  cancelAnimationFrame(charging.raf);
  charging = null;
  $('go').classList.remove('hold');
  $('go').style.setProperty('--p', 0);
  scene.setCharging(false);
  return Math.min(1, Math.max(0.34, held));
}

function celebrateResult(res) {
  if (res.bonus) {
    S.gong(); S.drum(1); S.drum(1, 0.16);
    scene.punch(0.24); scene.shake(0.22);
    scene.confetti(70, [0, 2.8, 6.2]);
  } else if (res.steps === -1) {
    S.tone('sawtooth', 300, 110, 0.5, 0.12);
    scene.shake(0.1);
  } else {
    S.drum(0.8); scene.punch(0.08);
  }
}

async function doThrow(pow) {
  if (busy || view !== 'play' || !state || state.winnerTeamId !== null || !rules.canThrowNow(state)) return;
  busy = true;
  updateControls();
  snapshot();
  const roll = rules.rollSticks();
  const res = rules.YUT_RESULTS[roll.steps];
  S.hiss(900, 0.6, 0.3, 0.26);
  scene.setFocus({ target: [0, 1.8, 7.25], zoom: 1.95, pitch: 0.72 });
  await scene.throwSticks(roll.sticks, pow, v => S.clack(v));
  rules.applyThrowResult(state, roll.steps);
  renderChips(); renderTeams();
  celebrateResult(res);
  await shout(res.name, res.desc, res.color);
  scene.setFocus(null);
  busy = false;
  renderAll();
  evaluatePhase();
}

async function doRealResult(steps) {
  if (busy || view !== 'play' || !state || state.winnerTeamId !== null || !rules.canThrowNow(state)) return;
  busy = true;
  updateControls();
  snapshot();
  const res = rules.YUT_RESULTS[steps];
  scene.setFocus({ target: [0, 1.8, 7.25], zoom: 1.95, pitch: 0.72 });
  await scene.throwSticks(rules.sticksFor(steps), 0.62, v => S.clack(v));
  rules.applyThrowResult(state, steps);
  renderChips(); renderTeams();
  celebrateResult(res);
  await shout(res.name, res.desc, res.color);
  scene.setFocus(null);
  busy = false;
  renderAll();
  evaluatePhase();
}

function discardSelected() {
  if (busy || view !== 'play' || phase !== 'move') return;
  const t = rules.selectedThrow(state);
  if (!t) return;
  snapshot();
  rules.discardThrow(state, t.id);
  S.discard();
  toast(`'${t.name}'을(를) 버렸어요`);
  finishTurn();
}

function finishTurn() {
  if (state.winnerTeamId === null && state.pendingThrows.length === 0 && state.yutThrowCredits === 0) {
    const adv = rules.advanceTurn(state);
    if (adv.skipped.length) {
      const names = adv.skipped.map(id => state.teams[id].name).join(', ');
      banner('🏝️', `${names} 한 번 쉬기!`, `→ ${state.teams[adv.nextTeamId].name} 차례`, '#4cc9f0', 2500);
      S.skip();
    } else {
      S.select();
    }
  }
  renderAll();
  evaluatePhase();
}

/* =========================================================================
 * 말 옮기기
 * ========================================================================= */
function snapshot() {
  history.push(JSON.stringify(state));
  if (history.length > 80) history.shift();
  updateControls();
}

function undo() {
  if (busy || view !== 'play' || !history.length || !state) return;
  if (charging) endCharge();
  state = JSON.parse(history.pop());
  options = [];
  scene.clearTargets(); scene.clearSourceRings();
  scene.setFocus(null);
  scene.setSpecialPositions(state.specialPositions, false);
  scene.syncTokens(state);
  S.deok(0.6);
  renderAll();
  evaluatePhase();
  toast(rules.canEditSpecial(state) ? '되돌렸어요 — 특수 칸 위치를 다시 바꿀 수 있어요' : '되돌렸어요');
}

async function hopAlong(teamId, pieceIds, nodes) {
  const refs = pieceIds.map(id => ({ teamId, pieceId: id }));
  for (let i = 0; i < nodes.length; i++) {
    const isLast = i === nodes.length - 1;
    const tos = pieceIds.map((id, j) => isLast ? scene.tokenPos(state, teamId, id) : scene.nodeRest(nodes[i], j));
    const dur = nodes.length > 3 ? 0.17 : 0.24;
    await scene.hopTokens(refs, tos, { dur, arc: 0.74 });
    S.clack(0.3);
    S.pluck(S.note(i + 2 + teamId * 2), 0.2);
    const p = tos[0];
    scene.dust([p[0], p[1] + 0.1, p[2]], 5, ['#ffe08a', '#fff3d0', '#fff'], 1.6, { lifeMin: 0.3, lifeMax: 0.7, size: 0.85 });
  }
}

async function animateLanding(mover, ev, pathInfo) {
  const teamId = mover.teamId;
  const team = state.teams[teamId];
  const refs = (ev.pieceIds || []).map(id => ({ teamId, pieceId: id }));

  if (ev.type === 'goal') {
    if (pathInfo && pathInfo.nodes.length) await hopAlong(teamId, ev.pieceIds, pathInfo.nodes);
    S.goal();
    scene.punch(0.18);
    await scene.animateGoal(refs);
    scene.confetti(80, GOAL_CONF);
    banner('🎉 완주!', `${team.name} ${ev.count > 1 ? `말 ${ev.count}개 한 번에 완주!` : '말 1개 완주!'} (${ev.finishedCount}/${ev.total})`, '#34d399', 2200);
    await wait(1050);
    return;
  }

  if (pathInfo && pathInfo.nodes.length) await hopAlong(teamId, ev.pieceIds, pathInfo.nodes);

  const at = scene.nodeRest(ev.toNodeId, 0);

  if (ev.type === 'capture') {
    const victimRefs = [], victimTos = [];
    let names = '';
    for (const cap of ev.captured) {
      const vt = state.teams[cap.teamId];
      names += (names ? ', ' : '') + `${vt.name} ${cap.pieceIds.length}개`;
      for (const pid of cap.pieceIds) {
        victimRefs.push({ teamId: cap.teamId, pieceId: pid });
        victimTos.push(scene.tokenPos(state, cap.teamId, pid));
      }
    }
    S.capture(); S.gong(); S.drum(1);
    scene.punch(0.38); scene.shake(0.42);
    scene.dust([at[0], at[1] + 0.5, at[2]], 70, ['#ffd34d', '#ff6a4d', '#fff3d0', '#ff8f7a'], 6, { up: 1.3, lifeMin: 0.8, lifeMax: 1.7, size: 1.2 });
    const bonusNote = mover.bonusThrow ? '윷/모로 잡음 — 추가 던지기 없음' : '한 번 더!';
    banner('⚔️', '잡았다!', `${team.name}이(가) ${names} 잡았습니다 · ${bonusNote}`, '#ff6a4d', 2400);
    const sh = shout('잡았다', bonusNote, '#ff6a4d');
    await scene.flyTokens(victimRefs, victimTos, { dur: 0.85, arc: 3.0 });
    if (victimTos[0]) { S.clack(0.45); scene.dust([victimTos[0][0], victimTos[0][1] + 0.2, victimTos[0][2]], 14, ['#ffd34d', '#fff'], 2.2, { lifeMin: 0.3, lifeMax: 0.8 }); }
    await sh;
    renderTeams();
    return;
  }

  scene.dust([at[0], at[1] + 0.12, at[2]], ev.type === 'stack' ? 26 : 10, ['#ffe08a', '#fff3d0', '#f0cd86'], ev.type === 'stack' ? 3.2 : 2.2, { lifeMin: 0.4, lifeMax: 0.9, size: 1 });
  if (ev.type === 'stack') {
    S.stack();
    scene.punch(0.12);
    banner('🤝', '업었다!', `${team.name} 말 ${ev.size}개가 한 무리로 함께 달립니다`, '#f6b73c', 1900);
    scene.popTokens([...ev.pieceIds, ...ev.joinedIds].map(id => ({ teamId, pieceId: id })));
    await wait(460);
  } else {
    S.move(); S.clack(0.25);
  }
}

async function animateSpecialEvent(mover, ev) {
  const sp = ev.special;
  const team = state.teams[mover.teamId];
  const at = scene.nodeRest(ev.nodeId, 0);
  S.special(ev.specialKey);
  scene.fireSpecial(ev.specialKey);
  scene.punch(ev.specialKey === 'underworld' ? 0.28 : 0.2);
  scene.shake(ev.specialKey === 'underworld' ? 0.42 : 0.16);
  scene.setFocus({ target: [at[0], at[1] + 0.4, at[2]], zoom: 1.3, pitch: 0.78 });
  const sub = ev.specialKey === 'gyeongcheon'
    ? `${team.name} — 다음 차례를 한 번 쉽니다`
    : `${team.name} — ${rules.formatSpecialMoveText(ev.autoSteps)} 자동 이동!`;
  banner(sp.icon, `${sp.name}!`, sub, sp.accent, 2200);
  await wait(1050);
  scene.setFocus(null);
  await wait(120);
}

async function doMove(option) {
  if (busy || view !== 'play' || phase !== 'move' || !option) return;
  busy = true;
  scene.clearTargets(); scene.clearSourceRings();
  updateControls();
  snapshot();
  const teamId = state.currentTeamId;
  const team = state.teams[teamId];
  const lead = team.pieces.find(p => p.id === option.pieceId);
  const pathInfo = rules.getMovePath(lead, option.steps);
  const mover = rules.startMove(state, teamId, option);
  renderTeams(); renderChips();

  let eIdx = 0;
  const firstEv = mover.events[eIdx++];
  if (firstEv) await animateLanding(mover, firstEv, pathInfo);

  // 특수 칸 연쇄 자동 이동
  let guard = 0;
  while (guard++ < 12) {
    while (eIdx < mover.events.length) {
      const ev = mover.events[eIdx++];
      if (ev.type === 'special') await animateSpecialEvent(mover, ev);
      else await animateLanding(mover, ev, null);
    }
    if (!mover.pendingAuto) break;
    const auto = mover.pendingAuto;
    const leadPiece = team.pieces.find(p => p.status === 'board' && p.nodeId === auto.fromNodeId && mover.pieceIds.includes(p.id));
    const autoPath = leadPiece ? rules.getMovePath(leadPiece, auto.steps) : null;
    const before = mover.events.length;
    rules.stepAuto(state, mover);
    const ev = mover.events[before];
    if (!ev) break;
    await animateLanding(mover, ev, autoPath);
  }

  scene.syncTokens(state);
  renderTeams(); renderChips();

  if (state.winnerTeamId !== null) {
    busy = false;
    phase = 'over';
    updateControls();
    victory();
    return;
  }

  if (state.pendingThrows.length === 0 && state.yutThrowCredits === 0) {
    const adv = rules.advanceTurn(state);
    if (adv.skipped.length) {
      const names = adv.skipped.map(id => state.teams[id].name).join(', ');
      banner('🏝️', `${names} 한 번 쉬기!`, `→ ${state.teams[adv.nextTeamId].name} 차례`, '#4cc9f0', 2500);
      S.skip();
      await wait(950);
    } else {
      S.select();
    }
  }
  busy = false;
  renderAll();
  evaluatePhase();
}

/* =========================================================================
 * 판 클릭 (레이캐스팅)
 * ========================================================================= */
function pieceOfToken(hit) {
  const team = state?.teams[hit.teamId];
  const piece = team?.pieces.find(p => p.id === hit.pieceId);
  return piece || null;
}

function handleBoardPick(hit) {
  if (!hit || view !== 'play' || phase !== 'move' || busy) return;
  if (hit.kind === 'target') {
    const o = options[hit.index];
    if (o) doMove(o);
    return;
  }
  if (hit.kind === 'token') {
    const piece = pieceOfToken(hit);
    if (!piece) return;
    if (piece.status === 'board' && piece.nodeId !== null) {
      const destOpt = options.find(o => o.target.type === 'node' && o.target.nodeId === piece.nodeId);
      if (destOpt) { doMove(destOpt); return; }
    }
    const srcOpt = options.find(o => (o.fromNodeId === null && piece.status === 'waiting') || o.pieceIds.includes(piece.id));
    if (srcOpt) { doMove(srcOpt); return; }
    toast('지금 결과로는 그 말을 옮길 수 없어요');
    return;
  }
  if (hit.kind === 'node') {
    const o = options.find(x => x.target.type === 'node' && x.target.nodeId === hit.nodeId);
    if (o) { doMove(o); return; }
    const t = rules.selectedThrow(state);
    if (t) toast(`'${t.name}'(${t.steps === -1 ? '빽도' : t.steps + '칸'})로 갈 수 있는 빛나는 칸만 고를 수 있어요`);
  }
}

/* =========================================================================
 * 승리 · 초기화
 * ========================================================================= */
function victory() {
  phase = 'over';
  updateControls();
  S.win();
  scene.confetti(240, GOAL_CONF);
  scene.punch(0.25);
  const w = state.teams[state.winnerTeamId];
  say(`${w.name} 승리! 모든 말이 완주했어요`);
  $('discard').hidden = true;
  banner('🏆', `${w.name} 승리!`, '모든 말이 무사히 완주했습니다', '#ffd34d', 2800);
  let i = 0;
  const iv = setInterval(() => {
    if (view !== 'play') { clearInterval(iv); return; }
    scene.confetti(70);
    S.drum(0.6);
    if (++i >= 4) clearInterval(iv);
  }, 420);
  setTimeout(() => {
    if (view !== 'play' || !state || state.winnerTeamId === null) return;
    $('eT').textContent = `${w.name} 승리!`;
    $('eS').textContent = `모든 말 ${w.pieces.length}개가 완주했습니다.`;
    if (!$('end').open) $('end').showModal();
  }, 1700);
}

// 승리 모달의 '확인 (초기화)' 버튼과 ESC — 같은 설정으로 판을 새로 연다
function restartSame() {
  const dlg = $('end');
  if (dlg.open) dlg.close();
  if (view !== 'play') return;
  state = rules.createGame({
    teamCount: cfg.teamCount, piecesPerTeam: cfg.pieces, teamNames: cfg.names,
    playMode: cfg.mode, specialPositions: cfg.specialPositions,
  });
  history = []; options = []; busy = false; phase = 'throw';
  scene.clearTargets(); scene.clearSourceRings();
  scene.setFocus(null);
  scene.setSpecialPositions(state.specialPositions, false);
  scene.buildTokens(state);
  scene.sticksIdle();
  S.gong();
  layout();
  renderAll();
  evaluatePhase();
  banner('🎲', '새 판 시작!', `${state.teams[state.currentTeamId].name}부터`, '#ffd34d');
}

/* =========================================================================
 * 배치
 * ========================================================================= */
function layout() {
  if (!scene) return;
  const w = innerWidth, h = innerHeight;
  const tall = w / h < 1.1;
  document.body.classList.toggle('tall', tall);
  scene.resize();
  if (view === 'setup') {
    const fm = $('fm');
    const r = fm && !$('setup').hidden ? fm.getBoundingClientRect() : null;
    const side = !tall && w >= 740 && r;
    if (side) scene.setInsets({ l: 6, t: 6, r: Math.max(140, Math.min(w - 140, r.left - 6)), b: h - 6 });
    else scene.setInsets({ l: 0, t: 0, r: w, b: h });
    return;
  }
  // 상단 버튼 줄이 두 줄이 되어도 팀 카드와 겹치지 않게
  const barR = $('bar').getBoundingClientRect();
  if (tall) $('teams').style.top = `${Math.round(barR.bottom + 6)}px`;
  else $('teams').style.top = '';
  const m = $('teams').getBoundingClientRect();
  const c = $('ctl').getBoundingClientRect();
  if (tall) {
    const top = Math.min(h * 0.48, m.bottom + 2);
    const bot = Math.max(h * 0.45, c.top - 4);
    scene.setInsets({ l: 4, t: top, r: w - 4, b: Math.max(top + 120, bot) });
  } else if (w >= 1020 && h >= 620) {
    // 넓은 가로 화면: 팀 카드(왼쪽 위)와 조작부(오른쪽 아래)는 모서리에 띄우고 윷판을 화면 가득
    scene.setInsets({ l: 6, t: 6, r: w - 6, b: h - 6 });
  } else {
    const l = Math.min(w * 0.4, m.right + 4);
    const r = Math.max(l + 160, Math.min(w - 8, c.left - 4));
    scene.setInsets({ l, t: 4, r, b: h - 4 });
  }
}

/* =========================================================================
 * 입력 연결
 * ========================================================================= */
function bindUI() {
  const cv = $('cv');
  let downInfo = null;
  cv.addEventListener('pointerdown', e => {
    if (e.button !== undefined && e.button !== 0) return;
    downInfo = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
  });
  cv.addEventListener('pointerup', e => {
    if (!downInfo || downInfo.id !== e.pointerId) return;
    const moved = Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y);
    const held = performance.now() - downInfo.t;
    downInfo = null;
    if (moved > 8 || held > 650) return; // 시점 회전이거나 길게 누름
    if (view !== 'play' || busy || phase !== 'move') return;
    handleBoardPick(scene.pick(e.clientX, e.clientY));
  });
  cv.addEventListener('pointercancel', () => { downInfo = null; });

  // 던지기 버튼 (누르고 있으면 힘을 모으고, 떼면 던진다)
  const go = $('go');
  go.addEventListener('pointerdown', e => {
    if (go.disabled) return;
    e.preventDefault();
    try { go.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    startCharge();
  });
  go.addEventListener('pointerup', () => {
    if (!charging) return;
    const pow = endCharge();
    doThrow(pow);
  });
  go.addEventListener('pointercancel', () => { if (charging) endCharge(); });
  go.addEventListener('contextmenu', e => e.preventDefault());
  go.addEventListener('click', e => {
    // 화면 읽기 도구/키보드로 누른 경우(detail === 0)
    if (e.detail === 0 && !go.disabled && !charging && !busy && view === 'play' && state && rules.canThrowNow(state)) {
      S.on(); startCharge(); const pow = endCharge(); doThrow(pow);
    }
  });

  addEventListener('keydown', e => {
    if (e.code !== 'Space' && e.code !== 'Enter') return;
    if (view !== 'play' || cfg.mode !== 'digital' || busy || document.querySelector('dialog[open]')) return;
    const ae = document.activeElement;
    if (ae && ae.closest && ae.closest('button, input, select, a, textarea, dialog')) return;
    if (e.code === 'Space') e.preventDefault();
    if (e.repeat || charging) return;
    startCharge();
  });
  addEventListener('keyup', e => {
    if (e.code !== 'Space' && e.code !== 'Enter') return;
    if (!charging) return;
    e.preventDefault();
    const pow = endCharge();
    doThrow(pow);
  });

  $('realRes').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    S.on();
    doRealResult(+b.dataset.steps);
  });
  $('discard').addEventListener('click', discardSelected);
  $('chips').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || busy || view !== 'play' || phase === 'over') return;
    if (rules.selectThrow(state, +b.dataset.id)) { S.select(); evaluatePhase(); }
  });

  $('bView').onclick = () => { S.on(); scene.resetView(); };
  $('bUndo').onclick = () => { S.on(); undo(); };
  $('bSpecial').onclick = () => {
    if (!state) return;
    renderAllSpecialUI();
    $('special').showModal();
  };
  $('bRule').onclick = () => { $('rule').showModal(); $('rule').scrollTop = 0; };
  $('bSnd').onclick = () => {
    S.on();
    S.mode = (S.mode + 2) % 3;
    const full = ['소리 끔', '효과음만', '소리 전체'][S.mode];
    const short = ['끔', '효과음', '전체'][S.mode];
    $('bSnd').innerHTML = `<span class="lf">${full}</span><span class="ls">${short}</span>`;
    $('bSnd').setAttribute('aria-label', full);
    if (S.mode) S.select();
  };
  $('bNew').onclick = () => { hideBanner(); openSetup(true); };
  $('spBack').onclick = backToGame;

  // 특수 칸 선택 변경 (설정 화면·대화상자 공통)
  document.addEventListener('change', e => {
    const sel = e.target && e.target.closest ? e.target.closest('select[data-sp]') : null;
    if (!sel || !state) return;
    S.on();
    if (!rules.setSpecialPosition(state, sel.dataset.sp, +sel.value)) { renderAllSpecialUI(); return; }
    S.select();
    onSpecialsChanged();
  });
  for (const id of ['spDef', 'spDef2']) $(id).onclick = () => { if (state && rules.resetSpecials(state)) { S.on(); S.select(); onSpecialsChanged(); } };
  for (const id of ['spRnd', 'spRnd2']) $(id).onclick = () => { if (state && rules.randomizeSpecials(state)) { S.on(); S.select(); onSpecialsChanged(); } };

  // 설정 폼
  $('fm').addEventListener('change', e => {
    const t = e.target;
    if (!t || !t.name) return;
    if (t.name === 'mode') { cfg.mode = t.value; S.on(); syncSetupUI(); }
    else if (t.name === 'teamCount') { cfg.teamCount = +t.value; syncSetupUI(); syncPreview(); }
    else if (t.name === 'pieceCount') { cfg.pieces = +t.value; syncSetupUI(); syncPreview(); }
  });
  $('fm').addEventListener('input', e => {
    const t = e.target;
    if (t && t.id && /^nm\d$/.test(t.id)) cfg.names[+t.id.slice(2)] = t.value;
  });
  $('fm').addEventListener('submit', e => {
    e.preventDefault();
    S.on();
    startGame();
  });

  // 대화상자
  document.querySelectorAll('[data-x]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });
  document.querySelectorAll('dialog').forEach(d => {
    d.addEventListener('click', e => { if (e.target === d) d.close(); });
  });
  $('end').addEventListener('cancel', e => { e.preventDefault(); restartSame(); });
  $('eOk').addEventListener('click', restartSame);
}

// 디버그·자동 검증용 손잡이 (일반 사용에는 쓰이지 않는다)
window.__yutDebug = {
  get state() { return state; },
  get phase() { return phase; },
  get busy() { return busy; },
  get options() { return options; },
  get view() { return view; },
  get scene() { return scene; },
  refresh() { renderAll(); evaluatePhase(); },
  rules,
};

try { boot(); } catch (err) {
  console.error(err);
  if (window.__yutShowErr) window.__yutShowErr('게임을 시작하지 못했습니다. 새로고침해 주세요.');
}
