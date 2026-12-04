// 값 표시 형식 — 비율(%)은 소수 한 자리, 차이는 %p. 인구(명)는 정수에 천 단위 쉼표.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDiff, formatMetric, formatValue, rankLabels } from '../src/renderers/format.js';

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
