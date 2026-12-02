// 기름값 내기(gas-sniper) — 고를 수 있는 곳 · 판정 값 · 동점 · 룰 추첨 · 문구 · 구역 이름(해석 결정 #24)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FUELS, GAS_SNIPER, conditionLabel, drawGasRule, fuelById, gasPlaces, otherFuel, questionFor, scoreStations, zoneName } from '../src/cartridges/gas-sniper/gasSniperGame.js';
import { RULES } from '../src/engine/rules.js';
import { createSeededRandom, drawSector, sectorMembers } from '../src/engine/rouletteEngine.js';
import { rankPicks } from '../src/engine/scoringEngine.js';

// 실데이터 표본(2026-12-02 12:00 반영분, 서울 394곳)
const live = JSON.parse(readFileSync(new URL('./fixtures/gas_live.json', import.meta.url), 'utf8'));

/** @param {string} id @param {number | null} gasoline @param {number | null} diesel */
const station = (id, gasoline, diesel) => ({
  id,
  label: id,
  subLabel: 'SK에너지',
  svgX: 0,
  svgY: 0,
  metricValue: gasoline ?? diesel,
  metricUnit: '원',
  meta: { name: `${id}주유소`, brand: 'SKE', gasoline, diesel, near: '강남역' },
});

test('두 유종 가격이 모두 있는 주유소만 고를 수 있다', () => {
  const nodes = [station('A', 1850, 1820), station('B', null, 1790), station('C', 1900, null)];
  assert.deepEqual(gasPlaces(nodes).map((n) => n.id), ['A']);
  const playable = gasPlaces(live.nodes);
  assert.ok(playable.length >= 380 && playable.length <= live.nodes.length, `${playable.length}곳`);
});

test('판정 값은 그 유종의 리터당 가격(원), 동점 판정 값은 다른 유종 가격', () => {
  const [g] = scoreStations([station('A', 1850, 1820)], 'gasoline');
  assert.deepEqual([g.metricValue, g.metricUnit, g.tieBreakerValue], [1850, '원', 1820]);
  const [d] = scoreStations([station('A', 1850, 1820)], 'diesel');
  assert.deepEqual([d.metricValue, d.tieBreakerValue], [1820, 1850]);
  assert.equal(otherFuel('diesel'), 'gasoline');
  assert.throws(() => fuelById('lpg'), /알 수 없는 유종/);
});

test('가격이 같으면 다른 유종으로 가린다 — 가장 싼 곳은 다른 유종도 싼 쪽, 가장 비싼 곳은 비싼 쪽이 앞', () => {
  const nodes = scoreStations([station('CHEAP_DIESEL', 1849, 1790), station('PRICEY_DIESEL', 1849, 1860), station('OTHER', 1900, 1700)], 'gasoline');
  const picks = [
    { slot: 0, nodeId: 'PRICEY_DIESEL' },
    { slot: 1, nodeId: 'CHEAP_DIESEL' },
    { slot: 2, nodeId: 'OTHER' },
  ];
  assert.deepEqual(rankPicks({ winCondition: 'lowest', picks, nodes }).map((e) => e.node.id), ['CHEAP_DIESEL', 'PRICEY_DIESEL', 'OTHER']);
  assert.deepEqual(rankPicks({ winCondition: 'highest', picks, nodes }).map((e) => e.node.id), ['OTHER', 'PRICEY_DIESEL', 'CHEAP_DIESEL']);
  const copy = GAS_SNIPER.result({ metric: 'gasoline', winCondition: 'lowest' });
  assert.equal(copy.tieBreak, '동점 → 경유 값으로 가림');
  assert.deepEqual(copy.details(nodes[0]), ['SK에너지', '경유 1,790원']);
});

test('룰 추첨: 두 유종과 승리 조건 3개가 모두 나오고, BLACKJACK 타깃은 구역 가격 범위 안의 10원 단위', () => {
  const random = createSeededRandom(11);
  const nodes = gasPlaces(live.nodes);
  const members = sectorMembers(drawSector(nodes, { centerId: nodes[40].id, count: 14 }), nodes);
  const fuels = new Set();
  const conditions = new Set();
  for (let i = 0; i < 400; i++) {
    const r = drawGasRule(members, random);
    fuels.add(r.metric);
    conditions.add(r.winCondition);
    if (r.winCondition === 'target_closest') {
      const values = scoreStations(members, r.metric).map((n) => n.metricValue);
      const t = /** @type {number} */ (r.targetValue);
      assert.ok(t >= Math.min(...values) - RULES.PRICE_TARGET_STEP / 2 && t <= Math.max(...values) + RULES.PRICE_TARGET_STEP / 2, `${r.metric} 타깃 ${t}`);
      assert.equal(t % RULES.PRICE_TARGET_STEP, 0, `10원 단위: ${t}`);
    } else {
      assert.equal(r.targetValue, undefined);
    }
  }
  assert.equal(fuels.size, FUELS.length);
  assert.equal(conditions.size, 3);
  assert.deepEqual(drawGasRule(members, createSeededRandom(4)), drawGasRule(members, createSeededRandom(4)));
});

test('문구 — "<유종> 값이" + 세 명제(가장 싼 곳 · 가장 비싼 곳 · ○○원에 가장 가까운 곳)', () => {
  assert.equal(questionFor({ metric: 'gasoline', winCondition: 'lowest' }), '휘발유 값이 가장 싼 곳');
  assert.equal(questionFor({ metric: 'diesel', winCondition: 'highest' }), '경유 값이 가장 비싼 곳');
  assert.equal(questionFor({ metric: 'gasoline', winCondition: 'target_closest', targetValue: 1850 }), '휘발유 값이 1,850원에 가장 가까운 곳');
  assert.equal(conditionLabel({ winCondition: 'target_closest', targetValue: '○,○○○' }), '○,○○○원에 가장 가까운 곳');
  const copy = GAS_SNIPER.result({ metric: 'diesel', winCondition: 'highest' });
  assert.equal(copy.title, '경유 값이 가장 비싼 곳이 1위');
  assert.match(copy.note, /경유 리터당 판매가격.*같으면 휘발유 값이 비싼 곳이 앞서요/);
  assert.match(GAS_SNIPER.result({ metric: 'gasoline', winCondition: 'target_closest', targetValue: 1850 }).note, /차이가 같으면 경유 값이 비싼 곳이 앞서요/);
  assert.deepEqual(
    GAS_SNIPER.reels({ metric: 'diesel', winCondition: 'lowest' }).map((r) => [r.kind, r.final]),
    [
      ['metric', '경유 값'],
      ['rule', '가장 싼 곳'],
    ],
  );
});

test('구역 이름은 중심 주유소에서 가장 가까운 서울 주요 장소 — "강남역 일대"', () => {
  assert.equal(zoneName(station('A', 1850, 1820)), '강남역 일대');
  const nodes = gasPlaces(live.nodes);
  const sector = drawSector(nodes, { centerId: nodes[0].id, count: 12, name: zoneName });
  assert.equal(sector.sectorName, `${nodes[0].meta.near} 일대`);
  assert.equal(sector.stationIds.length, 12);
});
