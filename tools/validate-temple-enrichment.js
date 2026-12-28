'use strict';

/* 절로가 — 전통사찰 해설 확충 초안(감수 전) 검증 도구
 *
 * 사용법:
 *   node tools/validate-temple-enrichment.js                       (기본 파일 검증)
 *   node tools/validate-temple-enrichment.js <path-to-json>        (임의 파일 검증)
 *
 * 검증 항목
 *   1. JSON 문법·메타 카운트 정합성
 *   2. 공식 데이터(js/data-traditional.js 991곳 / js/data-temples.js 65곳)와의 일치·중복
 *   3. 필수 필드·타입, themes·confidence·timeline·legend·practical·verify 허용값
 *   4. 금지된 날조 패턴: 전화번호·가격(원/$)·시각(00:00)·무료/유료·운영/입장/주차/예약 안내
 */

const fs = require('fs');
const path = require('path');
const { listTemples } = require('../server/content/temples');
const { loadTraditionalTemples } = require('../server/content/traditional');

const DEFAULT_PATH = path.join(__dirname, '..', 'docs', 'enrichment', 'temples-2026-12-26.json');

const THEMES_ALLOWED = ['history', 'quiet', 'photo', 'legend', 'family', 'autumn', 'hike', 'sea', 'city'];
const CONFIDENCE_ALLOWED = ['high', 'medium', 'low'];
const REQUIRED_KEYS = ['no', 'id', 'name', 'hanja', 'sido', 'sgg', 'addr', 'order', 'mountain', 'founded',
  'treasures', 'themes', 'timeline', 'legend', 'tip', 'viewpoints', 'meditation', 'duration',
  'practical', 'verify', 'confidence'];
const PRACTICAL_KEYS = ['parking', 'fee', 'hours', 'transit', 'templestay'];
const PRACTICAL_FIXED = '방문 전 확인';

const BANNED = [
  [/(?:^|[^\d])0\d{1,2}[\s\-.)]*\d{3,4}[\s\-.]*\d{4}/, 'phone'],
  [/\d[\d,]*\s*원/, 'price_krw'],
  [/\$\s*\d/, 'price_usd'],
  [/\d{1,2}\s*:\s*\d{2}/, 'clock'],
  [/무료/, 'free'],
  [/유료/, 'paid'],
  [/입장료|주차료|주차요금|운영\s?시간|개방\s?시간|영업\s?시간|매표|요금|전화\s?번호|예약/, 'ops_info']
];

function normalizeAddr(s) {
  return String(s || '').replace(/\s+/g, '');
}

function generatedTexts(item) {
  const out = [];
  for (const k of ['founded', 'tip', 'meditation', 'duration', 'mountain', 'hanja']) out.push([k, item[k]]);
  for (const s of Array.isArray(item.treasures) ? item.treasures : []) out.push(['treasures', s]);
  for (const pair of Array.isArray(item.timeline) ? item.timeline : []) {
    if (Array.isArray(pair)) for (const s of pair) out.push(['timeline', s]);
  }
  if (item.legend && typeof item.legend === 'object') {
    out.push(['legend', item.legend.title]);
    out.push(['legend', item.legend.text]);
  }
  for (const s of Array.isArray(item.viewpoints) ? item.viewpoints : []) out.push(['viewpoints', s]);
  return out;
}

function validateEnrichment(data, opts = {}) {
  const errors = [];
  const fail = (type, no, message) => errors.push({ type, no, message });
  const traditional = loadTraditionalTemples();
  const curated = listTemples();
  const tradByNo = new Map(traditional.map(t => [t.no, t]));

  if (!data || typeof data !== 'object') return { ok: false, errors: [{ type: 'root', message: 'not an object' }], summary: {} };
  const meta = data.meta || {};
  const source = meta.source || {};
  const items = Array.isArray(data.items) ? data.items : [];
  if (!Array.isArray(data.items)) fail('schema', null, 'items is not an array');

  // 1) 메타 카운트
  if (source.traditionalTotal !== traditional.length) fail('meta', null, `traditionalTotal ${source.traditionalTotal} != ${traditional.length}`);
  if (source.curatedTotal !== curated.length) fail('meta', null, `curatedTotal ${source.curatedTotal} != ${curated.length}`);
  if (!Array.isArray(source.curatedOverlapTraditionalNos)) fail('meta', null, 'curatedOverlapTraditionalNos missing');

  const overlap = new Set(source.curatedOverlapTraditionalNos || []);
  if (overlap.size !== (source.curatedOverlapTraditionalNos || []).length) fail('meta', null, 'overlap list has duplicates');
  if (overlap.size !== source.alreadyCoveredCount) fail('meta', null, `alreadyCoveredCount ${source.alreadyCoveredCount} != overlap ${overlap.size}`);
  for (const no of overlap) if (!tradByNo.has(no)) fail('meta', no, 'overlap no not in traditional list');
  // 주소가 같은 큐레이션 사찰은 반드시 overlap 에 있어야 한다 (같은 주소에 암자가 함께 있는 경우가 있어 커버리지 기준으로 본다)
  for (const c of curated) {
    const sameAddr = traditional.filter(t => normalizeAddr(t.addr) === normalizeAddr(c.addr));
    if (sameAddr.length && !sameAddr.some(t => overlap.has(t.no))) {
      fail('meta', sameAddr[0].no, `curated address match missing from overlap list (${c.name})`);
    }
  }
  if (source.targetCount !== traditional.length - overlap.size) fail('meta', null, `targetCount ${source.targetCount} != ${traditional.length - overlap.size}`);
  if (source.enrichedCount !== items.length) fail('meta', null, `enrichedCount ${source.enrichedCount} != items ${items.length}`);
  if (source.enrichedCount + (source.remainingCount || 0) !== source.targetCount) fail('meta', null, 'enriched + remaining != target');

  // 2) 항목별
  const seen = new Set();
  const seenOfficial = new Set();
  let bannedHits = 0;
  const confCount = {};
  const themeCount = {};
  let legendNull = 0;

  for (const it of items) {
    const no = it && Number.isFinite(it.no) ? it.no : null;
    if (no === null) { fail('no', null, 'item without numeric no'); continue; }
    if (seen.has(no)) fail('duplicate_no', no, 'duplicate no');
    seen.add(no);
    const off = tradByNo.get(no);
    if (!off) { fail('not_in_traditional', no, 'no not in 991 list'); continue; }
    if (overlap.has(no)) fail('curated_overlap', no, 'already a curated temple');
    if (seenOfficial.has(no)) fail('duplicate_official', no, 'duplicate');
    seenOfficial.add(no);

    for (const k of ['name', 'sido', 'sgg', 'addr', 'order']) {
      if (it[k] !== off[k]) fail('official_mismatch', no, `${k}: ${JSON.stringify(it[k])} != ${JSON.stringify(off[k])}`);
    }
    if (it.id !== `trad-${no}`) fail('id', no, `id ${it.id} != trad-${no}`);

    for (const k of REQUIRED_KEYS) if (!(k in it)) fail('missing_field', no, k);
    for (const k of ['hanja', 'mountain', 'founded', 'tip', 'meditation', 'duration']) {
      if (typeof it[k] !== 'string') fail('type', no, `${k} must be string`);
    }
    if (!Array.isArray(it.treasures) || it.treasures.length === 0 || !it.treasures.every(s => typeof s === 'string' && s.trim())) {
      fail('type', no, 'treasures must be non-empty string[]');
    }
    if (!Array.isArray(it.themes) || it.themes.length < 1 || it.themes.length > 5 || !it.themes.every(t => THEMES_ALLOWED.includes(t))) {
      fail('theme', no, `invalid themes ${JSON.stringify(it.themes)}`);
    } else {
      for (const t of it.themes) themeCount[t] = (themeCount[t] || 0) + 1;
    }
    if (!Array.isArray(it.timeline) || it.timeline.length === 0 ||
      !it.timeline.every(p => Array.isArray(p) && p.length === 2 && p.every(s => typeof s === 'string' && s.trim()))) {
      fail('timeline', no, 'timeline must be [string,string][]');
    }
    if (it.legend === null) legendNull++;
    else if (!it.legend || typeof it.legend !== 'object' ||
      typeof it.legend.title !== 'string' || !it.legend.title.trim() ||
      typeof it.legend.text !== 'string' || !it.legend.text.trim()) {
      fail('legend', no, 'legend must be null or {title,text}');
    }
    if (!Array.isArray(it.viewpoints) || !it.viewpoints.every(s => typeof s === 'string' && s.trim())) fail('viewpoints', no, 'viewpoints must be string[]');
    const pr = it.practical;
    if (!pr || typeof pr !== 'object' || PRACTICAL_KEYS.some(k => pr[k] !== PRACTICAL_FIXED)) {
      fail('practical', no, 'practical values must all be "방문 전 확인"');
    }
    if (!Array.isArray(it.verify) || it.verify.length === 0 || !it.verify.every(s => typeof s === 'string' && s.trim())) {
      fail('verify', no, 'verify must be non-empty string[]');
    }
    if (!CONFIDENCE_ALLOWED.includes(it.confidence)) fail('confidence', no, `invalid confidence ${it.confidence}`);
    else confCount[it.confidence] = (confCount[it.confidence] || 0) + 1;

    for (const [field, txt] of generatedTexts(it)) {
      if (typeof txt !== 'string') continue;
      for (const [re, tag] of BANNED) {
        if (re.test(txt)) { bannedHits++; fail('banned_pattern', no, `${field}:${tag}`); }
      }
    }
  }

  // 3) 커버리지: 대상(991 - overlap) 전체가 items 에 있는지
  const expected = traditional.filter(t => !overlap.has(t.no)).map(t => t.no);
  const missing = expected.filter(no => !seen.has(no));
  for (const no of missing.slice(0, 50)) fail('missing_target', no, 'target temple not enriched');
  const unexpected = [...seen].filter(no => !expected.includes(no));
  for (const no of unexpected.slice(0, 50)) fail('unexpected_no', no, 'enriched but not in target');

  return {
    ok: errors.length === 0,
    errors,
    summary: {
      items: items.length,
      expectedTargets: expected.length,
      missing: missing.length,
      unexpected: unexpected.length,
      bannedHits,
      confidence: confCount,
      themes: themeCount,
      legendNull,
      withLegend: items.length - legendNull,
      overlapCount: overlap.size,
      traditionalTotal: traditional.length,
      curatedTotal: curated.length
    }
  };
}

function loadAndValidate(filePath) {
  const raw = fs.readFileSync(filePath, 'utf-8');
  const data = JSON.parse(raw);
  return { data, result: validateEnrichment(data) };
}

if (require.main === module) {
  const target = process.argv[2] ? path.resolve(process.cwd(), process.argv[2]) : DEFAULT_PATH;
  const { result } = loadAndValidate(target);
  console.log(`검증 파일: ${target}`);
  console.log(`항목 ${result.summary.items}곳 / 대상 ${result.summary.expectedTargets}곳 (누락 ${result.summary.missing}) / 큐레이션 중복제외 ${result.summary.overlapCount}곳`);
  console.log(`confidence: ${JSON.stringify(result.summary.confidence)} · 설화(legend) ${result.summary.withLegend}편 / null ${result.summary.legendNull}`);
  console.log(`금지 패턴 적중: ${result.summary.bannedHits}`);
  if (result.ok) {
    console.log('PASS — 모든 검증을 통과했습니다.');
  } else {
    console.error(`FAIL — 오류 ${result.errors.length}건`);
    for (const e of result.errors.slice(0, 40)) console.error(` - [${e.type}] no=${e.no} ${e.message}`);
    process.exitCode = 1;
  }
}

module.exports = { validateEnrichment, loadAndValidate, DEFAULT_PATH, THEMES_ALLOWED, CONFIDENCE_ALLOWED, BANNED };
