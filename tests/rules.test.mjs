// rules.js 핵심 규칙 스모크/유닛 테스트 — node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../rules.js';

function game(opts = {}) {
  return R.createGame({ teamCount: 2, piecesPerTeam: 2, ...opts });
}
// 말을 원하는 칸에 직접 놓는다 (테스트 준비용)
function place(state, teamId, pieceId, nodeId, extra = {}) {
  const p = state.teams[teamId].pieces[pieceId];
  p.status = 'board';
  p.nodeId = nodeId;
  p.hasLeftStart = extra.hasLeftStart ?? true;
  p.prevNodeId = extra.prevNodeId ?? null;
  return p;
}
function moveWith(state, teamId, steps, pick) {
  const throwObj = R.applyThrowResult(state, steps);
  const opts = R.legalMoves(state, teamId, steps);
  // 기본은 판 위의 말(대기석이 아닌 수)을 고른다
  const opt = pick ? pick(opts) : (opts.find(o => o.fromNodeId !== null) || opts[0]);
  assert.ok(opt, `${steps}칸으로 움직일 수 있는 수가 있어야 한다`);
  const mover = R.startMove(state, teamId, { ...opt, throwId: throwObj.id, bonusThrow: throwObj.isBonus });
  let guard = 0;
  while (mover.pendingAuto && guard < 16) { R.stepAuto(state, mover); guard++; }
  return mover;
}

test('윷가락 결과 판정: 빽도·도·개·걸·윷·모', () => {
  assert.equal(R.evaluateSticks([false, false, false, false]).steps, 5); // 모
  assert.equal(R.evaluateSticks([true, true, true, true]).steps, 4); // 윷
  assert.equal(R.evaluateSticks([true, false, false, false]).steps, -1); // 0번 가락만 납작 = 빽도
  assert.equal(R.evaluateSticks([false, true, false, false]).steps, 1); // 도
  assert.equal(R.evaluateSticks([false, true, true, false]).steps, 2); // 개
  assert.equal(R.evaluateSticks([false, true, true, true]).steps, 3); // 걸
  assert.equal(R.evaluateSticks([true, true, true, true]).bonus, true);
  assert.equal(R.evaluateSticks([false, false, false, false]).bonus, true);
  assert.equal(R.evaluateSticks([false, true, false, false]).bonus, false);
  for (const s of R.YUT_ORDER) assert.equal(R.evaluateSticks(R.sticksFor(s)).steps, s);
});

test('말판 좌표: 좌하단(0)에서 오른쪽(반시계)으로 진행', () => {
  const n = id => R.NODES[id];
  assert.ok(n(0).x < 0 && n(0).z > 0, '0번은 좌하단');
  for (let i = 1; i <= 4; i++) {
    assert.equal(n(i).z, 4.1, `${i}번은 하단 변`);
    assert.ok(n(i).x > n(i - 1).x, `${i}번은 오른쪽으로`);
  }
  assert.ok(n(5).x > 0 && n(5).z > 0); // 우하 모서리
  assert.ok(n(10).x > 0 && n(10).z < 0); // 우상
  assert.ok(n(15).x < 0 && n(15).z < 0); // 좌상
  assert.equal(n(20).x, 0); assert.equal(n(20).z, 0); // 중앙 방
  // 외곽 한 바퀴: 0→1→…→19→0 (모서리 5·10은 지름길로 빠진다)
  for (let i = 0; i <= 18; i++) {
    if (i === 5 || i === 10) continue;
    const p = { status: 'board', nodeId: i, hasLeftStart: i !== 0, prevNodeId: null };
    const t = R.getMoveTargets(p, 1);
    assert.deepEqual(t, { type: 'node', nodeId: i + 1, prevNodeId: i });
  }
  assert.equal(R.getMoveTargets({ status: 'board', nodeId: 5, hasLeftStart: true, prevNodeId: 4 }, 1).nodeId, 21);
  assert.equal(R.getMoveTargets({ status: 'board', nodeId: 10, hasLeftStart: true, prevNodeId: 9 }, 1).nodeId, 25);
  const back = R.getMoveTargets({ status: 'board', nodeId: 19, hasLeftStart: true, prevNodeId: 18 }, 1);
  assert.deepEqual(back, { type: 'node', nodeId: 0, prevNodeId: 19 });
});

test('지름길: 5 → 21.., 10 → 25(26).., 20(방)', () => {
  const board = (nodeId, extra = {}) => ({ status: 'board', nodeId, hasLeftStart: true, prevNodeId: null, ...extra });
  assert.equal(R.getMoveTargets(board(5), 1).nodeId, 21);
  assert.equal(R.getMoveTargets(board(5), 3).nodeId, 20);
  assert.equal(R.getMoveTargets(board(5), 4).nodeId, 23); // 5 → 21,22,20,23 (20에서 직진)
  assert.equal(R.getMoveTargets(board(5), 5).nodeId, 24);
  assert.equal(R.getMoveTargets(board(10), 1).nodeId, 25);
  assert.equal(R.getMoveTargets(board(10), 2).nodeId, 26);
  assert.equal(R.getMoveTargets(board(10), 3).nodeId, 20);
  assert.equal(R.getMoveTargets(board(10), 4).nodeId, 27); // 10 → 25,26,20,27
  assert.equal(R.getMoveTargets(board(10), 5).nodeId, 28);
  assert.equal(R.getMoveTargets(board(20), 1).nodeId, 27);
  assert.equal(R.getMoveTargets(board(20), 3).nodeId, 0);
  assert.equal(R.getMoveTargets(board(20), 4).type, 'goal');
  assert.equal(R.getMoveTargets(board(22), 1).nodeId, 20);
  assert.equal(R.getMoveTargets(board(22), 2).nodeId, 23);
  assert.equal(R.getMoveTargets(board(26), 1).nodeId, 20);
  assert.equal(R.getMoveTargets(board(26), 2).nodeId, 27);
  assert.equal(R.getMoveTargets(board(15), 1).nodeId, 16);
});

test('빽도 연속 이동: 6→5→4→3, 직전 칸이 없으면 표로 후퇴', () => {
  const state = game();
  const p = place(state, 0, 0, 6, { prevNodeId: 5 });
  const stepsSeq = [];
  let back = R.getMoveTargets(p, -1);
  assert.equal(back.nodeId, 5);
  assert.equal(back.prevNodeId, null, '빽도 후에는 직전 칸을 남기지 않는다');
  p.nodeId = back.nodeId; p.prevNodeId = back.prevNodeId;
  back = R.getMoveTargets(p, -1);
  assert.equal(back.nodeId, 4);
  p.nodeId = back.nodeId; p.prevNodeId = back.prevNodeId;
  back = R.getMoveTargets(p, -1);
  assert.equal(back.nodeId, 3);

  // 실제 이동 흐름으로도 6→5→4→3
  const g = game();
  const q = place(g, 0, 0, 6, { prevNodeId: 5 });
  for (const expect of [5, 4, 3]) {
    const mover = moveWith(g, 0, -1);
    assert.equal(mover.events[0].toNodeId, expect);
    assert.equal(q.nodeId, expect);
    assert.equal(g.pendingThrows.length, 0);
  }
});

test('빽도: 대기 말뿐이면 이동 불가(버리기), 출발 직후 0번에서도 불가', () => {
  const g = game();
  assert.equal(R.legalMoves(g, 0, -1).length, 0);
  R.applyThrowResult(g, -1);
  assert.equal(R.legalMoves(g, 0, -1).length, 0);
  assert.equal(R.discardThrow(g, g.pendingThrows[0].id).steps, -1);
  assert.equal(g.pendingThrows.length, 0);

  const g2 = game();
  const p = place(g2, 0, 0, 0, { hasLeftStart: false, prevNodeId: null });
  assert.equal(R.getMoveTargets(p, -1), null, '출발 직후 0번에서는 빽도 불가');
  assert.equal(R.getMoveTargets({ status: 'waiting' }, -1), null, '대기 말은 빽도로 못 나온다');
});

test('완주 조건: 한 바퀴 돌아 0번을 지나칠 때만 (hasLeftStart)', () => {
  const board = (nodeId, hasLeftStart = true, prevNodeId = null) => ({ status: 'board', nodeId, hasLeftStart, prevNodeId });
  assert.equal(R.getMoveTargets(board(0, true), 1).type, 'goal');
  assert.deepEqual(R.getMoveTargets(board(0, false), 1), { type: 'node', nodeId: 1, prevNodeId: 0 });
  assert.deepEqual(R.getMoveTargets(board(19), 1), { type: 'node', nodeId: 0, prevNodeId: 19 });
  assert.equal(R.getMoveTargets(board(19), 2).type, 'goal');
  assert.equal(R.getMoveTargets(board(16), 4).nodeId, 0, '16+윷 = 0번 도착');
  assert.equal(R.getMoveTargets(board(16), 5).type, 'goal', '16+모 = 0번을 지나 완주');
  assert.equal(R.getMoveTargets(board(17), 5).type, 'goal');
  assert.equal(R.getMoveTargets(board(26), 4).nodeId, 0); // 26→20→27→28→0
  assert.equal(R.getMoveTargets(board(26), 5).type, 'goal'); // 26→20→27→28→0→GOAL
  assert.equal(R.getMoveTargets(board(28), 1).nodeId, 0);
  assert.equal(R.getMoveTargets(board(28), 2).type, 'goal');

  // 빽도로 0번에 돌아온 말은 아직 출발 전 → 0번에서 양수 윷으로 완주 불가
  const g = game({ piecesPerTeam: 1 });
  const p = place(g, 0, 0, 1, { hasLeftStart: true, prevNodeId: 0 });
  moveWith(g, 0, -1);
  assert.equal(p.nodeId, 0);
  assert.equal(p.hasLeftStart, false);
  assert.equal(R.getMoveTargets(p, 1).nodeId, 1);

  // 완주 → 팀 승리
  const w = game({ piecesPerTeam: 1 });
  const q = place(w, 0, 0, 19, { hasLeftStart: true, prevNodeId: 18 });
  moveWith(w, 0, 1); // 19→0
  assert.equal(q.nodeId, 0);
  assert.equal(w.winnerTeamId, null);
  moveWith(w, 0, 1); // 0→완주
  assert.equal(q.status, 'finished');
  assert.equal(w.winnerTeamId, 0);
});

test('업기: 같은 팀 말이 만나면 한 무리로 함께 움직인다', () => {
  const g = game({ piecesPerTeam: 3 });
  place(g, 0, 0, 2, { prevNodeId: 1 });
  // 대기 말 1을 개(2)로 내보내면 2번에서 업는다
  const throwObj = R.applyThrowResult(g, 2);
  const opts = R.legalMoves(g, 0, 2);
  const waitingOpt = opts.find(o => o.fromNodeId === null);
  assert.ok(waitingOpt);
  assert.deepEqual(waitingOpt.joinIds, [0]);
  const mover = R.startMove(g, 0, { ...waitingOpt, throwId: throwObj.id });
  assert.equal(mover.events[0].type, 'stack');
  assert.equal(mover.events[0].size, 2);
  assert.deepEqual(R.stackAt(g, 0, 2).map(p => p.id), [0, 1]);

  // 다음 도(1)로는 업힌 두 말이 함께 3번으로
  const opts3 = R.legalMoves(g, 0, 1);
  const stackOpt = opts3.find(o => o.fromNodeId === 2);
  assert.ok(stackOpt);
  assert.deepEqual(stackOpt.pieceIds.sort(), [0, 1]);
  const t2 = R.applyThrowResult(g, 1);
  const m2 = R.startMove(g, 0, { ...stackOpt, throwId: t2.id });
  assert.equal(m2.events[0].toNodeId, 3);
  assert.deepEqual(R.stackAt(g, 0, 3).map(p => p.id), [0, 1]);
});

test('잡기: 상대 말은 대기석으로, 도로 잡으면 한 번 더 던질 수 있다', () => {
  const g = game();
  place(g, 0, 0, 8, { prevNodeId: 7 });
  place(g, 1, 0, 9, { prevNodeId: 8 });
  const throwObj = R.applyThrowResult(g, 1); // 도: 8 → 9
  const opt = R.legalMoves(g, 0, 1).find(o => o.fromNodeId === 8);
  assert.deepEqual(opt.hitIds, [0]);
  const mover = R.startMove(g, 0, { ...opt, throwId: throwObj.id });
  assert.equal(mover.events[0].type, 'capture');
  assert.equal(mover.events[0].captured[0].teamId, 1);
  const victim = g.teams[1].pieces[0];
  assert.equal(victim.status, 'waiting');
  assert.equal(victim.nodeId, null);
  assert.equal(g.teams[0].pieces[0].nodeId, 9);
  assert.equal(g.yutThrowCredits, 1, '도로 잡았으니 추가 던지기 1회');

  // 그 보너스 던지기(도)까지 쓰고 나면 다음 팀으로 넘어간다
  const throw2 = R.applyThrowResult(g, 1);
  assert.equal(g.yutThrowCredits, 0);
  const opt2 = R.legalMoves(g, 0, 1).find(o => o.fromNodeId === 9);
  R.startMove(g, 0, { ...opt2, throwId: throw2.id });
  const adv = R.finishTurnIfNeeded(g);
  assert.equal(adv.advanced, true);
  assert.equal(g.currentTeamId, 1);
});

test('윷·모로 잡을 때는 추가 던지기 보너스를 겹쳐 주지 않는다', () => {
  const g = game();
  place(g, 0, 0, 12, { prevNodeId: 11 });
  place(g, 1, 0, 16, { prevNodeId: 15 });
  const throwObj = R.applyThrowResult(g, 4); // 윷 (보너스)
  assert.equal(g.yutThrowCredits, 1);
  const opt = R.legalMoves(g, 0, 4).find(o => o.target.type === 'node' && o.target.nodeId === 16);
  assert.ok(opt && opt.hitIds.length === 1);
  const mover = R.startMove(g, 0, { ...opt, throwId: throwObj.id });
  assert.equal(mover.events[0].type, 'capture');
  assert.equal(mover.bonusThrow, true);
  assert.equal(g.yutThrowCredits, 1, '윷 자체가 준 1회만 — 잡기 보너스는 더하지 않음');
  assert.equal(g.pendingThrows.length, 0);
  const adv = R.finishTurnIfNeeded(g);
  assert.equal(adv.advanced, false, '보너스 던지기가 남아 아직 팀이 바뀌지 않는다');
  // 다시 던져 도가 나오면 크레딧 소모 → 다음 이동 후 팀 교대
  const t2 = R.applyThrowResult(g, 1);
  assert.equal(g.yutThrowCredits, 0);
  const o2 = R.legalMoves(g, 0, 1)[0];
  R.startMove(g, 0, { ...o2, throwId: t2.id });
  assert.equal(R.finishTurnIfNeeded(g).advanced, true);
});

test('특수 칸 · 경천섬: 착지하면 다음 차례를 한 번 건너뛴다', () => {
  const g = game({ piecesPerTeam: 2 });
  assert.equal(g.specialPositions.gyeongcheon, 7);
  assert.equal(g.specialPositions.heaven, 13);
  assert.equal(g.specialPositions.underworld, 17);
  assert.equal(g.specialPositions.wolmyeong, 22);
  place(g, 0, 0, 6, { prevNodeId: 5 });
  const mover = moveWith(g, 0, 1);
  assert.equal(mover.events[0].toNodeId, 7);
  const spEv = mover.events.find(e => e.type === 'special');
  assert.equal(spEv.specialKey, 'gyeongcheon');
  assert.equal(spEv.autoSteps, null);
  assert.equal(g.skipTurns[0], 1);
  assert.equal(g.pendingThrows.length, 0);

  // 팀0 차례 끝 → 팀1. 팀1이 던지고 이동을 마치면 팀0은 쉬고 다시 팀1
  const adv1 = R.finishTurnIfNeeded(g);
  assert.equal(adv1.advanced, true);
  assert.equal(g.currentTeamId, 1);
  const t = R.applyThrowResult(g, 1);
  const o = R.legalMoves(g, 1, 1)[0];
  R.startMove(g, 1, { ...o, throwId: t.id });
  const adv2 = R.finishTurnIfNeeded(g);
  assert.equal(adv2.advanced, true);
  assert.deepEqual(adv2.skipped, [0]);
  assert.equal(g.currentTeamId, 1);
  assert.equal(g.skipTurns[0], 0);
});

test('특수 칸 · 황금천국: 착지하면 앞으로 3칸 자동 이동', () => {
  const g = game();
  place(g, 0, 0, 12, { prevNodeId: 11 });
  const mover = moveWith(g, 0, 1); // 12 → 13(황금천국) → +3 → 16
  assert.equal(mover.events[0].toNodeId, 13);
  assert.equal(mover.events[1].type, 'special');
  assert.equal(mover.events[1].specialKey, 'heaven');
  assert.equal(mover.events[1].autoSteps, 3);
  const land2 = mover.events[2];
  assert.equal(land2.type, 'move');
  assert.equal(land2.toNodeId, 16);
  assert.equal(g.teams[0].pieces[0].nodeId, 16);
  assert.equal(g.teams[0].pieces[0].prevNodeId, 15);
  assert.equal(mover.chain, 1);
  assert.equal(mover.done, true);
});

test('특수 칸 · 음부: 착지하면 뒤로 1칸 자동 후퇴', () => {
  const g = game();
  place(g, 0, 0, 16, { prevNodeId: 15 });
  const mover = moveWith(g, 0, 1); // 16 → 17(음부) → -1 → 16
  assert.equal(mover.events[0].toNodeId, 17);
  const spEv = mover.events[1];
  assert.equal(spEv.specialKey, 'underworld');
  assert.equal(spEv.autoSteps, -1);
  assert.equal(mover.events[2].toNodeId, 16);
  assert.equal(g.teams[0].pieces[0].nodeId, 16);

  // 빽도로 17에 떨어져도 자동 후퇴
  const g2 = game();
  place(g2, 0, 0, 18, { prevNodeId: 17 });
  const m2 = moveWith(g2, 0, -1); // 18 → 17(음부, 빽도 착지) → -1 → 16
  assert.equal(m2.events[0].toNodeId, 17);
  assert.equal(m2.events.find(e => e.type === 'special').specialKey, 'underworld');
  assert.equal(g2.teams[0].pieces[0].nodeId, 16);
});

test('특수 칸 · 월명동: 착지하면 앞으로 2칸 자동 이동 (대각선 지름길 위)', () => {
  const g = game();
  place(g, 0, 0, 21, { prevNodeId: 5 });
  assert.equal(g.specialPositions.wolmyeong, 22);
  const mover = moveWith(g, 0, 1); // 21 → 22(월명동) → +2 → 20 → 23
  assert.equal(mover.events[0].toNodeId, 22);
  assert.equal(mover.events[1].specialKey, 'wolmyeong');
  assert.equal(mover.events[1].autoSteps, 2);
  assert.equal(mover.events[2].toNodeId, 23);
  assert.equal(g.teams[0].pieces[0].nodeId, 23);
});

test('자동 이동 중 잡기: 원래 윷이 보너스(윷·모)면 추가 던지기를 겹쳐 주지 않는다', () => {
  // 자동 이동 중 잡기 + 보너스 윷
  const h = game({ specialPositions: { gyeongcheon: 7, heaven: 12, underworld: 17, wolmyeong: 22 } });
  place(h, 0, 0, 8, { prevNodeId: 7 });
  place(h, 1, 0, 15, { prevNodeId: 14 });
  const th = R.applyThrowResult(h, 4); // 윷: 8 → 12(황금천국) → +3 → 15에서 잡기
  assert.equal(h.yutThrowCredits, 1);
  const oh = R.legalMoves(h, 0, 4).find(o => o.fromNodeId === 8);
  const mh = R.resolveMoveFully(h, 0, { ...oh, throwId: th.id, bonusThrow: true });
  const capEv = mh.events.find(e => e.type === 'capture');
  assert.ok(capEv, '자동 이동 중 잡기');
  assert.equal(capEv.toNodeId, 15);
  assert.equal(h.teams[1].pieces[0].status, 'waiting');
  assert.equal(h.yutThrowCredits, 1, '윷이 준 보너스 1회만 유지');

  // 같은 자동 이동 잡기라도 도(비보너스)로 잡았으면 보너스 1회가 더해진다
  const k = game({ specialPositions: { gyeongcheon: 7, heaven: 12, underworld: 17, wolmyeong: 22 } });
  place(k, 0, 0, 11, { prevNodeId: 10 });
  place(k, 1, 0, 15, { prevNodeId: 14 });
  const tk = R.applyThrowResult(k, 1); // 도: 11 → 12(황금천국) → +3 → 15 잡기
  assert.equal(k.yutThrowCredits, 0);
  const ok = R.legalMoves(k, 0, 1).find(o => o.fromNodeId === 11);
  const mk = R.resolveMoveFully(k, 0, { ...ok, throwId: tk.id, bonusThrow: false });
  assert.equal(mk.events.filter(e => e.type === 'capture').length, 1);
  assert.equal(k.yutThrowCredits, 1, '도로 잡았으니 추가 던지기 1회');
});

test('연쇄 자동 이동 상한 3회', () => {
  // 3 → 4(월명동 +2) → 6(황금천국 +3) → 9(음부 -1) → 8 : 자동 이동 3번이면 멈춘다
  const g = game({ specialPositions: { gyeongcheon: 20, heaven: 6, underworld: 9, wolmyeong: 4 } });
  place(g, 0, 0, 3, { prevNodeId: 2 });
  const mover = moveWith(g, 0, 1);
  const specials = mover.events.filter(e => e.type === 'special').map(e => e.specialKey);
  assert.deepEqual(specials, ['wolmyeong', 'heaven', 'underworld']);
  assert.equal(mover.chain, 3);
  assert.equal(g.teams[0].pieces[0].nodeId, 8);
  assert.equal(mover.done, true);
  assert.equal(mover.pendingAuto, null);

  // 3연쇄: heaven=12(+3)→15, wolmyeong=15(+2)→17, underworld=17(-1)→16
  const g2 = game({ specialPositions: { gyeongcheon: 7, heaven: 12, underworld: 17, wolmyeong: 15 } });
  place(g2, 0, 0, 11, { prevNodeId: 10 });
  const m2 = moveWith(g2, 0, 1);
  assert.deepEqual(m2.events.filter(e => e.type === 'special').map(e => e.specialKey), ['heaven', 'wolmyeong', 'underworld']);
  assert.equal(m2.chain, 3);
  assert.equal(g2.teams[0].pieces[0].nodeId, 16);
  assert.equal(m2.done, true);

  // 한도(3)에 닿은 상태에서 또 특수 칸에 닿아도 다음 자동 이동을 예약하지 않는다
  const g3 = game({ specialPositions: { gyeongcheon: 7, heaven: 12, underworld: 17, wolmyeong: 15 } });
  place(g3, 0, 0, 11, { prevNodeId: 10 });
  R.applyThrowResult(g3, 1);
  const o3 = R.legalMoves(g3, 0, 1).find(o => o.fromNodeId === 11);
  const m3 = R.startMove(g3, 0, { ...o3, throwId: g3.pendingThrows[0].id });
  m3.chain = R.MAX_SPECIAL_AUTO_CHAIN;
  R.stepAuto(g3, m3); // 12 → +3 → 15 (월명동)
  assert.equal(g3.teams[0].pieces[0].nodeId, 15);
  assert.equal(m3.pendingAuto, null);
  assert.equal(m3.done, true);
  assert.equal(R.stepAuto(g3, m3), null);
});

test('특수 칸 위치 편집: 시작 전에만 이동·교환·랜덤·복원, 첫 말 출발 후 잠금', () => {
  const g = game();
  assert.equal(R.canEditSpecial(g), true);
  assert.equal(R.setSpecialPosition(g, 'gyeongcheon', 3), true);
  assert.equal(g.specialPositions.gyeongcheon, 3);
  // 다른 특수 칸이 있는 칸으로 옮기면 자리 교환
  assert.equal(R.setSpecialPosition(g, 'gyeongcheon', 13), true);
  assert.equal(g.specialPositions.gyeongcheon, 13);
  assert.equal(g.specialPositions.heaven, 3);
  assert.equal(R.resetSpecials(g), true);
  assert.deepEqual(g.specialPositions, R.DEFAULT_SPECIAL_POSITIONS);
  let seed = 7;
  const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  assert.equal(R.randomizeSpecials(g, rng), true);
  const vals = R.SPECIAL_SPACES.map(sp => g.specialPositions[sp.key]);
  assert.equal(new Set(vals).size, 4, '서로 다른 칸');
  vals.forEach(v => assert.ok(v >= 0 && v < R.NODES.length));

  // 첫 말이 출발하면 잠금, Undo로 전부 대기석으로 돌아오면 해제
  assert.equal(R.resetSpecials(g), true);
  place(g, 0, 0, 3);
  assert.equal(R.canEditSpecial(g), false);
  assert.equal(R.setSpecialPosition(g, 'gyeongcheon', 3), false);
  g.teams[0].pieces[0].status = 'waiting';
  g.teams[0].pieces[0].nodeId = null;
  assert.equal(R.canEditSpecial(g), true);
});

test('특수 칸은 옮긴 자리에서 작동한다', () => {
  const g = game({ specialPositions: { gyeongcheon: 2, heaven: 5, underworld: 8, wolmyeong: 11 } });
  place(g, 0, 0, 1, { prevNodeId: 0 });
  const mover = moveWith(g, 0, 1); // 1 → 2(경천섬 이동됨)
  assert.equal(mover.events.find(e => e.type === 'special').specialKey, 'gyeongcheon');
  assert.equal(g.skipTurns[0], 1);
  const g2 = game({ specialPositions: { gyeongcheon: 2, heaven: 5, underworld: 20, wolmyeong: 11 } });
  place(g2, 0, 0, 4, { prevNodeId: 3 });
  const m2 = moveWith(g2, 0, 1); // 4 → 5(황금천국 +3: 모서리라 지름길) → 20(방, 음부 -1) → 22
  assert.deepEqual(m2.events.filter(e => e.type === 'special').map(e => e.specialKey), ['heaven', 'underworld']);
  assert.equal(g2.teams[0].pieces[0].nodeId, 22);
});

test('상태 스냅샷(되돌리기)은 JSON 복사로 이전 판을 그대로 복원한다', () => {
  const g = game();
  const snap = JSON.stringify(g);
  place(g, 0, 0, 5, { prevNodeId: 4 });
  const mover = moveWith(g, 0, 1); // 잡기 없음 → 5(모서리)→지름길 21
  assert.equal(g.teams[0].pieces[0].nodeId, 21);
  const restored = JSON.parse(snap);
  assert.equal(restored.teams[0].pieces[0].status, 'waiting');
  assert.equal(restored.pendingThrows.length, 0);
  assert.equal(R.canEditSpecial(restored), true);
  assert.ok(mover);
});

test('실제 윷 모드 결과 선택도 같은 큐·크레딧 규칙을 쓴다', () => {
  const g = game({ playMode: 'real' });
  assert.equal(g.playMode, 'real');
  R.applyThrowResult(g, 4); // 윷
  assert.equal(g.yutThrowCredits, 1);
  assert.equal(R.canThrowNow(g), true, '보너스 크레딧이 있으면 큐가 남아 있어도 한 번 더 선택 가능');
  R.applyThrowResult(g, 1); // 도
  assert.equal(g.yutThrowCredits, 0);
  assert.equal(R.canThrowNow(g), false);
  assert.deepEqual(g.pendingThrows.map(t => t.steps), [4, 1]);
  assert.equal(g.pendingThrows[0].isBonus, true);
  assert.equal(g.pendingThrows[1].isBonus, false);
});
