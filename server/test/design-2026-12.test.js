'use strict';

/* 2026-12 고요한 리프레시 가드 — 분위기 토큰 · 유리 폴백 · 저조도 · 움직임 축소 · 첫 화면 예산
 *
 * 가드 원칙: '멋'은 재지 않는다. (a) 새 토큰이 두 테마 모두에 있는지, (b) 흐림을 못 쓰거나
 * 투명도를 줄이라는 설정에서 불투명 면으로 돌아가는지, (c) 움직임은 허용한 기기에서만 켜지는지,
 * (d) 첫 화면에서 뺀 부가 자산이 다시 index.html 로 돌아오지 않는지를 본다. 근거: docs/design-2026-12.md
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf-8');
const css = read('css/style.css');
const layer = css.slice(css.indexOf('⑳ 2026-12'));

test('① 분위기 토큰은 낮·저조도 모두에 있고, 홈 히어로 제목은 큰 한글 제목 토큰을 쓴다', () => {
  assert.ok(layer.length > 500, '⑳ 레이어가 style.css 끝에 있어야 한다');
  for (const tok of ['--aura-1', '--aura-2', '--aura-3', '--glass-bg', '--glass-line']) {
    assert.match(layer, new RegExp(`:root\\{[^}]*${tok}:`), `낮 ${tok}`);
    assert.match(layer, new RegExp(`:root\\[data-theme=dark\\]\\{[^}]*${tok}:`), `저조도 ${tok}`);
  }
  assert.match(layer, /--fs-display:clamp\(/);
  assert.match(layer, /\.main-title\{font-size:var\(--fs-display\)/);
  assert.match(layer, /word-break:keep-all/, '한글은 낱말 단위로 줄바꿈');
});

test('② 유리는 폴백이 먼저 — 흐림을 못 쓰거나 투명도를 줄이면 불투명 면', () => {
  assert.match(layer, /\.tabbar\{background:var\(--surface-2\)\}\s*@supports \(\(-webkit-backdrop-filter:blur\(1px\)\) or \(backdrop-filter:blur\(1px\)\)\)/);
  assert.match(layer, /@media \(prefers-reduced-transparency:reduce\)\{[^}]*backdrop-filter:none/);
  // 유리 면은 90% 이상 불투명 — 뒤에 무엇이 지나가도 탭 글자 대비(4.5:1)를 지킨다
  for (const m of layer.matchAll(/--glass-bg:rgba\(var\(--card-rgb\),([\d.]+)\)/g)) {
    assert.ok(Number(m[1]) >= 0.9, `유리 불투명도 ${m[1]}`);
  }
});

test('③ 움직임은 허용한 기기에서만 — 손맛 규칙은 전부 no-preference 안에 있다', () => {
  const noMotion = layer.slice(layer.indexOf('/* 손맛'));
  for (const m of noMotion.matchAll(/(transform:(?:scale|translateY)\([^)]*\)|animation:tab-pop)/g)) {
    const before = noMotion.slice(0, m.index);
    const open = before.lastIndexOf('@media (prefers-reduced-motion:no-preference)');
    assert.ok(open > -1, `${m[1]} 은 prefers-reduced-motion:no-preference 안에서만`);
  }
  // 기존 전역 축소 규칙도 그대로 남아 있다
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{\s*\*\{animation-duration:\.001ms!important;transition-duration:\.001ms!important\}/);
});

test('④ 저조도 — 첫 페인트 전에 테마를 정하고, 토글은 상태와 상태바 색을 함께 바꾼다', () => {
  const html = read('index.html');
  const app = read('js/app.js');
  assert.match(html, /document\.documentElement\.setAttribute\('data-theme'/);
  assert.match(html, /<meta name="color-scheme" content="light dark"/);
  assert.match(css, /:root\[data-theme=dark\]\{[^}]*color-scheme:dark/);
  assert.match(app, /btn\.setAttribute\('aria-pressed'/);
  assert.match(app, /meta\[name="theme-color"\]/);
});

test('⑤ 홈 벤토는 넓은 화면에서만 격자 — 모바일은 한 줄 흐름 그대로', () => {
  assert.match(layer, /@media \(min-width:760px\)\{\s*#view\[data-route=home\]\{display:grid;grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
  assert.match(layer, /#view\[data-route=home\]>\*\{grid-column:1\/-1/, '기본은 가로 전체');
});

test('⑥ 첫 화면 예산 — 쿠팡 블록은 지연 자산, CSS 는 배포본 기준으로 잰다', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /<script src="js\/coupang-partners\.js/, '쿠팡 스크립트는 첫 화면에서 받지 않는다');
  const sandbox = { console };
  sandbox.window = sandbox;
  sandbox.document = { createElement: () => ({}), head: { appendChild() {} } };
  vm.runInNewContext(read('js/lib/loader.js'), sandbox);
  assert.ok(sandbox.MJ_LOADER.ASSETS.features.js.includes('js/coupang-partners.js'), '기능 묶음과 함께 받는다');
  assert.match(read('sw.js'), /LAZY_URLS = \[[\s\S]*coupang-partners\.js/);

  const { minifyCss } = require('../../tools/css-min');
  const min = minifyCss(css);
  assert.doesNotMatch(min, /\/\*/, '배포본에 주석이 남지 않는다');
  assert.equal(min.replace(/\s+/g, ''), css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ''), '주석 말고는 한 글자도 바뀌지 않는다');
  assert.equal(minifyCss('a{content:"/* x */"}'), 'a{content:"/* x */"}\n', '문자열 안의 /* 는 그대로');
  assert.match(read('tools/build-worker.js'), /minifyCss/, '배포 묶음도 같은 함수를 거친다');
  assert.match(read('.github/workflows/ci.yml'), /npm run budget -- --check/, 'CI 가 예산을 지킨다');
});

test('⑦ AI 연결 전(준비된 안내) 답은 화면에 그 사실을 밝힌다', () => {
  assert.match(read('js/features.js'), /data\.mode === 'curated'[\s\S]{0,200}ai-fallback-note/);
  assert.match(read('js/features.js'), /fallbackNote/);
  assert.match(read('js/app/report.js'), /data\.mode === 'curated' \? '<p class="sub ai-fallback-note"/);
  assert.match(read('js/app/planner.js'), /data\.mode === 'curated' \? ' \(AI 연결 전/);
});

test('⑧ PWA — 매니페스트 언어·바로가기', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.lang, 'ko-KR');
  assert.ok(Array.isArray(m.shortcuts) && m.shortcuts.length >= 3 && m.shortcuts.length <= 4);
  for (const s of m.shortcuts) assert.match(s.url, /^\/#\//, `바로가기는 앱 범위 안: ${s.url}`);
  // 설치 화면 스크린샷 — 파일이 실제로 있고, 배포 묶음이 복사한다
  for (const sc of m.screenshots || []) {
    assert.ok(fs.existsSync(path.join(ROOT, sc.src.replace(/^\//, ''))), `스크린샷 파일: ${sc.src}`);
    assert.match(sc.src, /^\/screenshots\/pwa-[a-z0-9-]+\.png$/);
  }
  assert.match(read('tools/build-worker.js'), /pwa-\[a-z0-9-\]\+/);
});
