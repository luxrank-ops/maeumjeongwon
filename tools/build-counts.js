'use strict';

/* 절로가 사찰 수 생성기 — 데이터에서 세어 화면·정적 HTML 이 쓰는 값을 만든다.
 *
 * 1) js/site-counts.js                      — 클라이언트·Worker 가 읽는 사이트 집계 (window.MJ_SITE_COUNTS)
 * 2) index.html 의 <!--mj:curated-->65<!--/mj:curated--> 같은 표식 — JS 없이도 읽히는 정적 바닥글
 *
 * 둘 다 js/data-temples.js · js/data-traditional.js · js/data-stories.js 에서 나온다.
 * 숫자를 손으로 고치지 말고 이 스크립트(npm run build 에 포함)를 돌린다.
 */

const fs = require('fs');
const path = require('path');
const { getSiteCounts } = require('../server/content/counts');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'js', 'site-counts.js');
const INDEX = path.join(ROOT, 'index.html');

function countsScript(counts) {
  return `/* 절로가 사이트 집계 — 생성 파일(직접 고치지 마세요).
 * 출처: js/data-temples.js (큐레이션 사찰) · js/data-traditional.js (전국 전통사찰) · js/data-stories.js
 * 생성: node tools/build-counts.js (npm run build 에 포함)
 */
window.MJ_SITE_COUNTS = Object.freeze(${JSON.stringify(counts)});
`;
}

function stampIndexHtml(html, counts) {
  let out = html;
  for (const key of Object.keys(counts)) {
    const re = new RegExp(`(<!--mj:${key}-->)[\\s\\S]*?(<!--/mj:${key}-->)`, 'g');
    if (!re.test(out)) continue;
    out = out.replace(re, `$1${counts[key]}$2`);
  }
  return out;
}

function buildCounts(opts = {}) {
  const counts = getSiteCounts();
  const outFile = opts.outFile || OUT;
  const indexFile = opts.indexFile || INDEX;
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, countsScript(counts), 'utf-8');
  if (indexFile && fs.existsSync(indexFile)) {
    const before = fs.readFileSync(indexFile, 'utf-8');
    const after = stampIndexHtml(before, counts);
    if (after !== before) fs.writeFileSync(indexFile, after, 'utf-8');
  }
  return counts;
}

if (require.main === module) {
  const c = buildCounts();
  console.log(`site-counts: 큐레이션 ${c.curated}곳 · 전국 전통사찰 ${c.traditional}곳 · 이야기 ${c.stories}편`);
}

module.exports = { buildCounts, stampIndexHtml, countsScript, OUT, INDEX };
