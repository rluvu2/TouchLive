import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as tick } from 'node:timers/promises';
import { keepScreenOn } from '../src/pages/screenWakeLock.js';

class FakeSentinel extends EventTarget {
  released = false;
  async release() {
    if (this.released) return;
    this.released = true;
    this.dispatchEvent(new Event('release'));
  }
}

class FakeDoc extends EventTarget {
  visibilityState = 'visible';
  documentElement = { dataset: {} };
  /** @param {'visible' | 'hidden'} s */
  setVisibility(s) {
    this.visibilityState = s;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

/** @param {{ failFirst?: number }} [o] */
function fakeNav(o = {}) {
  let fails = o.failFirst ?? 0;
  const nav = {
    requests: 0,
    /** @type {FakeSentinel[]} */
    sentinels: [],
    wakeLock: {
      async request(type) {
        assert.equal(type, 'screen');
        nav.requests++;
        if (fails-- > 0) throw new DOMException('denied', 'NotAllowedError');
        const s = new FakeSentinel();
        nav.sentinels.push(s);
        return s;
      },
    },
  };
  return nav;
}

test('지원하지 않는 브라우저(또는 http:// 주소)에서는 조용히 넘어간다', () => {
  const doc = new FakeDoc();
  const stop = keepScreenOn({ nav: /** @type {any} */ ({}), doc: /** @type {any} */ (doc) });
  assert.equal(doc.documentElement.dataset.wakeLock, 'unsupported');
  stop();
});

test('화면 잠금을 걸고, 탭을 벗어났다 돌아오면 다시 건다', async () => {
  const doc = new FakeDoc();
  const nav = fakeNav();
  keepScreenOn({ nav: /** @type {any} */ (nav), doc: /** @type {any} */ (doc) });
  await tick(0);
  assert.equal(doc.documentElement.dataset.wakeLock, 'on');
  assert.equal(nav.requests, 1);
  // 탭 전환 → 브라우저가 잠금을 푼다
  doc.setVisibility('hidden');
  await nav.sentinels[0].release();
  assert.equal(doc.documentElement.dataset.wakeLock, 'off');
  doc.dispatchEvent(new Event('click')); // 숨은 상태에서는 다시 걸지 않는다
  await tick(0);
  assert.equal(nav.requests, 1);
  doc.setVisibility('visible');
  await tick(0);
  assert.equal(nav.requests, 2);
  assert.equal(doc.documentElement.dataset.wakeLock, 'on');
});

test('첫 요청이 거절되면 다음 탭 때 다시 시도한다', async () => {
  const doc = new FakeDoc();
  const nav = fakeNav({ failFirst: 1 });
  keepScreenOn({ nav: /** @type {any} */ (nav), doc: /** @type {any} */ (doc) });
  await tick(0);
  assert.equal(doc.documentElement.dataset.wakeLock, 'off');
  doc.dispatchEvent(new Event('touchend'));
  await tick(0);
  assert.equal(nav.requests, 2);
  assert.equal(doc.documentElement.dataset.wakeLock, 'on');
  doc.dispatchEvent(new Event('click')); // 이미 걸려 있으면 다시 요청하지 않는다
  await tick(0);
  assert.equal(nav.requests, 2);
});

test('해제하면 잠금을 풀고 더 이상 다시 걸지 않는다', async () => {
  const doc = new FakeDoc();
  const nav = fakeNav();
  const stop = keepScreenOn({ nav: /** @type {any} */ (nav), doc: /** @type {any} */ (doc) });
  await tick(0);
  stop();
  await tick(0);
  assert.equal(nav.sentinels[0].released, true);
  assert.equal(doc.documentElement.dataset.wakeLock, 'off');
  doc.setVisibility('visible');
  doc.dispatchEvent(new Event('click'));
  await tick(0);
  assert.equal(nav.requests, 1);
});
