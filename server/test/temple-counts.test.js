'use strict';

// PR-B 사찰 수 일원화 (시나리오 A, 2026-12-20 대표 승인)
//   · 단일 출처: js/data-temples.js(큐레이션) · js/data-traditional.js(전국 전통사찰) 에서 센다
//   · 생성 산출물(js/site-counts.js · index.html 바닥글 · worker/generated/content.json counts)이 같은 값인지
//   · Express / Worker / SEO 빌드가 하드코딩 없이 같은 집계를 내려주는지

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { createApp } = require('../app');
const { getSiteCounts } = require('../content/counts');
const { listTemples } = require('../content/temples');
const { loadTraditionalTemples } = require('../content/traditional');
const { listStories } = require('../content/stories');
const { buildCounts, stampIndexHtml, countsScript } = require('../../tools/build-counts');
const { buildSeo } = require('../../tools/build-seo');

const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf-8');
}

function startServer() {
  const app = createApp({ now: () => Date.UTC(2026, 11, 19, 15, 0, 0), devAdReward: true, devEntitlement: true });
  return new Promise(resolve => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      resolve({
        get: async (url) => {
          const r = await fetch(base + url);
          const body = await r.json().catch(() => null);
          return { status: r.status, body };
        },
        close: () => new Promise(r => server.close(r))
      });
    });
  });
}

test('1. 단일 출처 집계 — 큐레이션 65곳 · 전국 전통사찰 991곳 · 이야기 9편', () => {
  const counts = getSiteCounts();
  assert.equal(counts.curated, listTemples().length, '큐레이션 사찰 수는 js/data-temples.js 배열 길이');
  assert.equal(counts.traditional, loadTraditionalTemples().length, '전국 전통사찰 수는 js/data-traditional.js 배열 길이');
  assert.equal(counts.stories, listStories().length, '이야기 수는 js/data-stories.js 배열 길이');
  assert.equal(counts.curated, 65);
  assert.equal(counts.traditional, 991);
  assert.equal(counts.stories, 9);
});

test('2. 생성 산출물(js/site-counts.js · index.html 바닥글 · worker content.json counts)이 단일 출처와 일치한다', () => {
  const counts = getSiteCounts();

  // ① 클라이언트 집계 파일 — build-counts.js 출력과 바이트까지 같은지(드리프트 가드)
  const siteCounts = read('js/site-counts.js');
  assert.equal(siteCounts, countsScript(counts), 'js/site-counts.js 는 tools/build-counts.js 로 다시 만든 값과 같아야 함');
  const sandbox = { window: {} };
  vm.runInNewContext(siteCounts, sandbox);
  assert.deepEqual(Object.assign({}, sandbox.window.MJ_SITE_COUNTS), counts, 'window.MJ_SITE_COUNTS 값');

  // ② 정적 바닥글 — JS 없이 보이는 숫자도 같은 집계에서 온다
  const html = read('index.html');
  assert.equal(stampIndexHtml(html, counts), html, 'index.html 바닥글이 단일 출처와 어긋남 — node tools/build-counts.js 실행 필요');
  assert.ok(html.includes('큐레이션 사찰 <!--mj:curated-->65<!--/mj:curated-->곳'), '바닥글 큐레이션 65곳');
  assert.ok(html.includes('전국 전통사찰 <!--mj:traditional-->991<!--/mj:traditional-->곳'), '바닥글 전국 전통사찰 991곳');
  assert.equal(html.includes('전국 사찰 65곳'), false, '옛 혼재 표기(전국 사찰 65곳) 제거');
  assert.ok(html.includes('js/site-counts.js?v='), 'index.html 이 site-counts.js 를 버전 태그와 함께 부른다');

  // ③ Worker 빌드 파이프라인 — content.json 에 counts 를 함께 뽑는다
  const builder = read('tools/build-worker.js');
  assert.ok(builder.includes('counts: getSiteCounts()'), 'build-worker 가 content.json.counts 를 단일 출처에서 넣는다');
});

test('3. 서버 /api/counts 는 인증 없이 단일 출처 집계를 내려준다 (Express)', async () => {
  const srv = await startServer();
  try {
    const res = await srv.get('/api/counts');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, Object.assign({ ok: true }, getSiteCounts()));
    assert.equal(res.body.curated, 65);
    assert.equal(res.body.traditional, 991);
  } finally {
    await srv.close();
  }
});

test('4. Worker 도 같은 /api/counts 를 제공하고 content.json 배열에서 집계한다', () => {
  const workerContent = read('worker/content.js');
  const workerApi = read('worker/api.js');
  assert.match(workerContent, /export function getSiteCounts\(\)/, 'worker/content.js: getSiteCounts');
  assert.match(workerContent, /curated:\s*temples\.length/, 'curated 는 content.json temples 배열 길이');
  assert.match(workerContent, /traditional:\s*traditional\.length/, 'traditional 은 content.json traditional 배열 길이');
  assert.ok(workerApi.includes("path === '/api/counts'") && workerApi.includes('getSiteCounts()'), 'worker/api.js: /api/counts 라우트');
});

test('5. 화면 코드에는 65·991 하드코딩이 남지 않는다 — 단일 출처 헬퍼만 쓴다', () => {
  const files = [
    'js/app.js',
    'js/app/planner.js',
    'js/planner-reco.js',
    'js/features.js',
    'js/app/map.js'
  ];
  const hardcoded = /(?:전통사찰|전국)\s*991\s*(?:곳|개)?|991\s*(?:곳|개)|전국\s*사찰\s*65\s*곳|<small>65곳|<b>65곳/;
  for (const rel of files) {
    const src = read(rel);
    assert.equal(hardcoded.test(src), false, `${rel}: 사찰 수를 하드코딩하지 않고 단일 출처 집계를 써야 함`);
  }
  const app = read('js/app.js');
  assert.ok(app.includes('window.MJ_SITE_COUNTS'), 'js/app.js 가 생성 집계를 읽는다');
  assert.ok(app.includes('traditionalCount()'), 'js/app.js 전통사찰 수는 traditionalCount()');
  assert.ok(app.includes('curatedLabel()') && app.includes('traditionalLabel()'), 'js/app.js 라벨 분리 헬퍼');
});

test('6. SEO 빌드가 큐레이션 65곳과 전국 전통사찰 991곳을 의미 분리해 표기한다', () => {
  const os = require('node:os');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'mj-counts-seo-'));
  try {
    buildSeo(out, { siteUrl: 'https://example.test', env: {} });
    const hub = fs.readFileSync(path.join(out, 'temples', 'index.html'), 'utf-8');
    assert.ok(hub.includes('큐레이션 사찰 65곳'), '허브 본문: 큐레이션 사찰 65곳');
    assert.ok(hub.includes('전국 전통사찰 991곳'), '허브 본문: 전국 전통사찰 991곳');
    assert.ok(hub.includes('href="/#/explore/all"'), '전국 전통사찰 전체 목록으로 가는 앱 링크');
    assert.ok(hub.includes('큐레이션 사찰 65곳'), '허브 메타·본문에 큐레이션 표기');
    assert.ok(hub.includes('전국 전통사찰 991곳 안내'), '허브 meta description 에 의미 분리');
    const temple = fs.readFileSync(path.join(out, 'temple', 'haeinsa', 'index.html'), 'utf-8');
    assert.ok(temple.includes('큐레이션 사찰 65곳') && temple.includes('전국 전통사찰 991곳'), '사찰 페이지 바닥글도 분리 표기');
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('7. buildCounts() 를 실데이터 소스에 다시 돌려도 커밋된 산출물과 같다 (멱등)', () => {
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mj-counts-'));
  try {
    const outFile = path.join(tmp, 'site-counts.js');
    const indexFile = path.join(tmp, 'index.html');
    fs.copyFileSync(path.join(ROOT, 'index.html'), indexFile);
    const counts = buildCounts({ outFile, indexFile });
    assert.deepEqual(counts, getSiteCounts());
    assert.equal(fs.readFileSync(outFile, 'utf-8'), read('js/site-counts.js'));
    assert.equal(fs.readFileSync(indexFile, 'utf-8'), read('index.html'), 'buildCounts 가 index.html 을 바꾸지 않아야 함');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
