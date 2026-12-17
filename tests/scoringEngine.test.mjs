import assert from 'node:assert/strict';
import { test } from 'node:test';
import { photoFinishSlots, rankPicks } from '../src/engine/scoringEngine.js';

/** @param {string} id @param {number} metricValue @param {number} [tieBreakerValue] */
const node = (id, metricValue, tieBreakerValue) => ({ id, label: id, svgX: 0, svgY: 0, metricValue, metricUnit: '명', tieBreakerValue });

const nodes = [node('A', 30000, 12000), node('B', 1750, 600), node('C', 1750, 700), node('D', 9000, 3000), node('E', 1750, 700), node('F', 500)];
/** @param {string[]} ids */
const picks = (ids) => ids.map((nodeId, slot) => ({ slot, nodeId }));
/** @param {ReturnType<typeof rankPicks>} r */
const order = (r) => r.map((e) => `${e.node.id}${e.rank}`).join(' ');

test('MAX: 많을수록 앞, 꼴찌가 당첨', () => {
  const r = rankPicks({ winCondition: 'highest', picks: picks(['B', 'A', 'D']), nodes });
  assert.equal(order(r), 'A1 D2 B3');
  assert.deepEqual(r.map((e) => [e.isFirst, e.isLast]), [[true, false], [false, false], [false, true]]);
});

test('MIN: 적을수록 앞', () => {
  const r = rankPicks({ winCondition: 'lowest', picks: picks(['A', 'D', 'B']), nodes });
  assert.equal(order(r), 'B1 D2 A3');
});

test('BLACKJACK: 위아래 상관없이 타깃과 가까울수록 앞', () => {
  // 타깃 10000 → A 20000 차, D 1000 차, B 8250 차
  const r = rankPicks({ winCondition: 'target_closest', targetValue: 10000, picks: picks(['A', 'B', 'D']), nodes });
  assert.equal(order(r), 'D1 B2 A3');
  assert.equal(r[0].score, 1000);
});

test('구간 중앙값이 같으면 2차(2030 인구)로 가린다', () => {
  assert.equal(order(rankPicks({ winCondition: 'highest', picks: picks(['B', 'C']), nodes })), 'C1 B2');
  assert.equal(order(rankPicks({ winCondition: 'lowest', picks: picks(['C', 'B']), nodes })), 'B1 C2');
  // BLACKJACK에서 거리가 같으면 2차가 큰 쪽이 앞
  assert.equal(order(rankPicks({ winCondition: 'target_closest', targetValue: 2000, picks: picks(['B', 'C']), nodes })), 'C1 B2');
});

test('2차까지 같으면 공동 순위, 공동 꼴찌는 모두 당첨', () => {
  const r = rankPicks({ winCondition: 'highest', picks: picks(['C', 'A', 'E']), nodes });
  assert.equal(order(r), 'A1 C2 E2');
  assert.deepEqual(r.map((e) => e.isLast), [false, true, true]);
});

test('전원 동률이면 꼴찌가 없다', () => {
  const r = rankPicks({ winCondition: 'highest', picks: picks(['C', 'E']), nodes });
  assert.deepEqual(r.map((e) => [e.rank, e.isFirst, e.isLast]), [[1, true, false], [1, true, false]]);
});

test('2차 값이 없는 장소는 2차 비교에서 진다', () => {
  const extra = [...nodes, node('G', 500, 100)];
  assert.equal(order(rankPicks({ winCondition: 'highest', picks: picks(['F', 'G']), nodes: extra })), 'G1 F2');
  assert.equal(order(rankPicks({ winCondition: 'lowest', picks: picks(['F', 'G']), nodes: extra })), 'G1 F2');
});

test('결정론: 선택 입력 순서가 달라도 순위는 같다', () => {
  const a = rankPicks({ winCondition: 'highest', picks: [{ slot: 0, nodeId: 'D' }, { slot: 1, nodeId: 'A' }, { slot: 2, nodeId: 'C' }], nodes });
  const b = rankPicks({ winCondition: 'highest', picks: [{ slot: 2, nodeId: 'C' }, { slot: 0, nodeId: 'D' }, { slot: 1, nodeId: 'A' }], nodes });
  assert.deepEqual(a, b);
});

test('데이터에 없는 장소나 타깃 없는 BLACKJACK은 오류', () => {
  assert.throws(() => rankPicks({ winCondition: 'highest', picks: picks(['Z']), nodes }), /데이터에 없다/);
  assert.throws(() => rankPicks({ winCondition: 'target_closest', picks: picks(['A']), nodes }), /targetValue/);
});

test('포토 피니시 후보: 꼴찌와 바로 위 순위, 공동 꼴찌면 그들끼리, 전원 동률이면 모두(QA 지침 1.1)', () => {
  /** @param {number[]} ranks */
  const ranked = (ranks) => ranks.map((rank, slot) => ({ slot, rank }));
  const slots = (ranks) => [...photoFinishSlots(/** @type {any} */ (ranked(ranks)))].sort((a, b) => a - b);
  assert.deepEqual(slots([1, 2, 3, 4]), [2, 3]);
  assert.deepEqual(slots([1, 2]), [0, 1], '둘이면 둘 다');
  assert.deepEqual(slots([1, 2, 2, 4]), [1, 2, 3], '바로 위가 공동 2위면 둘 다');
  assert.deepEqual(slots([1, 2, 3, 3]), [2, 3], '공동 꼴찌끼리');
  assert.deepEqual(slots([1, 1, 1]), [0, 1, 2], '전원 동률');
  assert.deepEqual(slots([]), []);
  // 실제 판정 결과로
  const r = rankPicks({ winCondition: 'highest', picks: picks(['A', 'D', 'F']), nodes });
  assert.deepEqual([...photoFinishSlots(r)].sort(), [1, 2]);
});
