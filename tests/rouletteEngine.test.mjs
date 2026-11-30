import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { RULES } from '../src/engine/rules.js';
import { activeNodes, createSeededRandom, drawRule, drawSector, drawTarget, niceRound, sectorMembers } from '../src/engine/rouletteEngine.js';

const live = JSON.parse(readFileSync(new URL('../public/data/places_live.json', import.meta.url), 'utf8'));
const nodes = live.nodes;

test('구역 장소 수는 판마다 8~20 사이에서 랜덤이고 범위 전체가 나온다', () => {
  const random = createSeededRandom(7);
  const counts = new Set();
  for (let i = 0; i < 400; i++) {
    const s = drawSector(nodes, { random });
    assert.ok(s.stationIds.length >= RULES.SECTOR_MIN_PLACES && s.stationIds.length <= RULES.SECTOR_MAX_PLACES);
    assert.equal(new Set(s.stationIds).size, s.stationIds.length, '멤버 중복 없음');
    counts.add(s.stationIds.length);
  }
  assert.equal(counts.size, RULES.SECTOR_MAX_PLACES - RULES.SECTOR_MIN_PLACES + 1);
});

test('멤버는 중심에서 가까운 순 N곳이고 구역 상자가 모두 감싼다', () => {
  const s = drawSector(nodes, { centerId: 'POI009', count: 12 });
  assert.equal(s.sectorId, 'sector_POI009_12');
  assert.equal(s.sectorName, '광화문·덕수궁 일대');
  assert.equal(s.stationIds[0], 'POI009');
  const center = nodes.find((n) => n.id === 'POI009');
  const dist = (n) => Math.hypot(n.svgX - center.svgX, n.svgY - center.svgY);
  const members = sectorMembers(s, nodes);
  const farthest = Math.max(...members.map(dist));
  const outside = nodes.filter((n) => !s.stationIds.includes(n.id));
  assert.ok(outside.every((n) => dist(n) >= farthest), '비멤버는 멤버보다 가깝지 않다');
  const { x, y, w, h } = s.viewBox;
  assert.ok(members.every((n) => n.svgX > x && n.svgX < x + w && n.svgY > y && n.svgY < y + h));
});

test('같은 시드면 같은 구역·룰(재현 가능)', () => {
  const a = createSeededRandom(42);
  const b = createSeededRandom(42);
  for (let i = 0; i < 20; i++) {
    const sa = drawSector(nodes, { random: a });
    const sb = drawSector(nodes, { random: b });
    assert.deepEqual(sa, sb);
    assert.deepEqual(drawRule(sectorMembers(sa, nodes), { random: a }), drawRule(sectorMembers(sb, nodes), { random: b }));
  }
});

test('활성 장소가 8곳 미만이면 구역을 만들지 않는다', () => {
  const few = nodes.slice(0, 7);
  assert.throws(() => drawSector(few), RangeError);
  const broken = nodes.map((n, i) => (i < 115 ? { ...n, metricValue: Number.NaN } : n));
  assert.equal(activeNodes(broken).length, 6);
  assert.throws(() => drawSector(broken), RangeError);
});

test('룰은 세 가지가 모두 나오고 BLACKJACK 타깃은 구역 평균 부근의 읽기 좋은 수', () => {
  const random = createSeededRandom(3);
  const members = sectorMembers(drawSector(nodes, { centerId: 'POI014', count: 15 }), nodes);
  const mean = members.reduce((s, n) => s + n.metricValue, 0) / members.length;
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const r = drawRule(members, { random });
    seen.add(r.winCondition);
    if (r.winCondition === 'target_closest') {
      assert.ok(r.targetValue >= niceRound(mean * (1 - RULES.BLACKJACK_TARGET_SPREAD)) - 100);
      assert.ok(r.targetValue <= niceRound(mean * (1 + RULES.BLACKJACK_TARGET_SPREAD)) + 100);
    } else {
      assert.equal(r.targetValue, undefined);
    }
  }
  assert.deepEqual([...seen].sort(), ['highest', 'lowest', 'target_closest']);
});

test('niceRound', () => {
  assert.equal(niceRound(18437), 18400);
  assert.equal(niceRound(4321), 4300);
  assert.equal(niceRound(4330), 4350);
  assert.equal(niceRound(437), 440);
  assert.equal(niceRound(3), 10);
  assert.equal(drawTarget([{ metricValue: 1000 }], () => 0.5), 1000);
});
