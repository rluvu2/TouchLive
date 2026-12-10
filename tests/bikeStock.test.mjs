// 따릉이 남은 자전거 내기(bike-stock) — 수집 정규화 · 검증 · 룰 문구 · 판정(해석 결정 #27)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rankPicks } from '../src/engine/scoringEngine.js';
import { BIKE_STOCK, drawBikeRule, questionFor, ruleLabel, zoneName } from '../src/cartridges/bike-stock/bikeStockGame.js';
import { bikeLabel, bikeNode, buildBikeOutputs, cleanStationName, MIN_STATIONS, parseBikePage, validateBikeOutputs } from '../scripts/fetch_bike_data.mjs';

const ctx = { project: (/** @type {number} */ lat, /** @type {number} */ lon) => [lon * 1000, lat * 1000], inSeoul: () => true, places: [{ name: '망원한강공원', x: 0, y: 0 }] };
const row = { rackTotCnt: '15', stationName: '102. 망원역 1번출구 앞', parkingBikeTotCnt: '13', shared: '87', stationLatitude: '37.55564880', stationLongitude: '126.91062927', stationId: 'ST-4' };

test('대여소 이름: 앞 번호를 떼고, 마커 이름은 두 줄(한 줄 한글 7자)까지', () => {
  assert.equal(cleanStationName('102. 망원역 1번출구 앞'), '망원역 1번출구 앞');
  assert.equal(cleanStationName('2715.마곡나루역 2번 출구'), '마곡나루역 2번 출구');
  assert.equal(bikeLabel('망원역 1번출구 앞'), '망원역 1번출구 앞');
  assert.equal(bikeLabel('여의나루역 1번출구 앞(여의도한강공원)'), '여의나루역 1번출구 앞');
  const long = bikeLabel('롯데월드타워 지하 2층 출입구 옆 대여소');
  assert.ok(long.endsWith('…'), long);
});

test('bikeList 한 행 → 노드: 값은 거치 대수, 동점 기준은 거치율', () => {
  const n = bikeNode(row, ctx);
  assert.ok(n);
  assert.equal(n.id, 'ST-4');
  assert.equal(n.metricValue, 13);
  assert.equal(n.metricUnit, '대');
  assert.equal(n.tieBreakerValue, 87);
  assert.deepEqual([n.meta.racks, n.meta.shared, n.meta.zone], [15, 87, '망원역 1번출구 앞']);
  assert.equal(bikeNode({ ...row, parkingBikeTotCnt: '' }, ctx), null);
  assert.equal(bikeNode({ ...row, rackTotCnt: '0' }, ctx), null);
  assert.equal(bikeNode({ ...row, stationLatitude: '0' }, ctx), null);
  assert.equal(bikeNode(row, { ...ctx, inSeoul: () => false }), null);
});

test('응답: 정상 JSON · 데이터 없음 · 인증키 오류(XML)', () => {
  assert.deepEqual(parseBikePage(JSON.stringify({ rentBikeStatus: { RESULT: { CODE: 'INFO-000' }, row: [row] } })), { code: 'INFO-000', rows: [row] });
  assert.equal(parseBikePage(JSON.stringify({ RESULT: { CODE: 'INFO-200', MESSAGE: '해당하는 데이터가 없습니다.' } })).code, 'INFO-200');
  assert.equal(parseBikePage('<RESULT><CODE>INFO-100</CODE><MESSAGE>인증키가 유효하지 않습니다.</MESSAGE></RESULT>').code, 'INFO-100');
});

test('검증: 대여소 수 · 중복 · 메타가 맞아야 쓴다', () => {
  const nodes = Array.from({ length: MIN_STATIONS }, (_, i) => bikeNode({ ...row, stationId: `ST-${i}`, stationName: `${i}. 대여소 ${i}` }, ctx));
  const out = buildBikeOutputs(nodes, 'live', '2026-12-10T14:40:00+09:00', new Date('2026-12-10T05:40:12Z'));
  assert.deepEqual(validateBikeOutputs(out), []);
  assert.equal(out.meta.collectedAt, '2026-12-10T14:40:12+09:00');
  const few = buildBikeOutputs(nodes.slice(0, 10), 'live', '2026-12-10T14:40:00+09:00');
  assert.ok(validateBikeOutputs(few).some((p) => p.includes('대여소가')));
  const dup = buildBikeOutputs([...nodes, nodes[0]], 'live', '2026-12-10T14:40:00+09:00');
  assert.equal(dup.data.nodes.length, MIN_STATIONS, '같은 id는 처음 것만');
});

test('문구는 세 명제 — "남은 따릉이가 …"', () => {
  assert.equal(questionFor({ winCondition: 'highest' }), '남은 따릉이가 가장 많은 곳');
  assert.equal(questionFor({ winCondition: 'lowest' }), '남은 따릉이가 가장 적은 곳');
  assert.equal(questionFor({ winCondition: 'target_closest', targetValue: 12 }), '남은 따릉이가 12대에 가장 가까운 곳');
  assert.equal(ruleLabel({ winCondition: 'target_closest', targetValue: '○○' }), '○○대에 가장 가까운 곳');
  assert.equal(zoneName(/** @type {any} */ (bikeNode(row, ctx))), '망원역 1번출구 앞 일대');
  assert.equal(BIKE_STOCK.result({ winCondition: 'highest' }).title, '남은 따릉이가 가장 많은 곳이 1위');
});

test('BLACKJACK 타깃은 구역 대수의 최소~최대 사이 정수', () => {
  const members = [3, 9, 17, 0, 25].map((v, i) => ({ ...bikeNode({ ...row, stationId: `ST-${i}` }, ctx), metricValue: v }));
  for (let k = 0; k < 50; k++) {
    let s = k / 50;
    const rule = drawBikeRule(/** @type {any} */ (members), () => ((s = (s * 9301 + 0.49297) % 1), s));
    if (rule.winCondition !== 'target_closest') continue;
    assert.ok(Number.isInteger(rule.targetValue) && rule.targetValue >= 0 && rule.targetValue <= 25, String(rule.targetValue));
  }
});

test('판정: 같은 대수면 거치율로 가린다(적은 곳은 낮은 쪽, 많은 곳은 높은 쪽)', () => {
  const a = { ...bikeNode({ ...row, stationId: 'A' }, ctx), metricValue: 0, tieBreakerValue: 0 };
  const b = { ...bikeNode({ ...row, stationId: 'B' }, ctx), metricValue: 0, tieBreakerValue: 0, meta: { ...a.meta } };
  const c = { ...bikeNode({ ...row, stationId: 'C' }, ctx), metricValue: 5, tieBreakerValue: 50 };
  const d = { ...bikeNode({ ...row, stationId: 'D' }, ctx), metricValue: 5, tieBreakerValue: 20 };
  const picks = [
    { slot: 0, nodeId: 'A' },
    { slot: 1, nodeId: 'C' },
    { slot: 2, nodeId: 'D' },
  ];
  const nodes = /** @type {any[]} */ ([a, b, c, d]);
  const rankOf = (/** @type {'lowest' | 'highest'} */ winCondition) =>
    Object.fromEntries(rankPicks({ winCondition, picks: /** @type {any} */ (picks), nodes }).map((r) => [r.node.id, r.rank]));
  const low = rankOf('lowest');
  assert.ok(low.A < low.D && low.D < low.C, JSON.stringify(low));
  const high = rankOf('highest');
  assert.ok(high.C < high.D && high.D < high.A, JSON.stringify(high));
});
