import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AGE_FIELDS, buildOutputs, isOutage, kstNowStamp, kstToIso, makeSampleNodes, needsRefresh, normalizeRow, parseResponse, validateOutputs } from '../scripts/fetch_place_data.mjs';

// 실제 응답(공개 sample 키, 광화문·덕수궁)
const fixture = readFileSync(new URL('./fixtures/citydata_ppltn_sample.json', import.meta.url), 'utf8');
const geo = JSON.parse(readFileSync(new URL('../public/assets/seoul_places.geo.json', import.meta.url), 'utf8'));
const places = geo.places.map(({ id, name, category, x, y }) => ({ id, name, category, x, y }));
const placeIds = new Set(places.map((p) => p.id));
const gwanghwamun = places.find((p) => p.id === 'POI009');

test('정상 응답을 SpotNode로 정규화한다', () => {
  const { row, code } = parseResponse(fixture);
  assert.equal(code, 'INFO-000');
  const node = normalizeRow(gwanghwamun, row);
  const min = Number(row.AREA_PPLTN_MIN);
  const max = Number(row.AREA_PPLTN_MAX);
  assert.equal(node.metricValue, (min + max) / 2);
  assert.equal(node.metricUnit, '명');
  assert.equal(node.meta.rate2030, Math.round((Number(row.PPLTN_RATE_20) + Number(row.PPLTN_RATE_30)) * 10) / 10);
  assert.equal(node.tieBreakerValue, Math.round(((node.metricValue * node.meta.rate2030) / 100) * 10) / 10);
  assert.match(node.meta.ppltnTime, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+09:00$/);
  assert.deepEqual([node.svgX, node.svgY], [gwanghwamun.x, gwanghwamun.y]);
  // crowd-mix용 비율 — 연령대 8칸(0~9세 … 70대 이상)과 여성 비율
  assert.deepEqual(node.meta.ageRates, AGE_FIELDS.map((f) => Number(row[f])));
  assert.equal(node.meta.femaleRate, Number(row.FEMALE_PPLTN_RATE));
});

test('비율이 비거나 이상하면 그 비율만 null이다(인구 값은 그대로 쓴다)', () => {
  const { row } = parseResponse(fixture);
  const noAge = normalizeRow(gwanghwamun, { ...row, PPLTN_RATE_40: '' });
  assert.equal(noAge.meta.ageRates, null);
  assert.equal(noAge.meta.femaleRate, Number(row.FEMALE_PPLTN_RATE));
  assert.equal(noAge.metricValue, (Number(row.AREA_PPLTN_MIN) + Number(row.AREA_PPLTN_MAX)) / 2);
  assert.equal(normalizeRow(gwanghwamun, { ...row, PPLTN_RATE_0: '120' }).meta.ageRates, null);
  assert.equal(normalizeRow(gwanghwamun, { ...row, FEMALE_PPLTN_RATE: '-' }).meta.femaleRate, null);
});

test('비율 필드가 없는 예전 형식이나 잘못된 비율은 검증에서 거부한다(null은 통과)', () => {
  const nodes = makeSampleNodes(places, '2026-11-30 15:55');
  /** @param {(meta: Record<string, any>) => void} edit */
  const problemsWith = (edit) => {
    const copy = structuredClone(nodes);
    edit(copy[0].meta);
    return validateOutputs(buildOutputs(copy, 'live', 121), placeIds).join();
  };
  assert.match(problemsWith((m) => delete m.ageRates), /연령대 비율 오류/);
  assert.match(problemsWith((m) => delete m.femaleRate), /성별 비율 오류/);
  assert.match(problemsWith((m) => (m.ageRates = m.ageRates.slice(0, 7))), /연령대 비율 오류/);
  assert.match(problemsWith((m) => (m.femaleRate = 101)), /성별 비율 오류/);
  assert.equal(problemsWith((m) => ((m.ageRates = null), (m.femaleRate = null))), '');
});

test('샘플 키 함정: 강남역을 요청했는데 광화문·덕수궁이 오면 거부한다', () => {
  const { row } = parseResponse(fixture);
  const gangnam = places.find((p) => p.name === '강남역');
  assert.throws(() => normalizeRow(gangnam, row), /요청과 다른 장소/);
});

test('잘못된 키는 JSON 요청에도 XML로 온다 — 코드와 메시지를 읽는다', () => {
  const xml = '<RESULT><CODE>INFO-100</CODE><MESSAGE><![CDATA[인증키가 유효하지 않습니다.\n인증키가 없는 경우, 열린 데이터 광장 홈페이지에서 인증키를 신청하십시오.]]></MESSAGE></RESULT>';
  assert.deepEqual(parseResponse(xml), { row: null, code: 'INFO-100', message: '인증키가 유효하지 않습니다.' });
});

test('이상한 값은 거부한다', () => {
  const { row } = parseResponse(fixture);
  assert.throws(() => normalizeRow(gwanghwamun, { ...row, AREA_PPLTN_MIN: '50000', AREA_PPLTN_MAX: '100' }), /인구 구간/);
  assert.throws(() => normalizeRow(gwanghwamun, { ...row, AREA_PPLTN_MAX: '' }), /인구 구간/);
  assert.throws(() => normalizeRow(gwanghwamun, { ...row, PPLTN_TIME: '15시 55분' }), /기준 시각/);
  const noRate = normalizeRow(gwanghwamun, { ...row, PPLTN_RATE_20: '-' });
  assert.equal(noRate.tieBreakerValue, undefined);
  assert.equal(noRate.meta.rate2030, null);
});

test('KST 시각 변환', () => {
  assert.equal(kstToIso('2026-11-30 15:55'), '2026-11-30T15:55:00+09:00');
  assert.equal(kstToIso('2026-11-30 15:55:30'), '2026-11-30T15:55:30+09:00');
  assert.equal(kstToIso('15:55'), null);
  assert.equal(kstNowStamp(new Date('2026-11-30T06:58:00Z')), '2026-11-30 15:55');
});

test('샘플은 매번 같은 값이고 검증을 통과한다', () => {
  const a = makeSampleNodes(places, '2026-11-30 15:55');
  assert.deepEqual(a, makeSampleNodes(places, '2026-11-30 15:55'));
  const out = buildOutputs(a, 'sample', places.length);
  assert.deepEqual(validateOutputs(out, placeIds), []);
  assert.equal(out.meta.activeCount, 121);
  assert.equal(Object.values(out.meta.levelCounts).reduce((s, n) => s + n, 0), 121);
  for (const n of a) {
    const sum = n.meta.ageRates.reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(sum - 100) < 0.6, `${n.id} 연령대 합 ${sum}`);
    assert.ok(n.meta.femaleRate >= 36 && n.meta.femaleRate <= 64, `${n.id} 여성 비율`);
  }
});

test('유효 장소가 90% 미만이거나 목록 밖 장소가 있으면 검증 실패', () => {
  const nodes = makeSampleNodes(places, '2026-11-30 15:55');
  assert.match(validateOutputs(buildOutputs(nodes.slice(0, 100), 'live', 121), placeIds).join(), /유효한 장소가 100곳뿐/);
  const stranger = [...nodes, { ...nodes[0], id: 'POI999' }];
  assert.match(validateOutputs(buildOutputs(stranger, 'live', 121), placeIds).join(), /POI999: 목록에 없는 장소/);
});

test('자동 갱신은 새 5분 구간 데이터가 나왔을 때만 121곳을 받는다', () => {
  const at = (/** @type {string} */ hm) => `2026-12-01T${hm}:00+09:00`;
  assert.equal(needsRefresh(at('07:00'), at('07:00')), false);
  assert.equal(needsRefresh(at('07:00'), at('07:04')), false); // 같은 07:00 구간
  assert.equal(needsRefresh(at('07:00'), at('07:05')), true); // 원천은 5분마다 갱신된다
  assert.equal(needsRefresh(at('07:05'), at('07:20')), true);
  assert.equal(needsRefresh(at('07:30'), at('07:25')), false); // 원천이 더 오래됐으면 받지 않는다
  assert.equal(needsRefresh('2026-11-30T23:55:00+09:00', '2026-12-01T00:00:00+09:00'), true); // 날짜가 바뀌어도
  assert.equal(needsRefresh(null, at('07:00')), true); // 저장된 시각을 모르면 받는다
  assert.equal(needsRefresh(at('07:00'), 'nope'), true); // 원천 시각을 모르면 받는다
  // 구간 길이는 인자로 바꿀 수 있다 — 15분이면 07:00과 07:10은 같은 구간
  assert.equal(needsRefresh(at('07:00'), at('07:10'), 15), false);
  assert.equal(needsRefresh(at('07:10'), at('07:15'), 15), true);
});

test('API 장애로 보는 실패는 시간 초과·연결 실패·5xx뿐 — 데이터 없음·4xx·검증 실패·중단은 아니다', () => {
  for (const e of ['시간 초과', 'fetch failed', 'HTTP 500', 'HTTP 503']) assert.equal(isOutage(e), true, e);
  for (const e of ['데이터 없음(INFO-200 해당하는 데이터가 없습니다.)', 'HTTP 404', '요청과 다른 장소: POI009', '인구 구간 오류', '중단', '']) {
    assert.equal(isOutage(e), false, e);
  }
});
