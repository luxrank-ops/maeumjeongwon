'use strict';

// 전통사찰 해설 확충 초안(docs/enrichment/temples-2026-12-26.json) 가드
//   · 2026-12-26 Arena API(gemini-3.8-flash)로 만든 AI 초안 · 감수 전 데이터
//   · 991곳 중 큐레이션 65곳과 겹치는 63곳을 뺀 나머지 928곳을 덮는다
//   · 스키마·중복·금지된 날조 패턴(전화번호·가격·시각·무료/유료·운영정보)을 막는다

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { validateEnrichment, loadAndValidate, DEFAULT_PATH, THEMES_ALLOWED } = require('../../tools/validate-temple-enrichment');
const { listTemples } = require('../content/temples');
const { loadTraditionalTemples } = require('../content/traditional');

const cache = loadAndValidate(DEFAULT_PATH);

test('확충 초안: 전통사찰 991곳 중 큐레이션과 겹치지 않는 928곳을 모두 덮는다', () => {
  const { result } = cache;
  assert.equal(result.ok, true, JSON.stringify(result.errors.slice(0, 5)));
  assert.equal(result.summary.traditionalTotal, 991);
  assert.equal(result.summary.curatedTotal, 65);
  assert.equal(result.summary.expectedTargets, 928);
  assert.equal(result.summary.items, 928);
  assert.equal(result.summary.missing, 0);
  assert.equal(result.summary.unexpected, 0);
  assert.equal(result.summary.overlapCount, 63);
});

test('확충 초안: 큐레이션 사찰과 같은 사찰을 다시 넣지 않았고 항목 번호가 유일하다', () => {
  const data = cache.data;
  const norm = s => String(s || '').replace(/\s+/g, '');
  // 같은 주소에 암자가 함께 있는 전통사찰(예: 법주사·수정암)은 이름까지 같을 때만 중복으로 본다
  const curatedKeys = new Set(listTemples().map(t => norm(t.name) + '|' + norm(t.addr)));
  const nos = new Set();
  for (const it of data.items) {
    assert.ok(!nos.has(it.no), `중복 no ${it.no}`);
    nos.add(it.no);
    assert.ok(!curatedKeys.has(norm(it.name) + '|' + norm(it.addr)), `큐레이션 사찰과 중복 no=${it.no}`);
    assert.equal(it.id, `trad-${it.no}`);
  }
  const trad = loadTraditionalTemples();
  assert.equal(nos.size, 928);
  assert.ok([...nos].every(no => no >= 1 && no <= trad.length));
});

test('확충 초안: 금지된 날조 패턴(전화번호·가격·시각·무료/유료·운영정보)이 0건이고 practical 은 모두 "방문 전 확인"', () => {
  const { result, data } = cache;
  assert.equal(result.summary.bannedHits, 0);
  for (const it of data.items) {
    for (const k of ['parking', 'fee', 'hours', 'transit', 'templestay']) {
      assert.equal(it.practical[k], '방문 전 확인', `no=${it.no} ${k}`);
    }
    assert.ok(it.verify.length > 0 && it.verify.every(v => /방문 전/.test(v)), `no=${it.no} verify`);
    assert.ok(it.themes.every(t => THEMES_ALLOWED.includes(t)), `no=${it.no} themes`);
    assert.ok(it.timeline.length > 0 && it.timeline.every(p => Array.isArray(p) && p.length === 2), `no=${it.no} timeline`);
    assert.ok(it.legend === null || (it.legend.title && it.legend.text), `no=${it.no} legend`);
    assert.ok(['high', 'medium', 'low'].includes(it.confidence), `no=${it.no} confidence`);
  }
});

test('확충 초안: 메타 카운트·비용·검증 요약이 데이터와 맞는다', () => {
  const { data, result } = cache;
  const meta = data.meta;
  assert.equal(meta.schema, 'maeumjeongwon-temple-enrichment-v1');
  assert.equal(meta.source.enrichedCount, data.items.length);
  assert.equal(meta.source.remainingCount, 0);
  assert.equal(meta.source.enrichedCount + meta.source.remainingCount, meta.source.targetCount);
  assert.equal(meta.validation.passed, true);
  assert.equal(meta.validation.issueCount, 0);
  assert.ok(meta.cost.requests > 0 && meta.cost.cost_usd > 0);
  assert.equal(Object.values(result.summary.confidence).reduce((a, b) => a + b, 0), data.items.length);
});

test('확충 초안: 잘못된 항목은 검증기가 잡아낸다(음성 테스트)', () => {
  const bad = JSON.parse(fs.readFileSync(DEFAULT_PATH, 'utf-8'));
  bad.items[0] = JSON.parse(JSON.stringify(bad.items[0]));
  bad.items[0].practical.hours = '09:00~18:00';
  bad.items[0].tip = '입장료는 무료이고 전화번호는 02-1234-5678 입니다.';
  const res = validateEnrichment(bad);
  assert.equal(res.ok, false);
  const types = new Set(res.errors.map(e => e.type));
  assert.ok(types.has('practical'));
  assert.ok(types.has('banned_pattern'));
});
