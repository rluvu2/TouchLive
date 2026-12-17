// 값 표시 형식 — 비율(%)은 소수 한 자리, 차이는 %p. 인구(명)는 정수에 천 단위 쉼표.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { questionFor as bikeQuestion } from '../src/cartridges/bike-stock/bikeStockGame.js';
import { METRICS, questionFor as crowdQuestion } from '../src/cartridges/crowd-mix/crowdMixGame.js';
import { FUELS, questionFor as gasQuestion } from '../src/cartridges/gas-sniper/gasSniperGame.js';
import { questionFor as hotspotQuestion } from '../src/cartridges/hotspot/hotspotGame.js';
import { DATA_STALE_MS, WIN_CONDITIONS } from '../src/engine/rules.js';
import { formatDiff, formatMetric, formatValue, isStale, rankLabels, splitQuestion } from '../src/renderers/format.js';

test('비율은 소수 한 자리, 인구는 정수', () => {
  assert.equal(formatValue(22.4, '%'), '22.4%');
  assert.equal(formatValue(4, '%'), '4.0%');
  assert.equal(formatMetric(13.96, '%'), '14.0'); // 카운트업 도중 값도 한 자리
  assert.equal(formatValue(18437, '명'), '18,437명');
  assert.equal(formatMetric(18437.6, '명'), '18,438');
});

test('차이: 비율끼리는 %p, 인구는 명', () => {
  assert.equal(formatDiff(1.5, '%'), '1.5%p');
  assert.equal(formatDiff(1200, '명'), '1,200명');
});

test('순위 이름: 1위 면제 · 꼴찌 당첨 · 같은 순위는 공동', () => {
  const e = (slot, rank, isFirst, isLast) => ({ slot, rank, isFirst, isLast });
  const solo = rankLabels([e(2, 1, true, false), e(0, 2, false, false), e(1, 3, false, true)]);
  assert.deepEqual(solo.get(2), { rank: '1위', note: '면제' });
  assert.deepEqual(solo.get(0), { rank: '2위', note: '' });
  assert.deepEqual(solo.get(1), { rank: '꼴찌', note: '당첨' });
  // 공동 꼴찌는 모두 당첨, 전원 동률이면 꼴찌가 없다(scoringEngine)
  const tiedLast = rankLabels([e(0, 1, true, false), e(1, 2, false, true), e(2, 2, false, true)]);
  assert.deepEqual(tiedLast.get(1), { rank: '공동 꼴찌', note: '당첨' });
  assert.deepEqual(tiedLast.get(2), { rank: '공동 꼴찌', note: '당첨' });
  const allTied = rankLabels([e(0, 1, true, false), e(1, 1, true, false)]);
  assert.deepEqual(allTied.get(1), { rank: '공동 1위', note: '면제' });
});

test('묵은 데이터: 기준 시각이 기준보다 오래됐거나 없으면 지연(QA 지침 2.4)', () => {
  const now = Date.parse('2026-12-18T12:00:00+09:00');
  assert.equal(isStale('2026-12-18T09:30:00+09:00', DATA_STALE_MS.places, now), false); // 2시간 반
  assert.equal(isStale('2026-12-18T08:59:00+09:00', DATA_STALE_MS.places, now), true); // 3시간 넘음
  assert.equal(isStale('2026-12-18T04:30:00+09:00', DATA_STALE_MS.gas, now), false); // 밤사이 7시간 반은 기름값에선 정상
  assert.equal(isStale('2026-12-18T10:30:00+09:00', DATA_STALE_MS.bike, now), true); // 따릉이는 한 시간
  assert.equal(isStale(undefined, DATA_STALE_MS.places, now), true);
  assert.equal(isStale('어제', DATA_STALE_MS.places, now), true);
});

test('질문의 룰 부분 — 룰 색으로 칠할 곳(QA 지침 1.2 · 2.1)', () => {
  assert.deepEqual(splitQuestion('실시간 인구가 가장 많은 곳'), ['실시간 인구가 ', '가장 많은 곳']);
  assert.deepEqual(splitQuestion('20대 비율이 18.5%에 가장 가까운 곳'), ['20대 비율이 ', '18.5%에 가장 가까운 곳']);
  assert.deepEqual(splitQuestion('경유 값이 1,850원에 가장 가까운 곳'), ['경유 값이 ', '1,850원에 가장 가까운 곳']);
  assert.deepEqual(splitQuestion('남은 따릉이가 가장 적은 곳'), ['남은 따릉이가 ', '가장 적은 곳']);
  assert.equal(splitQuestion('서울 주요 121곳 실시간 관측 중…'), null);
});

test('네 게임의 모든 질문에 룰 부분이 있다 — 문구를 바꾸면 룰 색이 빠지지 않게', () => {
  const rules = WIN_CONDITIONS.map((winCondition) => ({ winCondition, targetValue: 18.5 }));
  const questions = [
    ...rules.map((r) => hotspotQuestion(/** @type {any} */ (r))),
    ...rules.map((r) => bikeQuestion(/** @type {any} */ (r))),
    ...METRICS.flatMap((m) => rules.map((r) => crowdQuestion(/** @type {any} */ ({ ...r, metric: m.id })))),
    ...FUELS.flatMap((f) => rules.map((r) => gasQuestion(/** @type {any} */ ({ ...r, metric: f.id })))),
  ];
  for (const q of questions) assert.ok(splitQuestion(q), q);
  assert.equal(questions.length, 3 + 3 + METRICS.length * 3 + FUELS.length * 3);
});
