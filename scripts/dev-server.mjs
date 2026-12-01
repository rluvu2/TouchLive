// @ts-check
// Touch Live 로컬 개발 서버 — 의존성 0, 빌드 없음.
// - 저장소 루트를 GitHub Pages처럼 정적 파일 그대로 서빙한다.
// - 점(.)으로 시작하는 경로(.env, .git, .github, .claude …)와 허용 목록 밖의 확장자는 404로 막는다.
//   (http-server는 --no-dotfiles를 줘도 .env를 그대로 내보내서 쓰지 않는다)
// - 캐시를 끈다(Cache-Control: no-store).
// - 0.0.0.0에 바인딩해 같은 Wi-Fi의 폰에서 접속할 수 있다. PC에서만 쓰려면 HOST=127.0.0.1.
// 사용: node scripts/dev-server.mjs [포트=8080]
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.argv[2] ?? process.env.PORT ?? 8080);
const HOST = process.env.HOST ?? '0.0.0.0';

/** 서빙을 허용하는 확장자 → Content-Type. 목록에 없는 파일은 404. */
const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
  ['.ico', 'image/x-icon'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.txt', 'text/plain; charset=utf-8'],
]);

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 */
function fail(res, status) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(String(status));
}

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405);

  // new URL()은 '//x'·'/\x'의 x를 호스트로 해석하므로 쓰지 않고, 쿼리만 떼어 직접 디코딩한다.
  let pathname;
  try {
    pathname = decodeURIComponent((req.url ?? '/').split(/[?#]/, 1)[0]);
  } catch {
    return fail(res, 400);
  }
  if (!pathname.startsWith('/')) return fail(res, 400);

  // 점으로 시작하는 경로 조각('.env', '.git', '.', '..')은 존재 여부와 관계없이 막는다.
  // 역슬래시도 구분자로 본다(Windows). 퍼센트 인코딩은 위에서 이미 풀었다.
  if (pathname.split(/[\\/]/).some((part) => part.startsWith('.'))) return fail(res, 404);

  let file = join(ROOT, pathname);
  if (file !== ROOT && !file.startsWith(ROOT + sep)) return fail(res, 403);

  try {
    let info = await stat(file);
    if (info.isDirectory()) {
      // GitHub Pages처럼 슬래시 없는 폴더 주소는 슬래시를 붙여 보낸다(페이지 기준 상대경로가 맞게).
      // Location은 정규화한 같은 사이트 경로로만 만든다('//host' 같은 오픈 리다이렉트 방지).
      if (!pathname.endsWith('/')) {
        const raw = req.url ?? '/';
        const q = raw.indexOf('?');
        const segs = pathname.split(/[\\/]+/).filter(Boolean).map(encodeURIComponent);
        res.writeHead(301, { Location: `/${segs.join('/')}/${q < 0 ? '' : raw.slice(q)}`, 'Cache-Control': 'no-store' });
        return res.end();
      }
      file = join(file, 'index.html');
      info = await stat(file);
    }
    const type = TYPES.get(extname(file).toLowerCase());
    if (!type || !info.isFile()) return fail(res, 404);

    res.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size, 'Cache-Control': 'no-store' });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  } catch {
    fail(res, 404);
  }
});

server.on('error', (err) => {
  console.error(`서버를 시작하지 못했다: ${err.message}`);
  console.error(`포트가 사용 중이면 다른 포트로: node scripts/dev-server.mjs ${PORT + 1}`);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Touch Live 개발 서버 (${ROOT})`);
  console.log(`  이 PC      http://localhost:${PORT}/`);
  if (HOST === '0.0.0.0') {
    for (const nets of Object.values(networkInterfaces())) {
      for (const net of nets ?? []) {
        if (net.family === 'IPv4' && !net.internal) console.log(`  같은 Wi-Fi http://${net.address}:${PORT}/`);
      }
    }
  }
  console.log('  점(.)으로 시작하는 파일(.env 등)은 서빙하지 않음 · 캐시 끔 · 종료 Ctrl+C');
});
