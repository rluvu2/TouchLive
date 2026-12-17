// @ts-check
/** 화면 표시 형식. 시각은 항상 KST로 보인다(CLAUDE.md 5장). */

const KST_PARTS = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const NUMBER = new Intl.NumberFormat('ko-KR');
const DECIMAL_1 = new Intl.NumberFormat('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** @param {Date} d */
function kstParts(d) {
  /** @type {Record<string, string>} */
  const o = {};
  for (const p of KST_PARTS.formatToParts(d)) o[p.type] = p.value;
  return o;
}

/**
 * 갱신 시각 — 오늘(KST)이면 "15:55", 아니면 "11/29 15:55".
 * @param {string | null | undefined} iso @param {Date} [now]
 */
export function formatStamp(iso, now = new Date()) {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  const p = kstParts(d);
  const n = kstParts(now);
  const clock = `${p.hour}:${p.minute}`;
  return p.year === n.year && p.month === n.month && p.day === n.day ? clock : `${p.month}/${p.day} ${clock}`;
}

/**
 * 질문을 [앞부분, 룰 부분]으로 나눈다 — 룰 부분만 룰 색으로 칠한다(QA 지침 1.2 · 2.1).
 * "실시간 인구가 가장 많은 곳" → ["실시간 인구가 ", "가장 많은 곳"], "…18,400명에 가장 가까운 곳" → […, "18,400명에 가장 가까운 곳"].
 * 룰 명제 꼴(해석 결정 #19)이 아니면 null.
 * @param {string} text @returns {[string, string] | null}
 */
export function splitQuestion(text) {
  const m = /(?:\S+에 )?가장 \S+ 곳$/.exec(text);
  return m ? [text.slice(0, m.index), m[0]] : null;
}

/**
 * 데이터가 묵었는가 — 기준 시각이 staleMs보다 오래됐으면 true. 시각을 읽을 수 없으면 묵은 것으로 본다(실시간인 척하지 않게).
 * @param {string | null | undefined} iso @param {number} staleMs @param {number} [now]
 */
export function isStale(iso, staleMs, now = Date.now()) {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return !Number.isFinite(t) || now - t > staleMs;
}

/** @param {number} n */
export const formatCount = (n) => NUMBER.format(Math.round(n));

/**
 * 값의 숫자 부분 — 비율(%)은 소수 한 자리("22.4"), 그 밖은 정수에 천 단위 쉼표("18,400").
 * @param {number} n @param {string} unit
 */
export const formatMetric = (n, unit) => (unit === '%' ? DECIMAL_1.format(n) : formatCount(n));

/** 값과 단위 — "22.4%" · "18,400명" @param {number} n @param {string} unit */
export const formatValue = (n, unit) => `${formatMetric(n, unit)}${unit}`;

/** 두 값의 차이 — 비율끼리의 차이는 %p("1.5%p"), 그 밖은 값과 같은 단위 @param {number} n @param {string} unit */
export const formatDiff = (n, unit) => `${formatMetric(n, unit)}${unit === '%' ? '%p' : unit}`;

/**
 * 순위 이름 — 1위에는 "면제", 꼴찌에는 "당첨"을 붙이고, 같은 순위가 여럿이면 앞에 "공동"을 붙인다.
 * 손가락 자리의 결과 말풍선과 순위표가 같이 쓴다.
 * @param {{ slot: number, rank: number, isFirst: boolean, isLast: boolean }[]} ranked
 * @returns {Map<number, { rank: string, note: string }>} 플레이어 슬롯 → 이름
 */
export function rankLabels(ranked) {
  /** @type {Map<number, number>} */
  const count = new Map();
  for (const e of ranked) count.set(e.rank, (count.get(e.rank) ?? 0) + 1);
  return new Map(
    ranked.map((e) => {
      const co = (count.get(e.rank) ?? 0) > 1 ? '공동 ' : '';
      if (e.isLast) return [e.slot, { rank: `${co}꼴찌`, note: '당첨' }];
      if (e.isFirst) return [e.slot, { rank: `${co}1위`, note: '면제' }];
      return [e.slot, { rank: `${co}${e.rank}위`, note: '' }];
    }),
  );
}
