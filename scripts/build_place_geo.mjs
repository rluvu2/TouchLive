// @ts-check
// 서울시 주요 121장소 목록(xlsx) + 영역(zip, Shapefile) → public/assets/seoul_places.geo.json
// - 의존성 0: zip은 zlib.inflateRawSync로 메모리에서 풀고 XML·DBF·SHP를 직접 파싱한다(디스크에 풀지 않는다).
// - WGS84 경위도를 서울 중심 고정 투영(등장방형, 1단위 = 1 m, x 동쪽·y 남쪽)으로 바꾸고 단순화한다(해석 결정 #10).
// - 대표점은 영역 안에서 경계와 가장 먼 점이다. 다른 장소를 품은 영역은 품긴 장소 바깥에서 찾는다.
// 사용: node scripts/build_place_geo.mjs "data-src/서울시 주요 121장소 목록.xlsx" "data-src/서울시 주요 121장소 영역.zip"
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT_FILE = resolve(ROOT, 'public/assets/seoul_places.geo.json');
const SIMPLIFY_TOLERANCE_M = 5; // 폴리곤 단순화 허용 오차
const LABEL_PRECISION_M = 4; // 대표점 탐색 정밀도
const CONTAIN_RATIO = 0.5; // 다른 장소 꼭짓점이 이 비율 이상 안에 있으면 '품은 장소'
const MARGIN_M = 600; // 지도 가장자리 여백
const MAX_UNZIPPED_BYTES = 64 * 1024 * 1024;
const ATTRIBUTION = '서울열린데이터광장 「서울시 실시간 도시데이터」 주요 121장소 목록·영역';

/** @typedef {[number, number]} Pt */
/** @typedef {Pt[]} Ring */

// ── zip ──────────────────────────────────────────────────────────────
/** @param {Buffer} buf */
function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('zip 형식이 아니다(EOCD 없음)');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  /** @type {{ name: string, method: number, size: number, offset: number }[]} */
  const entries = [];
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip 중앙 디렉터리가 깨졌다');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    const name = new TextDecoder(flags & 0x800 ? 'utf-8' : 'euc-kr').decode(buf.subarray(p + 46, p + 46 + nameLen));
    entries.push({ name, method, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    entries,
    /** @param {(name: string) => boolean} match */
    read(match) {
      const e = entries.find((x) => match(x.name));
      if (!e) return null;
      const n = buf.readUInt16LE(e.offset + 26);
      const x = buf.readUInt16LE(e.offset + 28);
      const data = buf.subarray(e.offset + 30 + n + x, e.offset + 30 + n + x + e.size);
      if (e.method === 0) return Buffer.from(data);
      if (e.method === 8) return inflateRawSync(data, { maxOutputLength: MAX_UNZIPPED_BYTES });
      throw new Error(`지원하지 않는 압축 방식(${e.method}): ${e.name}`);
    },
  };
}

// ── xlsx ─────────────────────────────────────────────────────────────
/** @param {string} s */
function decodeXml(s) {
  return s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (m, g) => {
    const k = g.toLowerCase();
    if (k === 'lt') return '<';
    if (k === 'gt') return '>';
    if (k === 'quot') return '"';
    if (k === 'apos') return "'";
    if (k === 'amp') return '&';
    return String.fromCodePoint(k.startsWith('#x') ? parseInt(k.slice(2), 16) : Number(k.slice(1)));
  });
}

/** @param {string} col 'A' → 0, 'AB' → 27 */
function colIndex(col) {
  let n = 0;
  for (const ch of col) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** 첫 시트를 문자열 2차원 배열로 읽는다. @param {Buffer} buf */
function readXlsxRows(buf) {
  const zip = readZip(buf);
  const ssXml = zip.read((n) => n === 'xl/sharedStrings.xml')?.toString('utf8') ?? '';
  const shared = [...ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    decodeXml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')),
  );
  const sheet = zip.read((n) => n === 'xl/worksheets/sheet1.xml');
  if (!sheet) throw new Error('xlsx에 첫 시트(sheet1.xml)가 없다');
  return [...sheet.toString('utf8').matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((row) => {
    /** @type {string[]} */
    const cells = [];
    for (const c of row[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[2] ?? '';
      const inner = c[3] ?? '';
      const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value = '';
      if (/\bt="s"/.test(attrs)) value = shared[Number(v)] ?? '';
      else if (/\bt="inlineStr"/.test(attrs)) value = decodeXml(inner.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? '');
      else value = v === undefined ? '' : decodeXml(v);
      cells[colIndex(c[1])] = value.trim();
    }
    return cells;
  });
}

// ── shapefile ────────────────────────────────────────────────────────
/** @param {Buffer} buf @param {string} encoding */
function readDbf(buf, encoding) {
  const count = buf.readUInt32LE(4);
  const headerLen = buf.readUInt16LE(8);
  const recLen = buf.readUInt16LE(10);
  /** @type {{ name: string, len: number }[]} */
  const fields = [];
  for (let off = 32; off < headerLen - 1 && buf[off] !== 0x0d; off += 32) {
    fields.push({ name: buf.toString('latin1', off, off + 11).replace(/\0[\s\S]*$/, ''), len: buf[off + 16] });
  }
  const dec = new TextDecoder(encoding);
  /** @type {{ deleted: boolean, values: Record<string, string> }[]} */
  const rows = [];
  for (let i = 0; i < count; i++) {
    let q = headerLen + i * recLen;
    const deleted = buf[q] === 0x2a; // '*'
    q += 1;
    /** @type {Record<string, string>} */
    const values = {};
    for (const f of fields) {
      values[f.name] = dec.decode(buf.subarray(q, q + f.len)).replace(/\0/g, '').trim();
      q += f.len;
    }
    rows.push({ deleted, values });
  }
  return rows;
}

/** Polygon(5) · PolygonZ(15) · PolygonM(25)를 경위도 링 배열로 읽는다. @param {Buffer} buf */
function readShpPolygons(buf) {
  if (buf.readInt32BE(0) !== 9994) throw new Error('Shapefile(.shp) 형식이 아니다');
  /** @type {Ring[][]} */
  const shapes = [];
  let p = 100;
  while (p + 8 <= buf.length) {
    const len = buf.readInt32BE(p + 4) * 2;
    const c = p + 8;
    const type = buf.readInt32LE(c);
    if (type === 0) {
      shapes.push([]);
    } else if (type === 5 || type === 15 || type === 25) {
      const nParts = buf.readInt32LE(c + 36);
      const nPoints = buf.readInt32LE(c + 40);
      const parts = [];
      for (let k = 0; k < nParts; k++) parts.push(buf.readInt32LE(c + 44 + 4 * k));
      const base = c + 44 + 4 * nParts;
      /** @type {Ring[]} */
      const rings = [];
      for (let k = 0; k < nParts; k++) {
        const end = k + 1 < nParts ? parts[k + 1] : nPoints;
        /** @type {Ring} */
        const ring = [];
        for (let i = parts[k]; i < end; i++) ring.push([buf.readDoubleLE(base + 16 * i), buf.readDoubleLE(base + 16 * i + 8)]);
        rings.push(ring);
      }
      shapes.push(rings);
    } else {
      throw new Error(`폴리곤이 아닌 도형이다(shape type ${type})`);
    }
    p += 8 + len;
  }
  return shapes;
}

// ── 기하 ─────────────────────────────────────────────────────────────
/** @param {number} lonMin @param {number} lonMax @param {number} latMin @param {number} latMax */
function makeProjection(lonMin, lonMax, latMin, latMax) {
  const phi = (((latMin + latMax) / 2) * Math.PI) / 180;
  const mLat = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
  const mLon = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi);
  const originLon = lonMin - MARGIN_M / mLon;
  const originLat = latMax + MARGIN_M / mLat;
  return {
    originLon,
    originLat,
    metersPerDegLon: mLon,
    metersPerDegLat: mLat,
    width: (lonMax - lonMin) * mLon + 2 * MARGIN_M,
    height: (latMax - latMin) * mLat + 2 * MARGIN_M,
    /** @param {Pt} ll @returns {Pt} */
    project: ([lon, lat]) => [(lon - originLon) * mLon, (originLat - lat) * mLat],
  };
}

/** @param {Pt} a @param {Pt} b */
const sqDist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

/** 점 p와 선분 ab 사이 거리의 제곱. @param {number} px @param {number} py @param {Pt} a @param {Pt} b */
function segDistSq(px, py, a, b) {
  let [x, y] = a;
  let dx = b[0] - x;
  let dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) [x, y] = b;
    else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }
  dx = px - x;
  dy = py - y;
  return dx * dx + dy * dy;
}

/** Douglas–Peucker(열린 선). @param {Pt[]} pts @param {number} tol */
function simplifyLine(pts, tol) {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  const tol2 = tol * tol;
  while (stack.length) {
    const [a, b] = /** @type {number[]} */ (stack.pop());
    let idx = -1;
    let max = tol2;
    for (let i = a + 1; i < b; i++) {
      const d = segDistSq(pts[i][0], pts[i][1], pts[a], pts[b]);
      if (d > max) {
        max = d;
        idx = i;
      }
    }
    if (idx >= 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** 닫힌 링 단순화 + 정수 반올림. 결과는 열린 링(마지막 점 ≠ 첫 점). @param {Ring} ring @param {number} tol @returns {Ring} */
function simplifyRing(ring, tol) {
  let pts = ring;
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (pts.length > 1 && first[0] === last[0] && first[1] === last[1]) pts = pts.slice(0, -1);
  /** @param {Ring} r @returns {Ring} */
  const round = (r) => {
    /** @type {Ring} */
    const out = [];
    for (const [x, y] of r) {
      const q = /** @type {Pt} */ ([Math.round(x), Math.round(y)]);
      const prev = out[out.length - 1];
      if (!prev || prev[0] !== q[0] || prev[1] !== q[1]) out.push(q);
    }
    if (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
    return out;
  };
  if (pts.length <= 4) return round(pts);
  // 첫 점에서 가장 먼 점으로 링을 두 갈래로 나눠 단순화한다.
  let far = 1;
  for (let i = 2; i < pts.length; i++) if (sqDist(pts[0], pts[i]) > sqDist(pts[0], pts[far])) far = i;
  const a = simplifyLine(pts.slice(0, far + 1), tol);
  const b = simplifyLine([...pts.slice(far), pts[0]], tol);
  const out = round([...a.slice(0, -1), ...b.slice(0, -1)]);
  return out.length >= 3 ? out : round(pts);
}

/** even-odd 규칙의 점-다각형 포함. @param {number} x @param {number} y @param {Ring[]} rings */
function pointInRings(x, y, rings) {
  let inside = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i];
      const [xj, yj] = r[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** @param {number} x @param {number} y @param {Ring[]} rings */
function edgeDist(x, y, rings) {
  let min = Infinity;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) min = Math.min(min, segDistSq(x, y, r[i], r[j]));
  }
  return Math.sqrt(min);
}

/** @param {Ring[]} rings */
function ringsArea(rings) {
  let sum = 0;
  for (const r of rings) {
    let a = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
    sum += a / 2;
  }
  return Math.abs(sum);
}

/** @param {Ring[]} rings @returns {Pt} */
function centroid(rings) {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const f = r[j][0] * r[i][1] - r[i][0] * r[j][1];
      a += f;
      cx += (r[j][0] + r[i][0]) * f;
      cy += (r[j][1] + r[i][1]) * f;
    }
  }
  if (a === 0) return rings[0][0];
  return [cx / (3 * a), cy / (3 * a)];
}

/** 아주 작은 최대 힙. @template T */
class MaxHeap {
  /** @param {(v: T) => number} key */
  constructor(key) {
    /** @type {T[]} */
    this.items = [];
    this.key = key;
  }
  get size() {
    return this.items.length;
  }
  /** @param {T} v */
  push(v) {
    const a = this.items;
    a.push(v);
    let i = a.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.key(a[parent]) >= this.key(a[i])) break;
      [a[parent], a[i]] = [a[i], a[parent]];
      i = parent;
    }
  }
  pop() {
    const a = this.items;
    const top = a[0];
    const end = /** @type {T} */ (a.pop());
    if (a.length) {
      a[0] = end;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.key(a[l]) > this.key(a[m])) m = l;
        if (r < a.length && this.key(a[r]) > this.key(a[m])) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * 영역 안에서 경계와 가장 먼 점(polylabel 방식). exclude 영역(품긴 장소) 안은 바깥으로 친다.
 * @param {Ring[]} rings @param {Ring[][]} exclude @param {number} precision
 */
function poleOfInaccessibility(rings, exclude, precision) {
  /** @param {number} x @param {number} y */
  const signedDist = (x, y) => {
    let d = edgeDist(x, y, rings);
    for (const ex of exclude) d = Math.min(d, edgeDist(x, y, ex));
    const inside = pointInRings(x, y, rings) && !exclude.some((ex) => pointInRings(x, y, ex));
    return inside ? d : -d;
  };
  const xs = rings.flat().map((p) => p[0]);
  const ys = rings.flat().map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = Math.max(...xs) - minX;
  const h = Math.max(...ys) - minY;
  const size = Math.min(w, h);
  if (size === 0) return { x: minX, y: minY, d: 0 };
  /** @param {number} x @param {number} y @param {number} half */
  const cell = (x, y, half) => {
    const d = signedDist(x, y);
    return { x, y, half, d, max: d + half * Math.SQRT2 };
  };
  const heap = new MaxHeap((/** @type {{max:number}} */ c) => c.max);
  for (let x = minX; x < minX + w; x += size) for (let y = minY; y < minY + h; y += size) heap.push(cell(x + size / 2, y + size / 2, size / 2));
  const [cx, cy] = centroid(rings);
  let best = cell(cx, cy, 0);
  const boxCell = cell(minX + w / 2, minY + h / 2, 0);
  if (boxCell.d > best.d) best = boxCell;
  let guard = 0;
  while (heap.size && guard++ < 200000) {
    const c = heap.pop();
    if (c.d > best.d) best = c;
    if (c.max - best.d <= precision) continue;
    const q = c.half / 2;
    heap.push(cell(c.x - q, c.y - q, q));
    heap.push(cell(c.x + q, c.y - q, q));
    heap.push(cell(c.x - q, c.y + q, q));
    heap.push(cell(c.x + q, c.y + q, q));
  }
  return best;
}

/** 짧은 SVG path: 첫 점은 절대 좌표, 나머지는 상대 좌표. @param {Ring[]} rings */
function toPath(rings) {
  return rings
    .map((r) => {
      let s = `M${r[0][0]} ${r[0][1]}l`;
      for (let i = 1; i < r.length; i++) s += `${i > 1 ? ' ' : ''}${r[i][0] - r[i - 1][0]} ${r[i][1] - r[i - 1][1]}`;
      return `${s}z`;
    })
    .join('');
}

// ── main ─────────────────────────────────────────────────────────────
function main() {
  const [xlsxPath, zipPath] = process.argv.slice(2);
  if (!xlsxPath || !zipPath) {
    console.error('사용: node scripts/build_place_geo.mjs <장소 목록.xlsx> <장소 영역.zip>');
    process.exit(1);
  }

  // 1) 목록
  const rows = readXlsxRows(readFileSync(xlsxPath));
  const header = rows[0] ?? [];
  /** @param {string} name */
  const col = (name) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`목록에 '${name}' 열이 없다(열: ${header.filter(Boolean).join(', ')})`);
    return i;
  };
  const iCat = col('CATEGORY');
  const iNo = col('NO');
  const iCd = col('AREA_CD');
  const iNm = col('AREA_NM');
  const iEn = header.indexOf('ENG_NM');
  const list = rows
    .slice(1)
    .filter((r) => r[iCd])
    .map((r) => ({ id: r[iCd], no: Number(r[iNo]), name: r[iNm], nameEn: iEn >= 0 ? (r[iEn] ?? '') : '', category: r[iCat] }));
  if (new Set(list.map((p) => p.id)).size !== list.length) throw new Error('목록에 중복된 AREA_CD가 있다');

  // 2) 영역
  const zip = readZip(readFileSync(zipPath));
  /** @param {string} ext */
  const byExt = (ext) => (/** @type {string} */ n) => n.toLowerCase().endsWith(ext);
  const shp = zip.read(byExt('.shp'));
  const dbf = zip.read(byExt('.dbf'));
  if (!shp || !dbf) throw new Error('zip에 .shp 또는 .dbf가 없다');
  const prj = zip.read(byExt('.prj'))?.toString('utf8') ?? '';
  if (!/WGS[_ ]?(19)?84/i.test(prj)) throw new Error(`영역 좌표계가 WGS84가 아니다: ${prj.slice(0, 80)}`);
  const cpg = zip.read(byExt('.cpg'))?.toString('utf8').trim() ?? '';
  const records = readDbf(dbf, /utf-?8/i.test(cpg) ? 'utf-8' : 'euc-kr');
  const shapes = readShpPolygons(shp);
  if (records.length !== shapes.length) throw new Error(`DBF 레코드(${records.length})와 도형(${shapes.length}) 수가 다르다`);

  /** @type {Map<string, Ring[]>} */
  const ringsById = new Map();
  records.forEach((rec, i) => {
    if (rec.deleted || !shapes[i].length) return;
    ringsById.set(rec.values.AREA_CD, shapes[i]);
    const item = list.find((p) => p.id === rec.values.AREA_CD);
    if (item && rec.values.AREA_NM && rec.values.AREA_NM !== item.name) {
      console.warn(`  ! 이름이 다르다 ${item.id}: 목록 "${item.name}" / 영역 "${rec.values.AREA_NM}" — 목록 이름을 쓴다`);
    }
  });
  const noArea = list.filter((p) => !ringsById.has(p.id)).map((p) => `${p.id} ${p.name}`);
  const notListed = [...ringsById.keys()].filter((id) => !list.some((p) => p.id === id));
  if (noArea.length || notListed.length) {
    throw new Error(`목록과 영역이 맞지 않는다 — 영역 없음: ${noArea.join(', ') || '없음'} / 목록 없음: ${notListed.join(', ') || '없음'}`);
  }

  // 3) 투영 · 단순화
  const all = [...ringsById.values()].flat(2);
  const proj = makeProjection(
    Math.min(...all.map((p) => p[0])),
    Math.max(...all.map((p) => p[0])),
    Math.min(...all.map((p) => p[1])),
    Math.max(...all.map((p) => p[1])),
  );
  let rawPoints = 0;
  let outPoints = 0;
  const places = list.map((p) => {
    const raw = /** @type {Ring[]} */ (ringsById.get(p.id));
    rawPoints += raw.reduce((n, r) => n + r.length, 0);
    const rings = raw.map((r) => simplifyRing(r.map(proj.project), SIMPLIFY_TOLERANCE_M)).filter((r) => r.length >= 3);
    outPoints += rings.reduce((n, r) => n + r.length, 0);
    return { ...p, rings, area: ringsArea(rings) };
  });

  // 4) 품은 장소(꼭짓점 절반 이상이 안에 있고 더 작은 영역)
  for (const a of places) {
    a.contains = places
      .filter((b) => b !== a && b.area < a.area)
      .filter((b) => {
        const pts = b.rings.flat();
        return pts.filter(([x, y]) => pointInRings(x, y, a.rings)).length / pts.length >= CONTAIN_RATIO;
      })
      .map((b) => b.id);
  }

  // 5) 대표점
  const byId = new Map(places.map((p) => [p.id, p]));
  for (const p of places) {
    const exclude = (p.contains ?? []).map((id) => /** @type {any} */ (byId.get(id)).rings);
    let best = poleOfInaccessibility(p.rings, exclude, LABEL_PRECISION_M);
    if (best.d < 1 && exclude.length) best = poleOfInaccessibility(p.rings, [], LABEL_PRECISION_M);
    p.label = [Math.round(best.x), Math.round(best.y)];
  }

  // 6) 출력 — 장소 하나당 한 줄(커밋 diff를 읽기 쉽게)
  const head = {
    version: 1,
    attribution: ATTRIBUTION,
    projection: {
      type: 'equirectangular',
      unit: 'm',
      originLon: Number(proj.originLon.toFixed(6)),
      originLat: Number(proj.originLat.toFixed(6)),
      metersPerDegLon: Number(proj.metersPerDegLon.toFixed(2)),
      metersPerDegLat: Number(proj.metersPerDegLat.toFixed(2)),
    },
    bounds: { x: 0, y: 0, w: Math.round(proj.width), h: Math.round(proj.height) },
  };
  const lines = places.map((p) =>
    JSON.stringify({
      id: p.id,
      name: p.name,
      nameEn: p.nameEn,
      category: p.category,
      x: p.label[0],
      y: p.label[1],
      areaKm2: Number((p.area / 1e6).toFixed(3)),
      contains: p.contains,
      d: toPath(p.rings),
    }),
  );
  const text = JSON.stringify(head, null, 2).replace(/\n}$/, `,\n  "places": [\n    ${lines.join(',\n    ')}\n  ]\n}\n`);
  JSON.parse(text); // 형식 자체 점검
  mkdirSync(dirname(OUT_FILE), { recursive: true });
  writeFileSync(`${OUT_FILE}.tmp`, text);
  renameSync(`${OUT_FILE}.tmp`, OUT_FILE);

  const containPairs = places.reduce((n, p) => n + (p.contains?.length ?? 0), 0);
  console.log(`장소 ${places.length}곳 → ${OUT_FILE}`);
  console.log(`  범위 ${(head.bounds.w / 1000).toFixed(1)} × ${(head.bounds.h / 1000).toFixed(1)} km · 꼭짓점 ${rawPoints} → ${outPoints} · 품은 관계 ${containPairs}쌍 · ${(Buffer.byteLength(text) / 1024).toFixed(0)} KB`);
}

main();
