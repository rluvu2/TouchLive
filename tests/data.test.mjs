// 데이터 계약 점검 — 실데이터 표본(tests/fixtures, 2026-12-02 11:35 기준)이 계약(CLAUDE.md 5장)을 지키고 지오 자산과 맞는지 본다.
// 실시간 데이터(public/data)는 커밋하지 않는다(해석 결정 #18). 지오 자산이나 정규화가 바뀌면 실데이터를 받아 표본을 다시 복사한다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateOutputs } from '../scripts/fetch_place_data.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const geo = read('../public/assets/seoul_places.geo.json');
const data = read('./fixtures/places_live.json');
const meta = read('./fixtures/meta.json');

test('지오 자산: 121곳, 고유 id, 대표점이 지도 범위 안, path가 있다', () => {
  assert.equal(geo.places.length, 121);
  assert.equal(new Set(geo.places.map((p) => p.id)).size, 121);
  const { w, h } = geo.bounds;
  for (const p of geo.places) {
    assert.ok(p.x > 0 && p.x < w && p.y > 0 && p.y < h, `${p.id} 대표점`);
    assert.match(p.d, /^M\d+ \d+l/, `${p.id} path`);
    assert.ok(p.areaKm2 > 0);
  }
});

test('실데이터 표본이 검증을 통과하고 좌표가 지오 자산과 같다', () => {
  const ids = new Set(geo.places.map((p) => p.id));
  assert.deepEqual(validateOutputs({ data, meta }, ids), []);
  const byId = new Map(geo.places.map((p) => [p.id, p]));
  for (const n of data.nodes) {
    const g = byId.get(n.id);
    assert.deepEqual([n.svgX, n.svgY, n.label], [g.x, g.y, g.name], n.id);
  }
});

test('라운드 필드는 JSON에 없다(해석 결정 #2)', () => {
  for (const k of ['question', 'winCondition', 'targetValue', 'activeSector']) assert.equal(k in data, false, k);
});
