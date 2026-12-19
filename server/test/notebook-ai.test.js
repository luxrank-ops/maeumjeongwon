'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { createApp } = require('../app');
const { sanitizePII, retrieveSources } = require('../ai-notebook');
const { listTemples } = require('../content/temples');
const { listStories } = require('../content/stories');
const { loadTraditionalTemples } = require('../content/traditional');
const { getFengshuiData, getPrayerData } = require('../content/corpus');
const { buildAudit } = require('../../tools/notebook-export');

const ROOT = path.join(__dirname, '..', '..');

function startTestServer() {
  const app = createApp({
    devAdReward: true,
    devEntitlement: true
  });
  return new Promise(resolve => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      // /api/ai/* 는 세션 토큰이 필수(시나리오 A) — 테스트 서버도 첫 요청 전에 토큰을 받아 둔다
      let sessionToken = '';
      async function authHeaders() {
        if (!sessionToken) {
          const r = await fetch(base + '/api/session', { method: 'POST' });
          const d = await r.json();
          sessionToken = d.token || '';
        }
        return sessionToken ? { Authorization: 'Bearer ' + sessionToken } : {};
      }
      async function post(url, body) {
        const headers = Object.assign({ 'Content-Type': 'application/json' }, await authHeaders());
        const res = await fetch(base + url, {
          method: 'POST',
          headers,
          body: JSON.stringify(body || {})
        });
        return { status: res.status, body: await res.json() };
      }
      async function get(url) {
        const res = await fetch(base + url);
        return { status: res.status, body: await res.json() };
      }
      resolve({ get, post, close: () => new Promise(r => server.close(r)) });
    });
  });
}

test('1단계: 개인정보 마스킹 및 다중 소스 RAG 검색(스토리·풍수·전통사찰·수첩)', () => {
  const masked = sanitizePII('홍길동 010-1234-5678 test@example.com 900101-1234567');
  assert.doesNotMatch(masked, /010-1234-5678/);
  assert.doesNotMatch(masked, /test@example\.com/);
  assert.doesNotMatch(masked, /900101-1234567/);

  const temples = listTemples();
  const stories = listStories();
  const traditional = loadTraditionalTemples();
  const fengshui = getFengshuiData();
  const prayer = getPrayerData();

  const ragHaeinsa = retrieveSources({
    prompt: '해인사 대장경과 풍수, 참배 예절을 알려주세요',
    templeId: 'haeinsa',
    temples, stories, fengshui, prayer, traditional,
    includeNotes: true,
    notes: [{ tid: 'haeinsa', date: '2026-11-01', note: '조용해서 좋았어요 010-9999-8888' }]
  });
  assert.ok(ragHaeinsa.sources.some(s => s.id === 'temple:haeinsa'));
  assert.ok(ragHaeinsa.sources.some(s => s.id.startsWith('story:haeinsa')));
  assert.ok(ragHaeinsa.sources.some(s => s.id === 'prayer:etiquette'));
  const userSrc = ragHaeinsa.sources.find(s => s.id === 'user:journal');
  assert.ok(userSrc);
  assert.doesNotMatch(userSrc.snippet, /010-9999-8888/);

  // 큐레이션에 없는 전통사찰 질문 시 확인 필요 플래그 활성화
  const uncurated = traditional.find(tr => !temples.some(t => t.name === tr.name));
  assert.ok(uncurated);
  const ragTrad = retrieveSources({
    prompt: `${uncurated.name} 주차와 입장료를 알려주세요`,
    temples, stories, fengshui, prayer, traditional
  });
  assert.equal(ragTrad.hasUnverifiedTraditional, true);
  assert.ok(ragTrad.sources.some(s => s.type === 'traditional'));
});

test('1단계 API: /api/ai/counsel 멀티턴 · 인용 · 후속 질문 및 /api/ai/config 기능 목록', async () => {
  const srv = await startTestServer();
  try {
    const cfg = await srv.get('/api/ai/config');
    assert.equal(cfg.status, 200);
    assert.ok(cfg.body.capabilities.includes('notebook_rag_citations'));
    assert.ok(cfg.body.capabilities.includes('audio_overview_docent'));

    const res = await srv.post('/api/ai/counsel', {
      prompt: '해인사 참배 예절과 역사를 이어서 알려주세요',
      templeId: 'haeinsa',
      history: [
        { role: 'user', text: '마음이 지쳤어요' },
        { role: 'assistant', text: '산사 숲길을 걸어보세요.' }
      ]
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.ok(Array.isArray(res.body.citations) && res.body.citations.length >= 1);
    assert.ok(Array.isArray(res.body.followUps) && res.body.followUps.length >= 2);
    assert.equal(res.body.historyCount, 2);
  } finally {
    await srv.close();
  }
});

test('2단계 API: 2인 대화형 오디오 브리핑(/api/ai/docent) 및 옵트인 개인 노트북 리포트(/api/ai/notebook-report)', async () => {
  const srv = await startTestServer();
  try {
    const docent = await srv.post('/api/ai/docent', { templeId: 'haeinsa' });
    assert.equal(docent.status, 200);
    assert.equal(docent.body.ok, true);
    assert.ok(Array.isArray(docent.body.turns) && docent.body.turns.length >= 4);
    assert.ok(docent.body.turns.some(t => t.role === 'host'));
    assert.ok(docent.body.turns.some(t => t.role === 'guest'));

    // 동의 없는 요청은 400으로 거부
    const denied = await srv.post('/api/ai/notebook-report', { counsel: [{ prompt: '불안해요' }] });
    assert.equal(denied.status, 400);
    assert.equal(denied.body.error, 'consent_required');

    // 동의한 요청은 요약·성찰 질문·다음 추천 사찰 반환
    const report = await srv.post('/api/ai/notebook-report', {
      consent: true,
      counsel: [{ at: '2026-11-01T10:00:00Z', mood: '지쳤어요', kw: ['쉼'], prompt: '조용히 쉬고 싶어요' }],
      journal: [{ tid: 'haeinsa', date: '2026-11-02', note: '소나무 숲이 좋았다' }],
      visits: [{ tid: 'haeinsa', date: '2026-11-02' }]
    });
    assert.equal(report.status, 200);
    assert.equal(report.body.ok, true);
    assert.ok(report.body.headline);
    assert.ok(Array.isArray(report.body.reflectionQuestions) && report.body.reflectionQuestions.length >= 1);
    assert.ok(Array.isArray(report.body.suggestedNextTemples) && report.body.suggestedNextTemples.length >= 1);
  } finally {
    await srv.close();
  }
});

test('3단계 API: 자연어 순례 플래너 코디네이터(/api/ai/plan-intent)', async () => {
  const srv = await startTestServer();
  try {
    const res = await srv.post('/api/ai/plan-intent', {
      text: '부모님과 1박 2일 강원도 조용한 숲길 사찰로 대중교통 여행 가고 싶어요'
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.intent.region, '강원');
    assert.equal(res.body.intent.days, '1박 2일');
    assert.equal(res.body.intent.transport, '대중교통');
    assert.equal(res.body.intent.companion, '가족·부모님과');
  } finally {
    await srv.close();
  }
});

test('프런트 모듈: report.js 옵트인 기본 비동의 & features.js NotebookStudio 마인드맵/FAQ 생성', () => {
  const reportSrc = fs.readFileSync(path.join(ROOT, 'js', 'app', 'report.js'), 'utf-8');
  const featuresSrc = fs.readFileSync(path.join(ROOT, 'js', 'features.js'), 'utf-8');

  const sandboxR = {
    console,
    location: { search: '', hash: '' },
    URLSearchParams,
    document: { documentElement: {}, querySelector: () => null },
    MJ_STORE: {
      counsel: () => [],
      setCounsel: () => {},
      journal: () => [],
      visits: () => [],
      save: () => {},
      broken: () => false,
      heal: () => {}
    }
  };
  sandboxR.window = sandboxR;
  sandboxR.getComputedStyle = () => ({ getPropertyValue: () => '' });
  vm.createContext(sandboxR);
  vm.runInContext(reportSrc, sandboxR);

  const nbHtml = sandboxR.MJ_REPORT.notebookCard();
  assert.match(nbHtml, /id="nbConsentCheck"/);
  assert.doesNotMatch(nbHtml, /id="nbConsentCheck"[^>]*checked/, '동의 체크박스는 기본 미체크');

  const sandboxF = {
    console,
    navigator: { userAgent: 'Mozilla/5.0' },
    location: { hash: '#/home' },
    document: {
      readyState: 'complete',
      documentElement: {},
      body: { classList: { add() {}, remove() {}, toggle() {} } },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {}
    },
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    localStorage: { getItem: () => null, setItem() {} }
  };
  sandboxF.window = sandboxF;
  vm.createContext(sandboxF);
  vm.runInContext(featuresSrc, sandboxF);

  const study = sandboxF.MJ_FEATURES.NotebookStudio.buildStudyData({
    id: 'test-temple',
    name: '시험사',
    founded: '신라 시대 창건으로 전해짐',
    treasures: ['삼층석탑'],
    legend: { title: '맑은 샘', text: '전해지는 이야기입니다.' },
    practical: {}
  });
  assert.equal(study.branches.length, 4);
  assert.equal(study.faqs.length, 4);
  assert.match(study.faqs[0].a, /확인 필요/);
});

test('운영 도구: tools/notebook-export.js 가 991 전통사찰 미확충 현황을 산출한다', () => {
  const audit = buildAudit();
  assert.ok(audit.curatedCount >= 65);
  assert.equal(audit.traditionalCount, 991);
  assert.ok(audit.uncuratedCount > 850);
});
