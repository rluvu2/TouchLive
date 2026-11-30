import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSelectionTracker } from '../src/engine/touchController.js';

const targets = [
  { id: 'A', x: 0, y: 0 },
  { id: 'B', x: 100, y: 0 },
  { id: 'C', x: 0, y: 100 },
  { id: 'D', x: 100, y: 100 },
  { id: 'E', x: 200, y: 0 },
  { id: 'F', x: 200, y: 100 },
  { id: 'G', x: 300, y: 0 },
  { id: 'H', x: 300, y: 100 },
  { id: 'I', x: 400, y: 0 },
];

function setup() {
  let t = 0;
  const clock = { now: () => t, advance: (ms) => (t += ms) };
  const tracker = createSelectionTracker({ now: clock.now });
  tracker.setTargets(targets, { hysteresis: 5 });
  return { tracker, clock };
}

test('가장 가까운 빈 장소로 스냅하고 한 장소에 한 명만', () => {
  const { tracker } = setup();
  assert.equal(tracker.down('t:1', 10, 5).targetId, 'A');
  assert.equal(tracker.down('t:2', 5, 5).targetId, 'B', 'A가 찼으니 다음으로 가까운 B'); // A 7.1, B 95.1, C 95.1 → B(id 순)
  assert.deepEqual(tracker.picks(), [{ slot: 0, nodeId: 'A' }, { slot: 1, nodeId: 'B' }]);
});

test('8명까지만 받고 9번째 손가락은 무시한다', () => {
  const { tracker } = setup();
  for (let i = 0; i < 8; i++) assert.ok(tracker.down(`t:${i}`, i * 50, 0));
  assert.equal(tracker.down('t:8', 0, 0), null);
  assert.equal(tracker.count(), 8);
  assert.deepEqual(tracker.players().map((p) => p.slot), [0, 1, 2, 3, 4, 5, 6, 7]);
});

test('떠난 손가락의 색(슬롯)은 다음 손가락이 이어받는다', () => {
  const { tracker } = setup();
  tracker.down('t:1', 0, 0);
  tracker.down('t:2', 100, 0);
  tracker.up('t:1');
  assert.equal(tracker.down('t:3', 0, 100).slot, 0);
});

test('2명 이상이 2.5초 그대로면 락온, 변화가 생기면 게이지 리셋', () => {
  const { tracker, clock } = setup();
  tracker.down('t:1', 0, 0);
  clock.advance(3000);
  assert.equal(tracker.tick().progress, 0, '1명은 진행 안 함');
  tracker.down('t:2', 100, 0);
  clock.advance(1250);
  assert.equal(tracker.tick().progress, 0.5);
  tracker.move('t:2', 102, 3); // 같은 장소 안에서 움직임 → 유지
  clock.advance(500);
  assert.equal(tracker.tick().progress, 0.7);
  tracker.down('t:3', 0, 100); // 손가락 추가 → 리셋
  assert.equal(tracker.tick().progress, 0);
  clock.advance(2000);
  tracker.move('t:3', 100, 100); // 장소 변경(C → D) → 리셋
  assert.equal(tracker.players().find((p) => p.key === 't:3').targetId, 'D');
  assert.equal(tracker.tick().progress, 0);
  clock.advance(2499);
  assert.equal(tracker.tick().locked, false);
  clock.advance(1);
  assert.deepEqual(tracker.tick(), { progress: 1, locked: true, justLocked: true });
  assert.equal(tracker.tick().justLocked, false, 'justLocked는 한 번만');
  tracker.up('t:1');
  assert.equal(tracker.count(), 3, '락온 뒤에는 입력을 받지 않는다');
});

test('손가락 이탈(touchcancel 포함)도 게이지를 리셋한다', () => {
  const { tracker, clock } = setup();
  tracker.down('t:1', 0, 0);
  tracker.down('t:2', 100, 0);
  tracker.down('t:3', 200, 0);
  clock.advance(2000);
  tracker.up('t:3');
  assert.equal(tracker.tick().progress, 0);
});

test('히스테리시스: 경계 근처에서는 갈아타지 않는다', () => {
  const { tracker } = setup();
  tracker.down('t:1', 0, 0);
  tracker.move('t:1', 52, 0); // A 52, B 48 → 차이 4 < 5 → 유지
  assert.equal(tracker.players()[0].targetId, 'A');
  tracker.move('t:1', 60, 0); // A 60, B 40 → 갈아탐
  assert.equal(tracker.players()[0].targetId, 'B');
});

test('다른 사람이 차지한 장소로는 끌려가지 않는다', () => {
  const { tracker } = setup();
  tracker.down('t:1', 0, 0);
  tracker.down('t:2', 100, 0);
  tracker.move('t:2', 1, 1);
  assert.equal(tracker.players()[1].targetId, 'B', 'A는 t:1 것이라 B에 남는다');
});

test('마우스 핀도 같은 포인터로 취급한다', () => {
  const { tracker, clock } = setup();
  tracker.down('m:1', 0, 0, { pinned: true });
  tracker.down('t:1', 100, 0);
  clock.advance(2500);
  assert.equal(tracker.tick().locked, true);
  assert.deepEqual(tracker.picks().map((p) => p.nodeId), ['A', 'B']);
});

test('릴레이: 탭마다 한 명씩, 찍힌 곳을 다시 탭하면 취소, 2명 이상이면 결과 확인', () => {
  const { tracker, clock } = setup();
  tracker.setMode('relay');
  assert.equal(tracker.relayTap(3, 3, 20).added.targetId, 'A');
  assert.equal(tracker.confirm(), false, '1명으로는 확인 불가');
  assert.equal(tracker.relayTap(98, 2, 20).added.targetId, 'B');
  clock.advance(5000);
  assert.equal(tracker.tick().locked, false, '릴레이는 자동 락온하지 않는다');
  assert.equal(tracker.relayTap(2, 2, 20).removed.targetId, 'A');
  assert.equal(tracker.relayTap(30, 30, 20).added.slot, 0, '빈 색을 이어받는다');
  assert.equal(tracker.confirm(), true);
  assert.equal(tracker.relayTap(300, 0, 20), null);
});

test('모드를 바꾸거나 대상이 사라지면 정리된다', () => {
  const { tracker } = setup();
  tracker.down('t:1', 0, 0);
  tracker.setTargets(targets.filter((t) => t.id !== 'A'));
  assert.equal(tracker.players()[0].targetId, 'B');
  tracker.setMode('relay');
  assert.equal(tracker.count(), 0);
});
