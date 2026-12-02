// 인구 구성 내기(crowd-mix) — 지표 값 · 판정 값 · 룰 추첨 · 문구(해석 결정 #23)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CROWD_MIX, METRICS, conditionLabel, crowdPlaces, drawCrowdRule, metricById, questionFor, scoreNodes } from '../src/cartridges/crowd-mix/crowdMixGame.js';
import { createSeededRandom, drawSector, sectorMembers } from '../src/engine/rouletteEngine.js';
import { rankPicks } from '../src/engine/scoringEngine.js';

// 실데이터 표본(2026-12-02 11:35)
const live = JSON.parse(readFileSync(new URL('./fixtures/places_live.json', import.meta.url), 'utf8'));

/**
 * @param {string} id @param {number[] | null} ageRates @param {number | null} femaleRate @param {[number, number]} [ppltn]
 */
const place = (id, ageRates, femaleRate, ppltn = [9000, 11000]) => ({
  id,
  label: id,
  svgX: 0,
  svgY: 0,
  metricValue: (ppltn[0] + ppltn[1]) / 2,
  metricUnit: '명',
  meta: { congestLevel: '보통', ppltnMin: ppltn[0], ppltnMax: ppltn[1], rate2030: null, ageRates, femaleRate, ppltnTime: '2026-12-02T11:35:00+09:00' },
});

const A = place('A', [1.2, 3.1, 22.4, 25.0, 18.8, 15.2, 9.1, 5.2], 47.3, [32000, 34000]);

test('지표 값: 10대 이하 = 0~9세 + 10대, 60대 이상 = 60대 + 70대 이상, 여성 비율', () => {
  const value = (/** @type {string} */ id) => scoreNodes([A], id)[0].metricValue;
  assert.equal(value('age0_19'), 4.3);
  assert.equal(value('age20'), 22.4);
  assert.equal(value('age30'), 25);
  assert.equal(value('age50'), 15.2);
  assert.equal(value('age60plus'), 14.3); // 9.1 + 5.2의 부동소수점 꼬리 없이
  assert.equal(value('female'), 47.3);
});

test('판정 값은 비율(%), 동점 판정 값은 그 무리 인구(추정 = 인구 구간 중앙값 × 비율)', () => {
  const [n] = scoreNodes([A], 'age20');
  assert.equal(n.metricUnit, '%');
  assert.equal(n.tieBreakerValue, 7392); // 33,000 × 22.4%
  assert.equal(n.meta, A.meta);
  assert.deepEqual(CROWD_MIX.result({ metric: 'age20', winCondition: 'highest' }).details(n), ['인구 32,000~34,000명', '20대 약 7,390명']);
});

test('비율이 비어 있는 장소는 고를 수 없다 — 실데이터 표본은 121곳 모두 고를 수 있다', () => {
  const noAge = place('B', null, 50);
  const noGender = place('C', [5, 5, 20, 20, 20, 15, 10, 5], null);
  assert.deepEqual(crowdPlaces([A, noAge, noGender]).map((n) => n.id), ['A']);
  assert.equal(crowdPlaces(live.nodes).length, 121);
});

test('비율이 같으면 그 무리 인구로 가린다 — MAX는 많은 쪽, MIN은 적은 쪽이 앞', () => {
  const rates = [5, 5, 20, 20, 20, 15, 10, 5];
  const nodes = scoreNodes([place('BIG', rates, 50, [40000, 42000]), place('SMALL', rates, 50, [3000, 3500])], 'age20');
  const picks = [
    { slot: 0, nodeId: 'SMALL' },
    { slot: 1, nodeId: 'BIG' },
  ];
  assert.deepEqual(rankPicks({ winCondition: 'highest', picks, nodes }).map((e) => e.node.id), ['BIG', 'SMALL']);
  assert.deepEqual(rankPicks({ winCondition: 'lowest', picks, nodes }).map((e) => e.node.id), ['SMALL', 'BIG']);
});

test('룰 추첨: 지표 7개와 승리 조건 3개가 모두 나오고, BLACKJACK 타깃은 구역 값 범위 안의 0.5%p 단위', () => {
  const random = createSeededRandom(9);
  const members = sectorMembers(drawSector(live.nodes, { centerId: 'POI014', count: 15 }), live.nodes);
  const metrics = new Set();
  const conditions = new Set();
  for (let i = 0; i < 600; i++) {
    const r = drawCrowdRule(members, random);
    metrics.add(r.metric);
    conditions.add(r.winCondition);
    if (r.winCondition === 'target_closest') {
      const values = scoreNodes(members, r.metric).map((n) => n.metricValue);
      const t = /** @type {number} */ (r.targetValue);
      assert.ok(t >= Math.min(...values) - 0.25 && t <= Math.max(...values) + 0.25, `${r.metric} 타깃 ${t}`);
      assert.equal(t * 2, Math.round(t * 2), `0.5 단위: ${t}`);
    } else {
      assert.equal(r.targetValue, undefined);
    }
  }
  assert.equal(metrics.size, METRICS.length);
  assert.equal(conditions.size, 3);
  // 같은 시드면 같은 룰
  assert.deepEqual(drawCrowdRule(members, createSeededRandom(4)), drawCrowdRule(members, createSeededRandom(4)));
});

test('문구 — "<무리> 비율이" + 세 명제(가장 높은 곳 · 가장 낮은 곳 · ○○%에 가장 가까운 곳)', () => {
  assert.equal(questionFor({ metric: 'age20', winCondition: 'highest' }), '20대 비율이 가장 높은 곳');
  assert.equal(questionFor({ metric: 'age60plus', winCondition: 'lowest' }), '60대 이상 비율이 가장 낮은 곳');
  assert.equal(questionFor({ metric: 'female', winCondition: 'target_closest', targetValue: 52.5 }), '여성 비율이 52.5%에 가장 가까운 곳');
  assert.equal(questionFor({ metric: 'age0_19', winCondition: 'target_closest', targetValue: 4 }), '10대 이하 비율이 4.0%에 가장 가까운 곳');
  assert.equal(conditionLabel({ winCondition: 'target_closest', targetValue: '○○' }), '○○%에 가장 가까운 곳');
  const copy = CROWD_MIX.result({ metric: 'age40', winCondition: 'lowest' });
  assert.equal(copy.title, '40대 비율이 가장 낮은 곳이 1위');
  assert.equal(copy.tieBreak, '동점 → 40대 인구로 가림');
  assert.throws(() => metricById('nope'), /알 수 없는 지표/);
});
