'use strict';

/* 절로가 사찰 수 단일 출처 — 표시용 숫자를 손으로 적지 않고 실제 데이터에서 센다.
 *
 *   curated     = js/data-temples.js    (상세 정보를 정리한 '큐레이션 사찰')
 *   traditional = js/data-traditional.js (문화체육관광부 「전통사찰 현황」 '전국 전통사찰')
 *   stories     = js/data-stories.js
 *
 * 서버 응답(/api/counts) · Worker(content.json.counts) · SEO 빌드 · 클라이언트(js/site-counts.js)가
 * 모두 이 집계를 기준으로 삼는다. (js/site-counts.js 는 tools/build-counts.js 가 만든다)
 */

const { listTemples } = require('./temples');
const { loadTraditionalTemples } = require('./traditional');
const { listStories } = require('./stories');

function getSiteCounts() {
  return {
    curated: listTemples().length,
    traditional: loadTraditionalTemples().length,
    stories: listStories().length
  };
}

module.exports = { getSiteCounts };
