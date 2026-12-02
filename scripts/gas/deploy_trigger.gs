/**
 * TouchLive — 실시간 인구 데이터 자동 갱신 트리거 (Google Apps Script)
 *
 * 5분 구간마다 한 번 GitHub의 deploy 워크플로를 실행한다. mode가 new-slot이라 서울시에 새 5분 구간 데이터가
 * 올라왔을 때만 배포된다. GitHub 예약 실행(schedule)이 이 저장소에서 거의 돌지 않아서 대신 쓴다(CLAUDE.md 9장 · 해석 결정 #20 · #21).
 *
 * 설치 (script.google.com)
 *  1. 새 프로젝트 → 이 파일 내용을 Code.gs에 통째로 붙여 넣고 저장
 *  2. 프로젝트 설정(⚙) → 스크립트 속성 → 속성 GITHUB_TOKEN, 값은 GitHub fine-grained 토큰
 *     (저장소: rluvu2/TouchLive만 · 권한: Actions 읽기·쓰기만). 토큰은 이 코드에 쓰지 않는다.
 *  3. 편집기에서 dispatchDeploy를 한 번 실행 — 권한을 승인하고, 실행 로그와 GitHub Actions에서 deploy 실행을 확인
 *  4. installTrigger를 한 번 실행 — 이후 5분마다 dispatchDeploy가 돈다(멈추려면 removeTrigger)
 */

const REPO = 'rluvu2/TouchLive';
const WORKFLOW = 'deploy.yml';
const BRANCH = 'main';
// 구간마다 한 번만 요청한다. 서울시 실시간 인구는 5분마다 갱신되고 트리거도 5분마다라, 5면 트리거가 돌 때마다 요청한다
// (트리거가 한 구간에 두 번 돌면 두 번째는 건너뛴다). 15로 바꾸면 15분마다(:06 · :21 · :36 · :51 직후)만 요청한다.
const SLOT_MIN = 5;
// 구간이 시작하는 분(SLOT_MIN으로 나눈 나머지만 뜻이 있다). 서울시 데이터는 기준 시각보다 30~35분 늦게 올라온다.
const OFFSET_MIN = 6;

/** 트리거가 5분마다 부른다. 이번 구간에 아직 요청하지 않았으면 deploy 워크플로를 실행한다. */
function dispatchDeploy() {
  const props = PropertiesService.getScriptProperties();
  const token = (props.getProperty('GITHUB_TOKEN') || '').trim();
  if (!token) throw new Error('스크립트 속성 GITHUB_TOKEN이 비어 있다 — 프로젝트 설정(⚙) → 스크립트 속성에서 추가한다.');

  const slot = String(Math.floor((Date.now() - OFFSET_MIN * 60 * 1000) / (SLOT_MIN * 60 * 1000)));
  if (props.getProperty('LAST_SLOT') === slot) return; // 이번 구간은 이미 요청했다

  const res = UrlFetchApp.fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    payload: JSON.stringify({ ref: BRANCH, inputs: { mode: 'new-slot' } }),
    muteHttpExceptions: true,
  });
  const code = res.getResponseCode();
  if (code < 200 || code >= 300) {
    // 구간을 기록하지 않으니 5분 뒤에 다시 시도한다. 실패는 Google이 메일로 알린다.
    throw new Error(`GitHub 요청 실패(HTTP ${code}): ${res.getContentText().slice(0, 300)}`);
  }
  props.setProperty('LAST_SLOT', slot);
  console.log(`deploy 워크플로 실행을 요청했다(HTTP ${code}) — GitHub Actions에서 확인한다.`);
}

/** 한 번만 실행한다: 5분마다 dispatchDeploy를 부르는 트리거를 설치한다(있던 것은 지우고 새로). */
function installTrigger() {
  removeTrigger();
  ScriptApp.newTrigger('dispatchDeploy').timeBased().everyMinutes(5).create();
  console.log('5분마다 dispatchDeploy를 부르는 트리거를 설치했다.');
}

/** 트리거를 지운다 — 자동 갱신을 멈출 때. */
function removeTrigger() {
  let removed = 0;
  for (const t of ScriptApp.getProjectTriggers()) {
    if (t.getHandlerFunction() === 'dispatchDeploy') {
      ScriptApp.deleteTrigger(t);
      removed++;
    }
  }
  console.log(`dispatchDeploy 트리거 ${removed}개를 지웠다.`);
}
