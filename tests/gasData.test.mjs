// 기름값 수집(scripts/fetch_gas_data.mjs) — 좌표 변환 · 조회 범위 · 이름 · 서울 필터 · 검증 · 반영 시각 · 호출 장부(해석 결정 #24)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  BRANDS,
  CALLS_PER_RUN,
  CENTERS,
  COVER_RADIUS_M,
  DAILY_CALL_BUDGET,
  MAX_ATTEMPTS_PER_SLOT,
  OPINET_KEY_PATTERN,
  buildGasOutputs,
  canAttempt,
  clipName,
  disambiguateLabels,
  katecToWgs84,
  keyShape,
  latestSlot,
  mapProjector,
  mergeResponses,
  needsGasRefresh,
  parseAround,
  recordLedger,
  seoulTest,
  shortStationName,
  stationLabel,
  stationNode,
  validateGasOutputs,
  wgs84ToKatec,
} from '../scripts/fetch_gas_data.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const geo = read('../public/assets/seoul_places.geo.json');
const boundary = read('../data-src/seoul_boundary.json');
// 실데이터 표본(2026-12-02 12:00 반영분, 서울 394곳)과 오피넷 반경 검색 응답 하나(은평·고양 경계 부근, 휘발유 8곳)
const live = read('./fixtures/gas_live.json');
const meta = read('./fixtures/gas_meta.json');
const rawText = readFileSync(new URL('./fixtures/opinet_aroundAll.json', import.meta.url), 'utf8');

const project = mapProjector(geo.projection);
const inSeoul = seoulTest(boundary.ring.map(([lon, lat]) => project(lat, lon)));
const places = geo.places.map((p) => ({ name: p.name, x: p.x, y: p.y }));
const ctx = { project, inSeoul, places };

test('KATEC → 경위도: 오피넷 상세의 GS타워 주유소(강남구 논현로 516)가 제자리에 온다, 왕복 오차 1 m 안', () => {
  const [lat, lon] = katecToWgs84(314996.159, 544938.50758);
  assert.ok(Math.abs(lat - 37.5026) < 0.001 && Math.abs(lon - 127.0364) < 0.001, `${lat}, ${lon}`);
  const [x, y] = wgs84ToKatec(lat, lon);
  assert.ok(Math.hypot(x - 314996.159, y - 544938.50758) < 1);
});

test('조회 중심 16곳이 서울 경계 안을 빠짐없이 덮는다(경계선 50 m 간격 + 안쪽 격자, 반경 5 km에 50 m 여유)', () => {
  assert.equal(CENTERS.length, 16);
  assert.equal(CALLS_PER_RUN, 32);
  assert.ok(COVER_RADIUS_M <= 4950);
  const ring = boundary.ring;
  const inside = (lon, lat) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const far = (lat, lon) => {
    const [x, y] = wgs84ToKatec(lat, lon);
    return Math.min(...CENTERS.map(([cx, cy]) => Math.hypot(x - cx, y - cy)));
  };
  let worst = 0;
  ring.forEach(([lon, lat], i) => {
    const [lon2, lat2] = ring[(i + 1) % ring.length];
    const steps = Math.max(1, Math.ceil(Math.hypot((lon2 - lon) * 88000, (lat2 - lat) * 111000) / 50));
    for (let k = 0; k < steps; k++) worst = Math.max(worst, far(lat + ((lat2 - lat) * k) / steps, lon + ((lon2 - lon) * k) / steps));
  });
  const lons = ring.map((p) => p[0]);
  const lats = ring.map((p) => p[1]);
  for (let lat = Math.min(...lats); lat <= Math.max(...lats); lat += 0.004) {
    for (let lon = Math.min(...lons); lon <= Math.max(...lons); lon += 0.005) if (inside(lon, lat)) worst = Math.max(worst, far(lat, lon));
  }
  assert.ok(worst <= COVER_RADIUS_M, `가장 먼 점까지 ${worst.toFixed(0)} m`);
});

test('짧은 이름 — 법인·정유사 이름과 끝의 "주유소"를 떼고, 상표를 앞에 붙인다', () => {
  const cases = [
    ['HD현대오일뱅크㈜직영 남서울셀프주유소', 'HDO', '현대 남서울셀프'],
    ['(주)태영 구도일주유소 한인', 'SOL', 'S-OIL 한인'],
    ['(주)신용 구도일주유소화랑로', 'SOL', 'S-OIL 화랑로'],
    ['구도일주유소 동천', 'SOL', 'S-OIL 동천'],
    ['SK서광주유소', 'SKE', 'SK서광'],
    ['지에스칼텍스㈜에너지플러스허브GS타워', 'GSC', 'GS타워'],
    ['에너지플러스허브 삼방주유소', 'GSC', 'GS 삼방'],
    ['대성산업(주)직영 터미널(고속)주유소', 'GSC', 'GS 터미널고속'],
    ['대득에너지(금천셀프주유소)', 'GSC', 'GS 금천셀프'],
    ['㈜오일마스터강서지점 등촌주유소', 'HDO', '현대 등촌'],
    ['(주)서울에너지 직영', 'SOL', 'S-OIL 서울에너지'],
    ['태릉솔밭지점 유한책임회사 동하석유', 'SOL', 'S-OIL 태릉솔밭'],
    ['오일프러스 셀프', 'SKE', 'SK 오일프러스셀프'],
    ['장삼 쌍둥이 주유소', 'HDO', '현대 쌍둥이'],
    ['한영주유소 (한화)', 'HDO', '현대 한영'],
    ['능동주유소 ㈜케이에스넷', 'RTO', '알뜰 능동'],
    ['현대주유소', 'HDO', '현대주유소'],
    ['(주)역곡주유소', 'ETC', '역곡'],
  ];
  for (const [name, brand, label] of cases) assert.equal(stationLabel(name, brand), label, name);
  assert.equal(shortStationName('형산석유(주)원주유소'), '원주유소'); // 한 글자만 남으면 그대로
  assert.equal(BRANDS.RTO.short, '알뜰');
});

test('마커 한 줄을 넘는 이름은 줄임표로 자른다 — 한글 7자, 영문·숫자는 0.6자', () => {
  assert.equal(stationLabel('에스에스오토셀프', 'HDO'), '현대 에스에스오토…');
  assert.equal(stationLabel('영등포제일셀프주유소', 'HDO'), '현대 영등포제일셀프'); // 딱 7자
  assert.equal(clipName('신월IC셀프'), '신월IC셀프');
  assert.equal(clipName('옥수하이웨이스테이션'), '옥수하이웨이…');
  for (const n of live.nodes) {
    const name = n.label.replace(/^(?:SK|GS|현대|S-OIL|알뜰|E1|SK가스) /, '').replace(/[①-⑨]$/, '');
    const w = [...name].reduce((s, ch) => s + (/[\x20-\x7E]/.test(ch) ? 0.6 : 1), 0);
    assert.ok(w <= 7, `${n.label}`);
  }
});

test('같은 이름이 가까이 있으면(한 구역에 같이 나올 수 있으면) 서쪽부터 ①②를 붙이고, 멀면 그대로 둔다', () => {
  const n = (id, label, svgX) => ({ id, label, svgX, svgY: 0 });
  const out = disambiguateLabels([n('B', 'GS 대원', 3000), n('A', 'GS 대원', 1000), n('C', 'SK 목동', 0), n('D', 'SK 목동', 20000)]);
  assert.deepEqual(
    out.map((x) => x.label),
    ['GS 대원②', 'GS 대원①', 'SK 목동', 'SK 목동'],
  );
  assert.ok(new Set(live.nodes.map((x) => x.label)).size >= live.nodes.length - 4, '표본에 같은 이름은 멀리 떨어진 몇 쌍뿐');
});

test('반경 검색 응답 → 주유소: 서울 경계 밖은 빼고, 지도 좌표 · 상표 이름 · 가까운 장소를 채운다', () => {
  const list = parseAround(rawText);
  assert.equal(list.length, 8);
  assert.equal(parseAround('<RESULT></RESULT>'), null);
  assert.deepEqual(parseAround('{"RESULT": {"OIL":[ ]} }'), []); // 틀린 키·한도 초과도 이렇게 온다 — 수집은 빈 결과를 실패로 본다
  const stations = mergeResponses([{ fuel: 'gasoline', list }]);
  assert.equal(stations.size, 8);
  const nodes = [...stations.values()].map((s) => stationNode(s, ctx)).filter(Boolean);
  assert.ok(nodes.length > 0 && nodes.length < 8, `서울 안 ${nodes.length}곳(나머지는 고양·의정부)`);
  for (const n of nodes) {
    assert.match(n.id, /^A\d{7}$/);
    assert.equal(n.metricUnit, '원');
    assert.equal(n.metricValue, n.meta.gasoline);
    assert.equal(n.meta.diesel, null); // 이 응답은 휘발유뿐
    assert.ok(n.svgX > 0 && n.svgX < geo.bounds.w && n.svgY > 0 && n.svgY < geo.bounds.h, n.id);
    assert.ok(places.some((p) => p.name === n.meta.near));
    assert.equal(n.subLabel, BRANDS[n.meta.brand].name);
  }
});

test('실데이터 표본이 검증을 통과하고, 가격 · 위치 · 메타가 계약을 지킨다', () => {
  assert.deepEqual(validateGasOutputs({ data: live, meta }), []);
  assert.equal(meta.stationCount, live.nodes.length);
  for (const k of ['question', 'winCondition', 'targetValue', 'activeSector']) assert.equal(k in live, false, k); // 해석 결정 #2
  for (const n of live.nodes) assert.ok(inSeoul(n.svgX, n.svgY), `${n.id} 서울 안`);
  const both = live.nodes.filter((n) => n.meta.gasoline !== null && n.meta.diesel !== null);
  assert.ok(both.length >= 380, `두 유종 모두 ${both.length}곳`);
});

test('검증은 가격 · 단위 · 주유소 수 · 메타 불일치를 잡는다', () => {
  const broken = structuredClone(live);
  broken.nodes[0].meta.gasoline = 99;
  broken.nodes[1].metricUnit = '명';
  broken.nodes[2].meta.gasoline = null;
  broken.nodes[2].meta.diesel = null;
  const problems = validateGasOutputs({ data: broken, meta });
  assert.ok(problems.some((p) => p.includes('휘발유 가격 오류')));
  assert.ok(problems.some((p) => p.includes('metricUnit')));
  assert.ok(problems.some((p) => p.includes('하나도 없다')));
  const few = buildGasOutputs(live.nodes.slice(0, 10), 'live', live.updatedAt);
  assert.ok(validateGasOutputs(few).some((p) => p.includes('10곳뿐')));
  assert.ok(validateGasOutputs({ data: live, meta: { ...meta, updatedAt: '2026-12-02T09:00:00+09:00' } }).some((p) => p.includes('meta.updatedAt')));
});

test('반영 시각: 02 · 09 · 12 · 16 · 19시(KST)에서 15분 지난 뒤부터 그 반영분을 받는다', () => {
  const at = (kst) => new Date(`${kst}+09:00`);
  assert.equal(latestSlot(at('2026-12-02T12:14:59')), '2026-12-02T09:00:00+09:00');
  assert.equal(latestSlot(at('2026-12-02T12:15:00')), '2026-12-02T12:00:00+09:00');
  assert.equal(latestSlot(at('2026-12-02T18:00:00')), '2026-12-02T16:00:00+09:00');
  assert.equal(latestSlot(at('2026-12-02T23:59:00')), '2026-12-02T19:00:00+09:00');
  assert.equal(latestSlot(at('2026-12-03T01:30:00')), '2026-12-02T19:00:00+09:00'); // 01시 반영은 02시와 함께 받는다
  assert.equal(latestSlot(at('2026-12-03T02:20:00')), '2026-12-03T02:00:00+09:00');
  assert.equal(latestSlot(new Date('2026-12-31T15:30:00Z')), '2026-12-31T19:00:00+09:00'); // UTC 러너에서도 KST로 센다(KST 1월 1일 00:30)
  assert.equal(needsGasRefresh('2026-12-02T12:00:00+09:00', at('2026-12-02T15:59:00')), false);
  assert.equal(needsGasRefresh('2026-12-02T12:00:00+09:00', at('2026-12-02T16:20:00')), true);
  assert.equal(needsGasRefresh(undefined, at('2026-12-02T16:20:00')), true);
});

test('호출 장부: 반영분마다 시도는 3번까지, 하루 자동 갱신 몫(240건)을 넘지 않는다, 날이 바뀌면 다시 센다', () => {
  const now = new Date('2026-12-02T16:20:00+09:00');
  const slot = latestSlot(now);
  let ledger = null;
  for (let i = 0; i < MAX_ATTEMPTS_PER_SLOT; i++) {
    assert.equal(canAttempt(ledger, slot, { now }).ok, true, `${i + 1}번째`);
    ledger = recordLedger(ledger, slot, 2, { now, attempt: true });
  }
  assert.equal(canAttempt(ledger, slot, { now }).ok, false);
  assert.equal(canAttempt(ledger, slot, { now, force: true }).ok, true); // 수동 갱신은 시도 수를 보지 않는다
  assert.equal(canAttempt(ledger, '2026-12-02T19:00:00+09:00', { now }).ok, true); // 다음 반영분
  const full = { day: '2026-12-02', calls: DAILY_CALL_BUDGET - CALLS_PER_RUN + 1, slot: null, attempts: 0 };
  assert.equal(canAttempt(full, slot, { now }).ok, false);
  assert.equal(canAttempt(full, slot, { now, force: true }).ok, true); // 수동은 하루 한도(300)까지
  assert.equal(canAttempt(full, slot, { now: new Date('2026-12-03T09:20:00+09:00') }).ok, true);
  assert.deepEqual(recordLedger(full, slot, 32, { now: new Date('2026-12-03T02:20:00+09:00') }), { day: '2026-12-03', calls: 32, slot, attempts: 0, rev: '' });
});

test('호출 장부: 새 커밋이 배포되면 그 반영분 시도 수를 0부터 다시 센다(하루 호출 수는 그대로)', () => {
  const now = new Date('2026-12-02T16:40:00+09:00');
  const slot = latestSlot(now);
  let ledger = null;
  for (let i = 0; i < MAX_ATTEMPTS_PER_SLOT; i++) ledger = recordLedger(ledger, slot, 1, { now, attempt: true, rev: 'aaa' });
  assert.equal(canAttempt(ledger, slot, { now, rev: 'aaa' }).ok, false);
  assert.equal(canAttempt(ledger, slot, { now, rev: 'bbb' }).ok, true);
  const next = recordLedger(ledger, slot, 1, { now, attempt: true, rev: 'bbb' });
  assert.deepEqual([next.attempts, next.calls, next.rev], [1, MAX_ATTEMPTS_PER_SLOT + 1, 'bbb']);
  // 예전 장부(rev 없음)도 새 커밋이면 다시 센다
  assert.equal(canAttempt({ day: '2026-12-02', calls: 3, slot, attempts: 3 }, slot, { now, rev: 'bbb' }).ok, true);
});

test('키 모양 점검은 값을 드러내지 않고 모양만 말한다 — 오피넷 키 모양이 아니면 부르지 않는다', () => {
  assert.equal(OPINET_KEY_PATTERN.test('F123456789'), true);
  assert.equal(OPINET_KEY_PATTERN.test('a'.repeat(30)), false); // 서울시 키(30자)가 잘못 들어간 경우
  assert.equal(keyShape('F123456789'), '영문·숫자 10자(정상 모양)');
  assert.match(keyShape('a'.repeat(30)), /^정상 모양이 아니다\(30자 —/);
  const quoted = keyShape('"F123456789"');
  assert.match(quoted, /12자, 영문·숫자 아닌 글자 있음/);
  assert.ok(!quoted.includes('123456789'));
  assert.match(keyShape('OPINET_API_KEY=F123456789'), /25자/);
});
