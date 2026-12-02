// 룰 문구 — 세 명제만 쓴다(해석 결정 #19): 가장 많은 곳 · 가장 적은 곳 · ○○명에 가장 가까운 곳
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { questionFor, ruleLabel } from '../src/cartridges/hotspot/hotspotGame.js';

test('질문은 "실시간 인구가" + 세 명제 중 하나다', () => {
  assert.equal(questionFor({ winCondition: 'highest' }), '실시간 인구가 가장 많은 곳');
  assert.equal(questionFor({ winCondition: 'lowest' }), '실시간 인구가 가장 적은 곳');
  assert.equal(questionFor({ winCondition: 'target_closest', targetValue: 18400 }), '실시간 인구가 18,400명에 가장 가까운 곳');
});

test('룰렛 릴의 룰 이름도 같은 명제다(숫자 자리는 ○○로 바꿀 수 있다)', () => {
  assert.equal(ruleLabel({ winCondition: 'highest' }), '가장 많은 곳');
  assert.equal(ruleLabel({ winCondition: 'lowest' }), '가장 적은 곳');
  assert.equal(ruleLabel({ winCondition: 'target_closest', targetValue: '○○' }), '○○명에 가장 가까운 곳');
});
