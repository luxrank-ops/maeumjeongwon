'use strict';

// PR-A /api/ai/* 인증·일일 한도 가드 (시나리오 A, 2026-12-20 대표 승인)
//   · 토큰 없는 POST /api/ai/* → 401 auth_required
//   · 무료 하루 3회 · 플러스 하루 30회 → 초과 시 429 ai_daily_limit (+ 한국어 안내)
//   · GET /api/ai/config 는 공개 유지, keyEnv·paidKeyActive·lastCall·thinkingLevel 등 내부값 숨김

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { createApp } = require('../app');

const ROOT = path.join(__dirname, '..', '..');

function startServer(opts = {}) {
  let currentNow = opts.initialNow || Date.UTC(2026, 11, 19, 15, 0, 0); // 2026-12-20 00:00 KST
  const app = createApp(Object.assign({
    now: () => currentNow,
    devAdReward: true,
    devEntitlement: true
  }, opts));

  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', async () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      async function request(method, url, { token, uid, body, headers = {} } = {}) {
        const h = Object.assign({}, headers);
        if (token) h.Authorization = 'Bearer ' + token;
        if (uid) h['X-MJ-UID'] = uid;
        if (body !== undefined) h['Content-Type'] = 'application/json';
        const r = await fetch(base + url, {
          method,
          headers: h,
          body: body !== undefined ? JSON.stringify(body) : undefined
        });
        const json = await r.json().catch(() => null);
        return { status: r.status, body: json };
      }
      const session = await request('POST', '/api/session');
      resolve({
        request,
        get: (url, o) => request('GET', url, o),
        post: (url, body, o = {}) => request('POST', url, Object.assign({ body }, o)),
        token: session.body.token,
        uid: session.body.uid,
        advanceMs: (ms) => { currentNow += ms; },
        close: () => new Promise(r => server.close(r))
      });
    });
  });
}

test('1. 토큰 없는 POST /api/ai/* 는 모두 401 auth_required 로 막힌다', async () => {
  const srv = await startServer();
  try {
    const endpoints = [
      ['/api/ai/counsel', { prompt: '마음이 복잡해요', mood: '지쳤어요' }],
      ['/api/ai/docent', { templeId: 'haeinsa' }],
      ['/api/ai/notebook-report', { consent: true, counsel: [], journal: [], visits: [] }],
      ['/api/ai/plan-intent', { text: '부산 바다 사찰' }]
    ];
    for (const [url, body] of endpoints) {
      const res = await srv.post(url, body);
      assert.equal(res.status, 401, `${url} 무인증은 401`);
      assert.equal(res.body.error, 'auth_required', `${url} 오류 코드`);
      assert.match(res.body.message, /로그인/, `${url} 한국어 안내`);
    }

    // 레거시 X-MJ-UID 헤더만으로는 열리지 않는다
    const legacy = await srv.post('/api/ai/plan-intent', { text: '부산 바다 사찰' }, { uid: srv.uid });
    assert.equal(legacy.status, 401);
    assert.equal(legacy.body.error, 'auth_required');

    // 잘못된 토큰도 401
    const bad = await srv.post('/api/ai/plan-intent', { text: '부산 바다 사찰' }, { token: 'mj1.mj_00000000000000000000000000000000.bad' });
    assert.equal(bad.status, 401);
  } finally {
    await srv.close();
  }
});

test('2. GET /api/ai/config 는 공개 유지하되 내부 설정값(keyEnv·paidKeyActive·lastCall·thinkingLevel)을 숨긴다', async () => {
  const srv = await startServer();
  try {
    const cfg = await srv.get('/api/ai/config');
    assert.equal(cfg.status, 200);
    assert.equal(cfg.body.ok, true);
    assert.equal(cfg.body.tier, 'Google AI Pro');
    assert.equal(cfg.body.model, 'gemini-4-argon');
    assert.equal(cfg.body.status, 'active');
    assert.ok(Array.isArray(cfg.body.capabilities) && cfg.body.capabilities.includes('notebook_rag_citations'));
    for (const hidden of ['keyEnv', 'paidKeyActive', 'lastCall', 'thinkingLevel', 'keyConfigured', 'mode']) {
      assert.equal(Object.prototype.hasOwnProperty.call(cfg.body, hidden), false, `내부 필드 ${hidden} 는 노출하지 않는다`);
    }
    assert.ok(!JSON.stringify(cfg.body).includes('GEMINI_API_KEY'), '키 환경변수 이름이 드러나지 않는다');

    // /api/me 의 ai 설정도 같은 공개값만 내려온다
    const me = await srv.get('/api/me', { token: srv.token });
    assert.equal(me.status, 200);
    assert.equal(me.body.ai.keyEnv, undefined);
    assert.equal(me.body.ai.lastCall, undefined);
  } finally {
    await srv.close();
  }
});

test('3. 무료(Free)는 하루 3회까지 — 4번째는 429 ai_daily_limit + 한국어 안내, 다음 날 초기화', async () => {
  const srv = await startServer();
  try {
    for (let i = 1; i <= 3; i++) {
      const ok = await srv.post('/api/ai/plan-intent', { text: '부모님과 당일치기 조용한 사찰' }, { token: srv.token });
      assert.equal(ok.status, 200, `${i}번째 호출은 200`);
    }
    const over = await srv.post('/api/ai/plan-intent', { text: '부모님과 당일치기 조용한 사찰' }, { token: srv.token });
    assert.equal(over.status, 429);
    assert.equal(over.body.ok, false);
    assert.equal(over.body.error, 'ai_daily_limit');
    assert.equal(over.body.tier, 'free');
    assert.equal(over.body.limit, 3);
    assert.equal(over.body.used, 3);
    assert.equal(over.body.remaining, 0);
    assert.match(over.body.message, /무료 하루 3회/);
    assert.match(over.body.message, /내일/);

    // 다른 사용자(새 세션)는 영향 없다
    const other = await srv.request('POST', '/api/session');
    const otherOk = await srv.post('/api/ai/plan-intent', { text: '부산 바다 사찰' }, { token: other.body.token });
    assert.equal(otherOk.status, 200);

    // KST 자정이 지나면 새 날짜로 초기화
    srv.advanceMs(24 * 3600 * 1000);
    const nextDay = await srv.post('/api/ai/plan-intent', { text: '부산 바다 사찰' }, { token: srv.token });
    assert.equal(nextDay.status, 200);
  } finally {
    await srv.close();
  }
});

test('4. 플러스(Plus)는 하루 30회 — 31번째 429, 플러스 만료 후에는 무료 3회로 돌아간다', async () => {
  const srv = await startServer();
  try {
    const plus = await srv.post('/api/dev/entitlement', { action: 'plus', plan: 'yearly' }, { token: srv.token });
    assert.equal(plus.status, 200);
    assert.equal(plus.body.ok, true);

    for (let i = 1; i <= 30; i++) {
      const ok = await srv.post('/api/ai/plan-intent', { text: '부산 바다 사찰' }, { token: srv.token });
      assert.equal(ok.status, 200, `플러스 ${i}번째 호출은 200`);
    }
    const over = await srv.post('/api/ai/plan-intent', { text: '부산 바다 사찰' }, { token: srv.token });
    assert.equal(over.status, 429);
    assert.equal(over.body.error, 'ai_daily_limit');
    assert.equal(over.body.tier, 'plus');
    assert.equal(over.body.limit, 30);
    assert.match(over.body.message, /플러스 하루 30회/);

    // 플러스 만료 → 다음 날 무료 한도(3회)로 적용
    const expired = await srv.post('/api/dev/entitlement', { action: 'expire' }, { token: srv.token });
    assert.equal(expired.status, 200);
    srv.advanceMs(24 * 3600 * 1000);
    for (let i = 1; i <= 3; i++) {
      const ok = await srv.post('/api/ai/plan-intent', { text: '부산 바다 사찰' }, { token: srv.token });
      assert.equal(ok.status, 200, `만료 후 무료 ${i}번째는 200`);
    }
    const freeOver = await srv.post('/api/ai/plan-intent', { text: '부산 바다 사찰' }, { token: srv.token });
    assert.equal(freeOver.status, 429);
    assert.equal(freeOver.body.tier, 'free');
    assert.equal(freeOver.body.limit, 3);
  } finally {
    await srv.close();
  }
});

test('5. Worker·Express·클라이언트 정합: 가드 코드와 클라이언트 401/429 처리', () => {
  const workerApi = fs.readFileSync(path.join(ROOT, 'worker', 'api.js'), 'utf-8');
  const serverApp = fs.readFileSync(path.join(ROOT, 'server', 'app.js'), 'utf-8');
  for (const [name, src] of [['worker/api.js', workerApi], ['server/app.js', serverApp]]) {
    assert.ok(src.includes('AI_AUTH_REQUIRED'), `${name}: 401 auth_required 가드`);
    assert.ok(src.includes('aiGate'), `${name}: 일일 한도 게이트`);
    assert.ok(src.includes('consumeAiQuota'), `${name}: 한도 소비 헬퍼`);
    assert.ok(!/!path\.startsWith\('\/api\/ai\/'\)\s*\)\s*\{?\s*return json/.test(src), `${name}: /api/ai/ 인증 예외 제거`);
  }

  const workerAi = fs.readFileSync(path.join(ROOT, 'worker', 'ai.js'), 'utf-8');
  const serverAi = fs.readFileSync(path.join(ROOT, 'server', 'ai.js'), 'utf-8');
  const workerCfg = workerAi.slice(workerAi.indexOf('export function getAiConfig'), workerAi.indexOf('async function callGemini'));
  const serverCfg = serverAi.slice(serverAi.indexOf('function getAiConfig'), serverAi.indexOf('module.exports'));
  for (const [name, cfgSrc] of [['worker/ai.js', workerCfg], ['server/ai.js', serverCfg]]) {
    for (const hidden of ['keyEnv', 'paidKeyActive', 'lastCall', 'thinkingLevel', 'keyConfigured']) {
      assert.ok(!cfgSrc.includes(hidden), `${name} getAiConfig 에 ${hidden} 노출 없음`);
    }
  }

  const appJs = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf-8');
  const featuresJs = fs.readFileSync(path.join(ROOT, 'js', 'features.js'), 'utf-8');
  const plannerJs = fs.readFileSync(path.join(ROOT, 'js', 'app', 'planner.js'), 'utf-8');
  const reportJs = fs.readFileSync(path.join(ROOT, 'js', 'app', 'report.js'), 'utf-8');
  assert.ok(appJs.includes('window.MJ_AI_HEADERS'), '세션 토큰 인증 헤더 헬퍼 노출');
  for (const [name, src] of [['features.js', featuresJs], ['planner.js', plannerJs], ['report.js', reportJs]]) {
    assert.ok(src.includes('MJ_AI_HEADERS'), `${name}: AI 호출에 인증 헤더 첨부`);
    assert.ok(src.includes('401') && src.includes('429'), `${name}: 401·429 안내 처리`);
  }
  assert.ok(featuresJs.includes('err.status === 401 || err.status === 429)) break'), '사경 상담: 401·429 는 재시도하지 않음');
});
