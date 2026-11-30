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

/** @param {number} n */
export const formatCount = (n) => NUMBER.format(Math.round(n));
