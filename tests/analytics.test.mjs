// 측정(해석 결정 #26)의 순수 함수 — 모드 판정 · 매개변수 정리 · 웹 바이탈 계산.
// analytics.js · webVitals.js는 import 시점에 window · document를 건드리지 않는다(이 테스트가 Node에서 import한다).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyticsMode, isLocalHost, sanitizeParams } from '../src/analytics/analytics.js';
import { clsFromShifts, inpFromDurations, rateVital, vitalValue } from '../src/analytics/webVitals.js';

const PROD = 'rluvu2.github.io';
/** @param {Partial<{ hostname: string, search: string, webdriver: boolean, stored: string | null }>} o */
const mode = (o) => analyticsMode({ hostname: PROD, search: '', webdriver: false, stored: null, ...o });

test('analyticsMode: 배포 주소의 사람 브라우저만 측정 · 광고를 켠다', () => {
  assert.deepEqual(mode({}), { measure: true, debug: false, env: 'production', ads: 'live', remember: null });
});

test('analyticsMode: 로컬 주소는 측정을 끄고 광고는 자리만 보인다', () => {
  for (const hostname of ['localhost', '127.0.0.1', '[::1]', 'touch.local', '10.0.0.5', '192.168.0.12', '172.16.0.1', '172.31.255.254', '']) {
    const m = mode({ hostname });
    assert.equal(m.env, 'local', hostname);
    assert.equal(m.measure, false, hostname);
    assert.equal(m.ads, 'placeholder', hostname);
  }
});

test('isLocalHost: 사설 대역 밖은 로컬이 아니다', () => {
  for (const h of ['172.15.0.1', '172.32.0.1', '192.169.0.1', '11.0.0.1', 'example.com', 'local.example.com', 'rluvu2.github.io']) {
    assert.equal(isLocalHost(h), false, h);
  }
  assert.equal(isLocalHost('LOCALHOST'), true);
  assert.equal(isLocalHost('pc.local.'), true);
});

test('analyticsMode: 자동화 브라우저(webdriver)는 측정 · 광고를 모두 끄고, 로컬이면 광고 자리는 보인다', () => {
  assert.deepEqual(mode({ webdriver: true }), { measure: false, debug: false, env: 'automation', ads: 'off', remember: null });
  const local = mode({ webdriver: true, hostname: 'localhost' });
  assert.equal(local.env, 'local');
  assert.equal(local.ads, 'placeholder');
  assert.equal(local.measure, false);
});

test('analyticsMode: ?ga_debug=1이면 어디서든 측정을 켜고 기억한다 — 광고 모드는 바꾸지 않는다', () => {
  for (const o of [{ hostname: 'localhost' }, { webdriver: true }, {}]) {
    const m = mode({ ...o, search: '?ga_debug=1' });
    assert.equal(m.measure, true);
    assert.equal(m.debug, true);
    assert.equal(m.remember, 'set');
  }
  assert.equal(mode({ hostname: 'localhost', search: '?ga_debug=1' }).ads, 'placeholder');
  assert.equal(mode({ webdriver: true, search: '?x=1&ga_debug=1' }).ads, 'off');
});

test('analyticsMode: 기억한 디버그는 다음 페이지에서도 켜지고, ?ga_debug=0이면 끄고 지운다', () => {
  const kept = mode({ hostname: 'localhost', stored: '1' });
  assert.equal(kept.debug, true);
  assert.equal(kept.measure, true);
  assert.equal(kept.remember, null);

  const off = mode({ hostname: 'localhost', stored: '1', search: '?ga_debug=0' });
  assert.equal(off.debug, false);
  assert.equal(off.measure, false);
  assert.equal(off.remember, 'clear');

  const prodOff = mode({ stored: '1', search: '?ga_debug=0' });
  assert.equal(prodOff.debug, false);
  assert.equal(prodOff.measure, true, '배포 주소는 디버그만 끄고 측정은 그대로');

  assert.equal(mode({ search: '?ga_debug=true' }).debug, false, '1만 켠다');
});

test('sanitizeParams: undefined · null · NaN · Infinity를 빼고 문자열은 100자에서 자른다', () => {
  const long = '가'.repeat(150);
  const out = sanitizeParams({ a: 1, b: undefined, c: null, d: Number.NaN, e: Infinity, f: -Infinity, g: 'x', h: false, i: 0, j: '', k: long });
  assert.deepEqual(Object.keys(out), ['a', 'g', 'h', 'i', 'j', 'k']);
  assert.equal(out.k, '가'.repeat(100));
  assert.equal(out.h, false);
  assert.equal(out.i, 0);
  assert.deepEqual(sanitizeParams(undefined), {});
});

test('sanitizeParams: 이모지(서로게이트 쌍)를 반으로 자르지 않는다', () => {
  const s = sanitizeParams({ t: '🎲'.repeat(120) }).t;
  assert.equal(Array.from(String(s)).length, 100);
  assert.ok(!/[\uD800-\uDBFF]$/.test(String(s)));
});

test('rateVital: 경계값은 아래 등급이다', () => {
  assert.equal(rateVital('LCP', 2500), 'good');
  assert.equal(rateVital('LCP', 2501), 'needs-improvement');
  assert.equal(rateVital('LCP', 4000), 'needs-improvement');
  assert.equal(rateVital('LCP', 4001), 'poor');
  assert.equal(rateVital('CLS', 0.1), 'good');
  assert.equal(rateVital('CLS', 0.11), 'needs-improvement');
  assert.equal(rateVital('CLS', 0.26), 'poor');
  assert.equal(rateVital('INP', 200), 'good');
  assert.equal(rateVital('INP', 499), 'needs-improvement');
  assert.equal(rateVital('INP', 501), 'poor');
  assert.equal(rateVital('FCP', 1800), 'good');
  assert.equal(rateVital('FCP', 3000), 'needs-improvement');
  assert.equal(rateVital('FCP', 3001), 'poor');
  assert.equal(rateVital('TTFB', 800), 'good');
  assert.equal(rateVital('TTFB', 1800), 'needs-improvement');
  assert.equal(rateVital('TTFB', 1801), 'poor');
  assert.throws(() => rateVital(/** @type {any} */ ('FID'), 1));
});

test('vitalValue: ms는 정수, CLS는 소수 셋째 자리', () => {
  assert.equal(vitalValue('LCP', 1234.56), 1235);
  assert.equal(vitalValue('CLS', 0.123456), 0.123);
});

test('clsFromShifts: 세션 창(간격 1초 미만 · 길이 5초 미만) 중 가장 큰 합, 입력 직후 이동은 뺀다', () => {
  assert.equal(clsFromShifts([]), 0);
  // 한 창: 0.1 + 0.2(0.5초 뒤)
  assert.equal(round(clsFromShifts([{ value: 0.1, startTime: 100 }, { value: 0.2, startTime: 600 }])), 0.3);
  // 1초 이상 떨어지면 새 창 — 큰 쪽
  assert.equal(round(clsFromShifts([{ value: 0.1, startTime: 100 }, { value: 0.2, startTime: 1100 }])), 0.2);
  // 입력 직후는 뺀다
  assert.equal(round(clsFromShifts([{ value: 0.5, startTime: 100, hadRecentInput: true }, { value: 0.05, startTime: 200 }])), 0.05);
  // 0.9초 간격으로 이어져도 창은 5초에서 끊긴다: 0~4.5초(6개) | 5.4초부터 새 창
  const chain = Array.from({ length: 10 }, (_, i) => ({ value: 0.01, startTime: i * 900 }));
  assert.equal(round(clsFromShifts(chain)), 0.06);
  // 순서가 섞여 와도 시각 순으로 본다
  assert.equal(round(clsFromShifts([{ value: 0.2, startTime: 600 }, { value: 0.1, startTime: 100 }])), 0.3);
});

test('inpFromDurations: 50개 미만은 최대값, 50개 이상은 50개마다 하나씩 건너뛴다', () => {
  assert.equal(inpFromDurations([]), null);
  assert.equal(inpFromDurations([40, 120, 80]), 120);
  const fifty = Array.from({ length: 50 }, (_, i) => i + 1); // 1..50
  assert.equal(inpFromDurations(fifty), 49);
  const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(inpFromDurations(hundred), 98);
  // 전체 상호작용 수(40ms 미만 포함)를 따로 주면 그 수로 건너뛴다
  assert.equal(inpFromDurations([300, 200, 100], 120), 100);
  assert.equal(inpFromDurations([300, 200, 100], 10), 300);
});

/** @param {number} v */
function round(v) {
  return Math.round(v * 1e6) / 1e6;
}
