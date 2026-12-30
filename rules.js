// 윷놀이 규칙 (patrickdfg/yut 검증 규칙) — 말판 그래프, 윷 결과, 이동·잡기·업기·완주, 특수 칸 4종
// UI·3D와 무관한 순수 데이터/함수만 둔다. 게임 상태(state)는 JSON으로 복사할 수 있는 보통 객체다.
//
// 말판 그래프
//   좌하단 0번(출발·도착)에서 오른쪽(반시계 방향)으로 1 → 2 → … → 19 → 0 → 완주
//   모서리 5(우하)에서 출발할 때만 지름길: 5 → 21 → 22 → 20 → 23 → 24 → 15 → 16 …
//   모서리 10(우상)에서 출발할 때만 지름길: 10 → 25 → 26 → 20 → 27 → 28 → 0 → 완주
//   20(방)에서 출발: 20 → 27 → 28 → 0 → 완주
//   21·22에서 20을 통과: 20 → 23 → 24 → 15 (직진)
//   25·26에서 20을 통과: 20 → 27 → 28 → 0

export const BOARD_HALF = 5.2; // 윷판 윗면 한 변의 절반(월드 단위)
export const FLAT_PROB = 0.56; // 한 가락이 납작한 면으로 떨어질 확률
export const MAX_SPECIAL_AUTO_CHAIN = 3; // 한 번의 수동 이동에서 연쇄 자동 이동 최대 횟수
export const MIN_TEAMS = 2;
export const MAX_TEAMS = 4;
export const MIN_PIECES = 1;
export const MAX_PIECES = 4;

/* =========================================================================
 * 1. 말판 29칸 좌표 (x: 오른쪽 +, z: 화면 아래(카메라 쪽) +)
 * ========================================================================= */
const S0 = 4.1; // 외곽 모서리의 원점 거리
const STEP = (2 * S0) / 5; // 외곽 한 칸 간격
const round3 = v => Math.round(v * 1000) / 1000;
const P = (x, z) => [round3(x), round3(z)];
const lerpP = (a, b, t) => P(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);

const POS = new Array(29);
POS[0] = P(-S0, S0);
for (let i = 1; i <= 4; i++) POS[i] = P(-S0 + i * STEP, S0);
POS[5] = P(S0, S0);
for (let i = 1; i <= 4; i++) POS[5 + i] = P(S0, S0 - i * STEP);
POS[10] = P(S0, -S0);
for (let i = 1; i <= 4; i++) POS[10 + i] = P(S0 - i * STEP, -S0);
POS[15] = P(-S0, -S0);
for (let i = 1; i <= 4; i++) POS[15 + i] = P(-S0, -S0 + i * STEP);
POS[20] = P(0, 0);
POS[21] = lerpP(POS[5], POS[20], 1 / 3);
POS[22] = lerpP(POS[5], POS[20], 2 / 3);
POS[23] = lerpP(POS[20], POS[15], 1 / 3);
POS[24] = lerpP(POS[20], POS[15], 2 / 3);
POS[25] = lerpP(POS[10], POS[20], 1 / 3);
POS[26] = lerpP(POS[10], POS[20], 2 / 3);
POS[27] = lerpP(POS[20], POS[0], 1 / 3);
POS[28] = lerpP(POS[20], POS[0], 2 / 3);

const NODE_META = [
  { kind: 'start', label: '참먹이', name: '출발·도착' },
  { kind: 'normal', label: '도', name: '하단 1' },
  { kind: 'normal', label: '개', name: '하단 2' },
  { kind: 'normal', label: '걸', name: '하단 3' },
  { kind: 'normal', label: '윷', name: '하단 4' },
  { kind: 'corner', label: '모', name: '우하 모서리' },
  { kind: 'normal', label: '', name: '우측 1' },
  { kind: 'normal', label: '', name: '우측 2' },
  { kind: 'normal', label: '', name: '우측 3' },
  { kind: 'normal', label: '', name: '우측 4' },
  { kind: 'corner', label: '뒷모', name: '우상 모서리' },
  { kind: 'normal', label: '', name: '상단 1' },
  { kind: 'normal', label: '', name: '상단 2' },
  { kind: 'normal', label: '', name: '상단 3' },
  { kind: 'normal', label: '', name: '상단 4' },
  { kind: 'corner', label: '찌모', name: '좌상 모서리' },
  { kind: 'normal', label: '', name: '좌측 1' },
  { kind: 'normal', label: '', name: '좌측 2' },
  { kind: 'normal', label: '', name: '좌측 3' },
  { kind: 'normal', label: '', name: '좌측 4' },
  { kind: 'center', label: '방', name: '중앙 방' },
  { kind: 'diag', label: '', name: '우하 대각 1' },
  { kind: 'diag', label: '', name: '우하 대각 2' },
  { kind: 'diag', label: '', name: '좌상 대각 1' },
  { kind: 'diag', label: '', name: '좌상 대각 2' },
  { kind: 'diag', label: '', name: '우상 대각 1' },
  { kind: 'diag', label: '', name: '우상 대각 2' },
  { kind: 'diag', label: '', name: '좌하 대각 1' },
  { kind: 'diag', label: '', name: '좌하 대각 2' },
];

export const NODES = NODE_META.map((m, id) => ({
  id, x: POS[id][0], z: POS[id][1], kind: m.kind, label: m.label, name: m.name, title: `${id}번 · ${m.name}`,
}));

/* =========================================================================
 * 2. 신앙 특수 칸 4종
 * ========================================================================= */
export const SPECIAL_SPACES = [
  { key: 'gyeongcheon', name: '경천섬', effect: '한번 쉬기', icon: '🏝️', color: '#38bdf8', accent: '#4cc9f0', defaultNode: 7, moveSteps: null },
  { key: 'heaven', name: '황금천국', effect: '앞으로 3칸', icon: '✨', color: '#facc15', accent: '#ffd34d', defaultNode: 13, moveSteps: 3 },
  { key: 'underworld', name: '음부', effect: '뒤로 1칸', icon: '🕳️', color: '#f87171', accent: '#ff5a3c', defaultNode: 17, moveSteps: -1 },
  { key: 'wolmyeong', name: '월명동', effect: '앞으로 2칸', icon: '🪨', color: '#34d399', accent: '#7be8c0', defaultNode: 22, moveSteps: 2 },
];

export const DEFAULT_SPECIAL_POSITIONS = Object.freeze(
  SPECIAL_SPACES.reduce((acc, sp) => { acc[sp.key] = sp.defaultNode; return acc; }, {}),
);

export function getSpecialDef(key) {
  return SPECIAL_SPACES.find(sp => sp.key === key) || null;
}

/* =========================================================================
 * 3. 윷 결과 · 팀
 * ========================================================================= */
export const YUT_RESULTS = Object.freeze({
  '-1': { steps: -1, name: '빽도', desc: '뒤로 1칸', bonus: false, color: '#ff8f7a' },
  1: { steps: 1, name: '도', desc: '앞으로 1칸', bonus: false, color: '#9fd3ff' },
  2: { steps: 2, name: '개', desc: '앞으로 2칸', bonus: false, color: '#8ff0d8' },
  3: { steps: 3, name: '걸', desc: '앞으로 3칸', bonus: false, color: '#ffd9a0' },
  4: { steps: 4, name: '윷', desc: '앞으로 4칸 · 한 번 더!', bonus: true, color: '#ffd34d' },
  5: { steps: 5, name: '모', desc: '앞으로 5칸 · 한 번 더!', bonus: true, color: '#ff7a55' },
});

export const YUT_ORDER = [-1, 1, 2, 3, 4, 5];

export const TEAM_PRESETS = [
  { key: 'cheong', name: '청룡 팀', short: '청', color: '#2563eb', light: '#7db4ff' },
  { key: 'jujak', name: '주작 팀', short: '주', color: '#dc2626', light: '#ff8a8a' },
  { key: 'baekho', name: '백호 팀', short: '백', color: '#0f9d76', light: '#5ce0b8' },
  { key: 'hyeonmu', name: '현무 팀', short: '현', color: '#7c3aed', light: '#c4a0ff' },
];

/* =========================================================================
 * 4. 윷가락 결과
 * ========================================================================= */
// sticks[i] === true → i번 가락의 납작한 면이 위. 0번 가락의 납작한 면에는 빽도 표시가 있다.
export function evaluateSticks(sticks) {
  const flat = sticks.filter(Boolean).length;
  let steps;
  if (flat === 0) steps = 5;
  else if (flat === 4) steps = 4;
  else if (flat === 1 && sticks[0]) steps = -1;
  else if (flat === 1) steps = 1;
  else if (flat === 2) steps = 2;
  else steps = 3;
  return YUT_RESULTS[steps];
}

export function sticksFor(steps) {
  switch (Number(steps)) {
    case -1: return [true, false, false, false];
    case 1: return [false, true, false, false];
    case 2: return [false, true, true, false];
    case 3: return [false, true, true, true];
    case 4: return [true, true, true, true];
    case 5: return [false, false, false, false];
    default: return [false, true, false, false];
  }
}

export function rollSticks(rng = Math.random) {
  const sticks = [0, 1, 2, 3].map(() => rng() < FLAT_PROB);
  return { sticks, ...evaluateSticks(sticks) };
}

/* =========================================================================
 * 5. 게임 상태 만들기
 * ========================================================================= */
export function createGame(opts = {}) {
  const teamCount = Math.min(MAX_TEAMS, Math.max(MIN_TEAMS, Math.round(opts.teamCount ?? 2)));
  const piecesPerTeam = Math.min(MAX_PIECES, Math.max(MIN_PIECES, Math.round(opts.piecesPerTeam ?? 4)));
  const specialPositions = { ...DEFAULT_SPECIAL_POSITIONS };
  if (opts.specialPositions) {
    for (const sp of SPECIAL_SPACES) {
      const v = opts.specialPositions[sp.key];
      if (Number.isInteger(v) && v >= 0 && v < NODES.length) specialPositions[sp.key] = v;
    }
  }
  const names = Array.isArray(opts.teamNames) ? opts.teamNames : [];
  const teams = [];
  for (let t = 0; t < teamCount; t++) {
    const preset = TEAM_PRESETS[t];
    const pieces = [];
    for (let i = 0; i < piecesPerTeam; i++) {
      pieces.push({ id: i, status: 'waiting', nodeId: null, hasLeftStart: false, prevNodeId: null });
    }
    teams.push({
      id: t, key: preset.key, preset, pieces,
      name: String(names[t] ?? '').trim().slice(0, 12) || preset.name,
    });
  }
  return {
    teams,
    currentTeamId: 0,
    skipTurns: new Array(teamCount).fill(0),
    pendingThrows: [],
    selectedThrowId: null,
    throwSeq: 0,
    yutThrowCredits: 0,
    winnerTeamId: null,
    playMode: opts.playMode === 'real' ? 'real' : 'digital',
    specialPositions,
  };
}

export function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

/* =========================================================================
 * 6. 특수 칸 위치
 * ========================================================================= */
export function getSpecialAt(state, nodeId) {
  const n = Number(nodeId);
  for (const sp of SPECIAL_SPACES) {
    if (Number(state.specialPositions[sp.key]) === n) return sp;
  }
  return null;
}

export function getSpecialSteps(sp) {
  return sp && typeof sp.moveSteps === 'number' ? sp.moveSteps : null;
}

export function formatSpecialMoveText(steps) {
  if (typeof steps !== 'number') return '';
  return steps > 0 ? `▶ 앞으로 ${steps}칸!` : `↩ 뒤로 ${Math.abs(steps)}칸!`;
}

// 특수 칸 편집은 모든 말이 대기석에 있고 승자가 없을 때만 (첫 말이 출발하면 잠김, Undo로 전부 대기석이 되면 풀림)
export function canEditSpecial(state) {
  if (!state || state.winnerTeamId !== null) return false;
  for (const team of state.teams) {
    for (const p of team.pieces) if (p.status !== 'waiting') return false;
  }
  return true;
}

// 특수 칸을 nodeId로 옮긴다. 그 칸에 다른 특수 칸이 있으면 서로 자리를 바꾼다.
export function setSpecialPosition(state, key, nodeId) {
  if (!canEditSpecial(state)) return false;
  const n = Number(nodeId);
  if (!Number.isInteger(n) || !NODES[n]) return false;
  const sp = getSpecialDef(key);
  if (!sp) return false;
  const prev = state.specialPositions[key];
  if (prev === n) return false;
  const otherKey = SPECIAL_SPACES.map(s => s.key).find(k => k !== key && state.specialPositions[k] === n);
  state.specialPositions[key] = n;
  if (otherKey) state.specialPositions[otherKey] = prev;
  return true;
}

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function randomizeSpecials(state, rng = Math.random) {
  if (!canEditSpecial(state)) return false;
  const pool = shuffle(NODES.map(n => n.id), rng).slice(0, SPECIAL_SPACES.length);
  SPECIAL_SPACES.forEach((sp, i) => { state.specialPositions[sp.key] = pool[i]; });
  return true;
}

export function resetSpecials(state) {
  if (!canEditSpecial(state)) return false;
  for (const sp of SPECIAL_SPACES) state.specialPositions[sp.key] = sp.defaultNode;
  return true;
}

/* =========================================================================
 * 7. 말길(이동 그래프) — patrickdfg/yut 의 getBoardForwardChain / getMoveTargets 그대로
 * ========================================================================= */
export function getForwardChain(nodeId, hasLeftStart) {
  const n = Number(nodeId);
  const outerTail = (startNext) => {
    const arr = [];
    for (let i = startNext; i <= 19; i++) arr.push(i);
    arr.push(0, 'GOAL');
    return arr;
  };
  if (n === 0) {
    if (hasLeftStart) return ['GOAL']; // 한 바퀴 돌아 0번에 온 말이 양수 윷을 쓰면 0번을 지나 완주
    return outerTail(1);
  }
  if (n === 5) return [21, 22, 20, 23, 24, 15, 16, 17, 18, 19, 0, 'GOAL'];
  if (n === 10) return [25, 26, 20, 27, 28, 0, 'GOAL'];
  if (n === 15) return outerTail(16);
  if (n >= 1 && n <= 19) return outerTail(n + 1);
  if (n === 20) return [27, 28, 0, 'GOAL'];
  if (n === 21) return [22, 20, 23, 24, 15, 16, 17, 18, 19, 0, 'GOAL'];
  if (n === 22) return [20, 23, 24, 15, 16, 17, 18, 19, 0, 'GOAL'];
  if (n === 23) return [24, 15, 16, 17, 18, 19, 0, 'GOAL'];
  if (n === 24) return [15, 16, 17, 18, 19, 0, 'GOAL'];
  if (n === 25) return [26, 20, 27, 28, 0, 'GOAL'];
  if (n === 26) return [20, 27, 28, 0, 'GOAL'];
  if (n === 27) return [28, 0, 'GOAL'];
  if (n === 28) return [0, 'GOAL'];
  return ['GOAL'];
}

// 빽도로 되돌아갈 칸을 직전 칸 정보 없이 계산할 때 쓰는 표
export const BACKDO_FALLBACK = Object.freeze({
  1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6, 8: 7, 9: 8, 10: 9,
  11: 10, 12: 11, 13: 12, 14: 13, 15: 14, 16: 15, 17: 16, 18: 17, 19: 18,
  20: 26, 21: 5, 22: 21, 23: 20, 24: 23, 25: 10, 26: 25, 27: 20, 28: 27,
  0: 19,
});

/**
 * 말 하나가 steps(빽도=-1, 도=1 … 모=5)를 썼을 때의 목적지
 * 반환: null(이동 불가) | { type:'node', nodeId, prevNodeId } | { type:'goal' }
 */
export function getMoveTargets(piece, steps) {
  if (!piece) return null;
  const step = Number(steps);
  if (!Number.isInteger(step) || step === 0) return null;
  if (piece.status === 'finished') return null;

  if (piece.status === 'waiting') {
    if (step < 0) return null; // 대기 중인 말은 빽도로 나올 수 없다
    if (step >= 1 && step <= 5) return { type: 'node', nodeId: step, prevNodeId: step - 1 };
    return null;
  }
  if (piece.status !== 'board' || piece.nodeId === null || piece.nodeId === undefined) return null;

  const cur = Number(piece.nodeId);

  if (step === -1) {
    // 막 출발한 0번(hasLeftStart=false)에서는 빽도 불가
    if (cur === 0 && piece.hasLeftStart !== true) return null;
    let backId = null;
    if (piece.prevNodeId !== null && piece.prevNodeId !== undefined && NODES[piece.prevNodeId]) {
      backId = Number(piece.prevNodeId);
    } else if (BACKDO_FALLBACK[cur] !== undefined) {
      backId = BACKDO_FALLBACK[cur];
    }
    if (backId === null) return null;
    // 빽도로 뒤로 간 뒤에는 직전 칸을 남기지 않는다 — 남기면 연속 빽도에서 앞 칸으로 되돌아가 버린다
    return { type: 'node', nodeId: backId, prevNodeId: null };
  }

  const chain = getForwardChain(cur, piece.hasLeftStart === true);
  const idx = step - 1;
  if (idx >= chain.length - 1) return { type: 'goal' };
  const dest = chain[idx];
  if (dest === 'GOAL') return { type: 'goal' };
  const prev = idx === 0 ? cur : chain[idx - 1];
  return { type: 'node', nodeId: dest, prevNodeId: prev };
}

/** 이동 중 거쳐 가는 칸들(시각 애니메이션용). goal이면 마지막에 완주문으로 넘어간다. */
export function getMovePath(piece, steps) {
  const target = getMoveTargets(piece, steps);
  if (!target) return null;
  const step = Number(steps);
  if (piece.status === 'waiting') {
    return { nodes: target.type === 'goal' ? [] : [target.nodeId], goal: target.type === 'goal', fromNodeId: null };
  }
  const cur = Number(piece.nodeId);
  if (step === -1) return { nodes: [target.nodeId], goal: false, fromNodeId: cur };
  const chain = getForwardChain(cur, piece.hasLeftStart === true);
  const nodes = [];
  let goal = false;
  for (let i = 0; i < step; i++) {
    const c = chain[i];
    if (c === 'GOAL' || c === undefined) { goal = true; break; }
    nodes.push(c);
  }
  return { nodes, goal, fromNodeId: cur };
}

/* =========================================================================
 * 8. 합법 수(legal moves) — 이번 팀이 steps로 움직일 수 있는 서로 다른 수
 * ========================================================================= */
function makeOption(state, team, lead, steps, target, fromNodeId, group) {
  const hitIds = [];
  const joinIds = [];
  if (target.type === 'node') {
    for (const other of state.teams) {
      for (const p of other.pieces) {
        if (p.status !== 'board' || p.nodeId !== target.nodeId) continue;
        if (other.id === team.id) { if (!group.includes(p)) joinIds.push(p.id); }
        else hitIds.push(p.id);
      }
    }
  }
  return {
    pieceId: lead.id,
    pieceIds: group.map(p => p.id),
    fromNodeId, // null = 대기석에서 새로 출발
    steps,
    target,
    hitIds,
    joinIds,
    size: group.length,
  };
}

export function legalMoves(state, teamId, steps) {
  const team = state.teams[teamId];
  if (!team) return [];
  const out = [];

  // 대기 중인 말들은 어느 것을 내보내도 같으므로 한 줄로 합친다
  const waiting = team.pieces.filter(p => p.status === 'waiting');
  if (waiting.length) {
    const t = getMoveTargets(waiting[0], steps);
    if (t) out.push(makeOption(state, team, waiting[0], steps, t, null, [waiting[0]]));
  }

  // 판 위의 말은 같은 칸에 있으면 한 무리(업힌 말)로 함께 움직인다
  const byNode = new Map();
  for (const p of team.pieces) {
    if (p.status !== 'board') continue;
    if (!byNode.has(p.nodeId)) byNode.set(p.nodeId, []);
    byNode.get(p.nodeId).push(p);
  }
  for (const [nodeId, group] of byNode) {
    const t = getMoveTargets(group[0], steps);
    if (!t) continue;
    out.push(makeOption(state, team, group[0], steps, t, nodeId, group));
  }
  return out;
}

export function legalMoveExists(state, teamId, steps) {
  return legalMoves(state, teamId, steps).length > 0;
}

export function stackAt(state, teamId, nodeId) {
  const team = state.teams[teamId];
  if (!team) return [];
  return team.pieces.filter(p => p.status === 'board' && p.nodeId === nodeId);
}

/* =========================================================================
 * 9. 던지기 큐 · 보너스 크레딧 · 턴
 * ========================================================================= */
export function selectedThrow(state) {
  return state.pendingThrows.find(t => t.id === state.selectedThrowId) || state.pendingThrows[0] || null;
}

export function canThrowNow(state) {
  if (!state || state.winnerTeamId !== null) return false;
  return state.pendingThrows.length === 0 || state.yutThrowCredits > 0;
}

/** 윷 결과 하나를 큐에 넣는다. 윷·모(보너스)는 던지기 1회를 더 쓸 수 있게 한다. */
export function applyThrowResult(state, resultOrSteps) {
  const res = typeof resultOrSteps === 'number' ? YUT_RESULTS[resultOrSteps] : YUT_RESULTS[resultOrSteps?.steps];
  if (!res) return null;
  // 다음에 던지는 한 번이 직전 윷·모가 준 보너스를 소모하고, 이번에도 윷·모면 다시 채운다
  if (state.yutThrowCredits > 0) state.yutThrowCredits--;
  if (res.bonus) state.yutThrowCredits++;
  const throwObj = { id: ++state.throwSeq, steps: res.steps, name: res.name, isBonus: !!res.bonus };
  state.pendingThrows.push(throwObj);
  if (!state.pendingThrows.some(t => t.id === state.selectedThrowId)) state.selectedThrowId = throwObj.id;
  return throwObj;
}

export function selectThrow(state, id) {
  if (!state.pendingThrows.some(t => t.id === id)) return false;
  state.selectedThrowId = id;
  return true;
}

export function consumeThrow(state, id) {
  state.pendingThrows = state.pendingThrows.filter(t => t.id !== id);
  if (!state.pendingThrows.some(t => t.id === state.selectedThrowId)) {
    state.selectedThrowId = state.pendingThrows.length ? state.pendingThrows[0].id : null;
  }
}

export function discardThrow(state, id) {
  const t = state.pendingThrows.find(x => x.id === id);
  if (!t) return null;
  consumeThrow(state, id);
  return t;
}

/** 다음 팀으로. 경천섬(한번 쉬기)이 예약된 팀은 건너뛴다. */
export function advanceTurn(state) {
  const n = state.teams.length;
  if (!n || state.winnerTeamId !== null) return { nextTeamId: state.currentTeamId, skipped: [] };
  if (!Array.isArray(state.skipTurns) || state.skipTurns.length !== n) state.skipTurns = new Array(n).fill(0);
  let next = (state.currentTeamId + 1) % n;
  const skipped = [];
  let guard = 0;
  while (guard < n && (state.skipTurns[next] || 0) > 0) {
    state.skipTurns[next] -= 1;
    skipped.push(next);
    next = (next + 1) % n;
    guard++;
  }
  state.currentTeamId = next;
  state.pendingThrows = [];
  state.selectedThrowId = null;
  state.yutThrowCredits = 0;
  return { nextTeamId: next, skipped };
}

/** 남은 윷·보너스 크레딧이 없으면 다음 팀으로 넘긴다. */
export function finishTurnIfNeeded(state) {
  if (!state || state.winnerTeamId !== null) return { advanced: false, skipped: [], nextTeamId: state?.currentTeamId };
  if (state.pendingThrows.length > 0 || state.yutThrowCredits > 0) {
    return { advanced: false, skipped: [], nextTeamId: state.currentTeamId };
  }
  const r = advanceTurn(state);
  return { advanced: true, ...r };
}

/* =========================================================================
 * 10. 이동 실행 — 상태(mover)를 한 걸음씩 진행한다
 *   startMove()  : 큐에서 윷 하나를 소모하고 첫 착지(잡기·업기·특수 칸·완주)를 적용
 *   stepAuto()   : 특수 칸 자동 이동을 한 번 진행
 *   mover.events : 화면 연출에 쓸 사건 목록
 * ========================================================================= */
export function startMove(state, teamId, option) {
  const throwObj = state.pendingThrows.find(t => t.id === option.throwId) || null;
  const mover = {
    teamId,
    throwId: throwObj ? throwObj.id : null,
    steps: option.steps,
    bonusThrow: !!(throwObj && throwObj.isBonus),
    fromNodeId: option.fromNodeId,
    pieceIds: option.pieceIds.slice(),
    chain: 0,
    events: [],
    pendingAuto: null,
    done: false,
  };
  if (throwObj) consumeThrow(state, throwObj.id);
  landAndEvaluate(state, mover, option.target, option.steps === -1);
  return mover;
}

export function stepAuto(state, mover) {
  if (!mover || !mover.pendingAuto || mover.done) return null;
  const { steps, fromNodeId } = mover.pendingAuto;
  mover.pendingAuto = null;
  mover.chain++;
  const team = state.teams[mover.teamId];
  const atNode = team.pieces.filter(p => p.status === 'board' && p.nodeId === fromNodeId && mover.pieceIds.includes(p.id));
  if (atNode.length === 0) { mover.done = true; return null; }
  const target = getMoveTargets(atNode[0], steps);
  if (!target) { mover.done = true; return null; }
  mover.fromNodeId = fromNodeId;
  mover.steps = steps;
  landAndEvaluate(state, mover, target, steps === -1);
  return mover;
}

function landAndEvaluate(state, mover, target, arrivedByBackdo) {
  const team = state.teams[mover.teamId];
  const pieces = mover.pieceIds.map(id => team.pieces.find(p => p.id === id)).filter(p => p && p.status !== 'finished');
  if (pieces.length === 0) { mover.done = true; return; }

  if (target.type === 'goal') {
    pieces.forEach(p => { p.status = 'finished'; p.nodeId = null; p.hasLeftStart = false; p.prevNodeId = null; });
    mover.pendingAuto = null;
    mover.done = true;
    mover.toNodeId = null;
    const finishedCount = team.pieces.filter(p => p.status === 'finished').length;
    const win = finishedCount === team.pieces.length;
    if (win) state.winnerTeamId = team.id;
    mover.pieceIds = [];
    mover.events.push({
      type: 'goal', teamId: team.id, pieceIds: pieces.map(p => p.id), fromNodeId: mover.fromNodeId,
      count: pieces.length, finishedCount, win, total: team.pieces.length,
    });
    return;
  }

  const toNodeId = target.nodeId;
  const prevNodeId = target.prevNodeId ?? null;

  // 상대 말 잡기 → 그 팀 대기석으로
  const captured = [];
  for (const other of state.teams) {
    if (other.id === team.id) continue;
    const victims = other.pieces.filter(p => p.status === 'board' && p.nodeId === toNodeId);
    if (victims.length) {
      victims.forEach(v => { v.status = 'waiting'; v.nodeId = null; v.hasLeftStart = false; v.prevNodeId = null; });
      captured.push({ teamId: other.id, pieceIds: victims.map(v => v.id) });
    }
  }
  // 같은 편 말이 이미 있는 칸이면 업기
  const friendly = team.pieces.filter(p => p.status === 'board' && p.nodeId === toNodeId && !pieces.includes(p));

  if (toNodeId === 0) {
    if (arrivedByBackdo) {
      pieces.forEach(p => { p.status = 'board'; p.nodeId = 0; p.hasLeftStart = false; p.prevNodeId = prevNodeId; });
    } else {
      pieces.forEach(p => { p.status = 'board'; p.nodeId = 0; p.hasLeftStart = true; p.prevNodeId = prevNodeId; });
      friendly.forEach(p => { p.hasLeftStart = true; p.prevNodeId = prevNodeId; });
    }
  } else {
    pieces.forEach(p => { p.status = 'board'; p.nodeId = toNodeId; p.hasLeftStart = true; p.prevNodeId = prevNodeId; });
    friendly.forEach(p => { p.prevNodeId = prevNodeId; });
  }

  // 잡기 보너스: 윷·모(보너스 던지기)로 잡았을 때는 추가 던지기를 겹쳐 주지 않는다
  if (captured.length > 0 && !mover.bonusThrow) state.yutThrowCredits++;

  mover.toNodeId = toNodeId;
  mover.events.push({
    type: captured.length ? 'capture' : friendly.length ? 'stack' : 'move',
    teamId: team.id,
    pieceIds: pieces.map(p => p.id),
    joinedIds: friendly.map(p => p.id),
    captured,
    toNodeId,
    fromNodeId: mover.fromNodeId,
    prevNodeId,
    size: pieces.length + friendly.length,
  });

  // 특수 칸 판정
  const special = getSpecialAt(state, toNodeId);
  if (special) {
    if (special.key === 'gyeongcheon') {
      if (!Array.isArray(state.skipTurns) || state.skipTurns.length !== state.teams.length) {
        state.skipTurns = state.teams.map(() => 0);
      }
      state.skipTurns[team.id] = (state.skipTurns[team.id] || 0) + 1;
    }
    mover.events.push({
      type: 'special', teamId: team.id, nodeId: toNodeId, specialKey: special.key,
      special, autoSteps: getSpecialSteps(special),
    });
    if (typeof special.moveSteps === 'number' && mover.chain < MAX_SPECIAL_AUTO_CHAIN) {
      mover.pendingAuto = { steps: special.moveSteps, fromNodeId: toNodeId };
    }
  }

  // 이후 자동 이동(연쇄)은 이 칸에 모인 말 전체(업힌 말 포함)가 함께 움직인다
  mover.pieceIds = pieces.concat(friendly).map(p => p.id);
  if (!mover.pendingAuto) mover.done = true;
}

/** 한 번의 이동(첫 착지 + 특수 칸 연쇄 자동 이동)을 애니메이션 없이 끝까지 진행한다. (테스트/검증용) */
export function resolveMoveFully(state, teamId, option) {
  const mover = startMove(state, teamId, option);
  let guard = 0;
  while (mover.pendingAuto && guard < 16) { stepAuto(state, mover); guard++; }
  mover.done = true;
  return mover;
}
