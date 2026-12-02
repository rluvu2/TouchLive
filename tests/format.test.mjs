// 값 표시 형식 — 비율(%)은 소수 한 자리, 차이는 %p. 인구(명)는 정수에 천 단위 쉼표.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDiff, formatMetric, formatValue } from '../src/renderers/format.js';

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
