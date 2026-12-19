'use strict';

require('./env');
const express = require('express');
const compression = require('compression');
const path = require('path');
const crypto = require('crypto');
const identity = require('./identity');
const ssv = require('./ssv');
const { listStories, findStory, listSoon } = require('./content/stories');
const { findTemple } = require('./content/temples');
const { listTraditional, findTraditionalByNo } = require('./content/traditional');
const { getSiteCounts } = require('./content/counts');
const { publicStory, fullStory, templeExtras } = require('./content/project');
const { createStore } = require('./store');
const { generateCounsel, generateDocentDialogue, generateNotebookReport, parsePlanIntent, getAiConfig } = require('./ai');
const { lazyDatabase } = require('./db');
const { createAccounts } = require('./auth');
const { createBoard, CATEGORIES } = require('./board');
const { consumeAiQuota, AI_AUTH_REQUIRED } = require('./ai-guard');

const AD_DAILY_LIMIT = 2;
const AD_UNLOCK_HOURS = 24;

// 캐시 정책: 파일 확장자마다 "언제 다시 받아야 하는지"를 서버가 정해 준다.
// - ?v= 가 붙은 자산은 내용이 바뀌면 URL도 바뀌므로 1년 immutable
// - 그 밖의 정적 자산은 7일(개발 중 갱신이 늦지 않게), HTML·SW는 매번 재검증
const IMMUTABLE_MAX_AGE = 31536000;
const ASSET_MAX_AGE = 604800;
const IMMUTABLE_RE = /[?&]v=/;
const ASSET_EXT_RE = /\.(?:js|mjs|css|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|txt|xml|webmanifest)$/i;

function cachePolicy() {
  return function cachePolicyMiddleware(req, res, next) {
    if (req.path.startsWith('/api/')) return next();
    const versioned = IMMUTABLE_RE.test(req.originalUrl || req.url || '');
    // 서비스워커와 매니페스트는 '오래 캐시하면 안 되는 .js/.webmanifest' — 배포 즉시 반영돼야 한다
    const alwaysRevalidate = req.path === '/sw.js' || req.path.endsWith('.webmanifest');
    if (alwaysRevalidate || !ASSET_EXT_RE.test(req.path)) {
      // index.html·sw.js·매니페스트·SEO 페이지: 배포하면 바로 반영되도록 항상 재검증
      res.setHeader('Cache-Control', 'no-cache');
    } else {
      res.setHeader('Cache-Control', versioned
        ? `public, max-age=${IMMUTABLE_MAX_AGE}, immutable`
        : `public, max-age=${ASSET_MAX_AGE}`);
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  };
}

const STORE_PACK_IDS = new Set([
  'pack-south-coast',
  'pack-gangwon-jeokmyeol',
  'guide-prayer',
  'report-autumn2026',
  'pack-autumn2026',
  'reading-mind',
  'skin-maple'
]);

const PLUS_PRODUCTS = {
  plus_monthly: 'monthly',
  plus_yearly: 'yearly',
  mj_plus_monthly: 'monthly',
  mj_plus_yearly: 'yearly'
};

function kstDay(ms) {
  const d = new Date(ms + 9 * 3600000);
  return d.toISOString().slice(0, 10);
}

// 토큰 없이도 열려 있어야 하는 경로 (잘못된 옛 토큰이 있어도 로그인·가입은 되어야 한다)
const TOKEN_OPEN_PATHS = new Set(['/api/session', '/api/webhooks/revenuecat', '/api/ads/ssv', '/api/auth/login', '/api/auth/signup']);

function str(v) {
  return typeof v === 'string' ? v : '';
}

// 게시글·댓글 id 는 양의 정수만 받는다 (그 밖은 존재하지 않는 글로 취급)
function parseId(v) {
  return /^\d{1,12}$/.test(String(v)) ? Number(v) : 0;
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function createApp(opts = {}) {
  const production = opts.production !== undefined ? !!opts.production : process.env.NODE_ENV === 'production';
  const devAdReward = opts.devAdReward !== undefined ? !!opts.devAdReward : (process.env.ALLOW_DEV_AD_REWARD === '1' || process.env.MJ_DEV_AD_REWARD === '1' || !production);
  const devEntitlement = opts.devEntitlement !== undefined ? !!opts.devEntitlement : (process.env.ALLOW_DEV_ENTITLEMENT === '1' || process.env.MJ_DEV_ENTITLEMENT === '1' || !production);

  if (production && (devEntitlement || devAdReward)) {
    throw new Error('운영(NODE_ENV=production)에서는 ALLOW_DEV_ENTITLEMENT / ALLOW_DEV_AD_REWARD를 켤 수 없어요');
  }

  const secret = opts.secret || process.env.SESSION_SECRET || 'dev-session-secret-32-chars-minimum-0000';
  const store = opts.store || createStore();
  const now = opts.now || (() => Date.now());
  const webhookAuth = opts.webhookAuth !== undefined ? opts.webhookAuth : (process.env.REVENUECAT_WEBHOOK_AUTH || '');
  const adUnitIds = opts.adUnitIds || (process.env.ADMOB_AD_UNIT_IDS ? process.env.ADMOB_AD_UNIT_IDS.split(',').map(s => s.trim()).filter(Boolean) : []);
  const adKeys = opts.adKeys || (async () => null);
  // 회원·게시판 DB는 처음 쓸 때 연다 (opts.dbPath 로 테스트에서 ':memory:' 지정)
  const getDb = opts.getDb || lazyDatabase(opts.dbPath);
  // 관리자 모드: ADMIN_EMAILS/ADMIN_PASSWORD (또는 opts 주입)로 관리자 계정을 맞춰 두고,
  // 관리자에게는 게시판의 모든 글·댓글 삭제 권한을 준다.
  const accounts = createAccounts({ getDb, now, adminEmails: opts.adminEmails, adminPassword: opts.adminPassword });
  const board = createBoard({ getDb, now, isAdmin: uid => accounts.isAdmin(uid) });

  const app = express();
  app.disable('x-powered-by');
  // 텍스트 자산은 전부 압축해 보낸다 (js 715KB → 약 1/4). 이미지·폰트는 compression 기본 필터가 걸러 준다.
  app.use(compression({ threshold: 1400 }));
  app.use(express.json());

  // 세션 토큰 추출 미들웨어 (Bearer 토큰 검증 또는 테스트/하위호환 X-MJ-UID)
  app.use(async (req, res, next) => {
    const auth = req.get('Authorization') || '';
    req.memberUid = '';
    req.tokenUid = '';
    const publicAiConfig = req.method === 'GET' && req.path === '/api/ai/config';
    if (auth.startsWith('Bearer ')) {
      const tok = auth.slice(7).trim();
      let uid = identity.verify(secret, tok);
      // 회원 세션(mm1.…): 가입·로그인 후 받은 토큰. 회원 uid 는 계정의 uid 를 그대로 쓴다.
      if (!uid && tok.startsWith('mm1.')) {
        req.memberUid = await accounts.uidForToken(tok);
        uid = req.memberUid;
      }
      if (!uid && req.path.startsWith('/api/') && !TOKEN_OPEN_PATHS.has(req.path) && !publicAiConfig) {
        // /api/ai/* 는 예외 없이 토큰이 있어야 한다 (시나리오 A — 무인증 401)
        if (req.path.startsWith('/api/ai/')) return res.status(401).json(AI_AUTH_REQUIRED);
        return res.status(401).json({ error: 'invalid_token' });
      }
      req.uid = uid || '';
      req.tokenUid = uid || '';
    } else {
      const legacy = (req.get('X-MJ-UID') || '').trim();
      req.uid = legacy.length >= 3 && legacy.length <= 128 ? legacy : '';
    }
    next();
  });

  // /api/ai/* (설정 조회 제외)는 세션 토큰 필수 — X-MJ-UID 같은 레거시 헤더만으로는 열리지 않는다
  app.use((req, res, next) => {
    const publicAiConfig = req.method === 'GET' && req.path === '/api/ai/config';
    if (!req.path.startsWith('/api/ai/') || publicAiConfig) return next();
    if (!req.tokenUid) return res.status(401).json(AI_AUTH_REQUIRED);
    next();
  });

  function entitled(uid) {
    if (!uid) return false;
    const p = store.getPlus(uid);
    if (!p || !p.expiresAt) return false;
    return p.expiresAt > now();
  }

  function storyAccess(uid, storyId) {
    if (!uid) return { unlocked: false, reason: 'none' };
    if (entitled(uid)) return { unlocked: true, reason: 'plus' };
    const u = store.user(uid);
    const until = u.adUnlocks[storyId];
    if (until && until > now()) return { unlocked: true, reason: 'ad', unlockedUntil: until };
    return { unlocked: false, reason: 'none' };
  }

  function applyRevenueCatEvent(ev, uid, t) {
    const prod = String(ev.product_id || '').trim();
    const prev = store.getPlus(uid);

    // 단품(콘텐츠 상점) 구매인 경우
    if (ev.type === 'NON_RENEWING_PURCHASE' && STORE_PACK_IDS.has(prod)) {
      store.addPack(uid, prod);
      return 'pack';
    }

    // 플러스 구독 카탈로그 확인 (해지/만료는 기존 구독이 있으면 허용)
    const plan = PLUS_PRODUCTS[prod] || (/month/i.test(prod) ? 'monthly' : (/year/i.test(prod) ? 'yearly' : null));
    if (!plan && !['CANCELLATION', 'EXPIRATION', 'BILLING_ISSUE'].includes(ev.type)) {
      return 'ignored_product';
    }

    const exp = Number(ev.expiration_at_ms) || (t + 30 * 86400000);
    const isTrial = ev.period_type === 'TRIAL';

    switch (ev.type) {
      case 'INITIAL_PURCHASE':
      case 'RENEWAL':
      case 'UNCANCELLATION':
      case 'PRODUCT_CHANGE':
        store.setPlus(uid, {
          plan: plan || prev.plan || 'yearly',
          expiresAt: exp,
          willRenew: true,
          trial: isTrial,
          updatedAt: t
        }, t);
        return 'plus';
      case 'CANCELLATION':   // 해지는 기간 끝까지 이용 가능. 즉시 끊지 않는다.
        store.setPlus(uid, Object.assign({}, prev, { willRenew: false, updatedAt: t }), t);
        return 'plus';
      case 'EXPIRATION':
      case 'BILLING_ISSUE':
        store.setPlus(uid, Object.assign({}, prev, { expiresAt: t, willRenew: false, trial: false, updatedAt: t }), t);
        return 'plus';
      default:
        return 'ignored_type';
    }
  }

  // 세션 발급
  app.post('/api/session', (req, res) => {
    const { uid, token } = identity.issue(secret);
    store.createUser(uid, now());
    res.json({ uid, token });
  });

  // 회원 가입 · 로그인 · 로그아웃
  // 가입하면 바로 로그인 상태(토큰)를 돌려준다. 토큰은 Authorization: Bearer 로 보낸다.
  app.post('/api/auth/signup', async (req, res) => {
    const r = await accounts.signup(req.body);
    res.status(r.status).json(r.body);
  });

  app.post('/api/auth/login', async (req, res) => {
    const r = await accounts.login(req.body);
    if (r.retryAfter) res.set('Retry-After', String(r.retryAfter));
    res.status(r.status).json(r.body);
  });

  app.post('/api/auth/logout', async (req, res) => {
    await accounts.logout(req.memberUid ? (req.get('Authorization') || '').slice(7).trim() : '');
    res.json({ ok: true });
  });

  // 현재 사용자 상태 조회
  app.get('/api/me', async (req, res) => {
    const uid = req.uid;
    const t = now(), day = kstDay(t);
    const u = uid ? store.user(uid) : null;
    const active = uid ? entitled(uid) : false;
    const adUnlocks = {};
    if (u) {
      for (const [sid, until] of Object.entries(u.adUnlocks)) {
        if (until > t) adUnlocks[sid] = until;
      }
    }
    const p = u ? u.plus : null;
    const profile = req.memberUid ? await accounts.profile(req.memberUid) : null;
    res.json({
      uid: uid || null,
      member: profile ? Object.assign(profile, await board.counts(profile.uid)) : null,
      mode: { devAdReward, devEntitlement },
      plus: {
        active,
        status: active ? (p.trial ? 'trial' : (p.willRenew === false ? 'cancelled' : 'active')) : (p && p.expiresAt && p.expiresAt <= t ? 'expired' : 'none'),
        plan: p ? p.plan : null,
        expiresAt: p ? p.expiresAt : 0,
        willRenew: p ? !!p.willRenew : false,
        trial: p ? !!p.trial : false
      },
      packs: u ? store.getPacks(uid) : [],
      adToday: {
        used: u ? store.getAdLog(uid, day) : 0,
        limit: AD_DAILY_LIMIT
      },
      adUnlocks,
      ai: getAiConfig()
    });
  });

  // 회원 게시판 — 읽기는 누구나, 쓰기·수정·삭제는 회원(작성자)만
  const send = (res, r) => res.status(r.status).json(r.body);
  const needMember = (req, res) => {
    if (req.memberUid) return true;
    res.status(401).json({ error: 'login_required', message: '로그인하면 글을 쓸 수 있어요.' });
    return false;
  };

  app.get('/api/board/posts', async (req, res) => {
    const q = req.query || {};
    const r = await board.list({
      category: str(q.category),
      q: str(q.q),
      page: str(q.page),
      mine: str(q.mine) === '1',
      viewer: req.memberUid
    });
    if (r.status === 200) r.body.categories = CATEGORIES;
    send(res, r);
  });

  app.post('/api/board/posts', async (req, res) => {
    if (!needMember(req, res)) return;
    send(res, await board.create(req.memberUid, req.body));
  });

  app.get('/api/board/posts/:id', async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(404).json({ error: 'not_found' });
    send(res, await board.get(id, req.memberUid));
  });

  app.patch('/api/board/posts/:id', async (req, res) => {
    if (!needMember(req, res)) return;
    const id = parseId(req.params.id);
    if (!id) return res.status(404).json({ error: 'not_found' });
    send(res, await board.update(id, req.memberUid, req.body));
  });

  app.delete('/api/board/posts/:id', async (req, res) => {
    if (!needMember(req, res)) return;
    const id = parseId(req.params.id);
    if (!id) return res.status(404).json({ error: 'not_found' });
    send(res, await board.remove(id, req.memberUid));
  });

  app.get('/api/board/posts/:id/comments', async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(404).json({ error: 'not_found' });
    send(res, await board.listComments(id, req.memberUid));
  });

  app.post('/api/board/posts/:id/comments', async (req, res) => {
    if (!needMember(req, res)) return;
    const id = parseId(req.params.id);
    if (!id) return res.status(404).json({ error: 'not_found' });
    send(res, await board.addComment(id, req.memberUid, req.body));
  });

  app.delete('/api/board/comments/:id', async (req, res) => {
    if (!needMember(req, res)) return;
    const id = parseId(req.params.id);
    if (!id) return res.status(404).json({ error: 'not_found' });
    send(res, await board.removeComment(id, req.memberUid));
  });

  // /api/ai/* 일일 한도 게이트 — 무료 3회 · 플러스 30회 (초과 시 429 ai_daily_limit)
  const aiGate = (req, res) => {
    const t = now();
    const q = consumeAiQuota(store, req.tokenUid, kstDay(t), t);
    if (!q.allowed) { res.status(429).json(q.body); return false; }
    return true;
  };

  // Google AI Pro 설정 및 상태 조회 (공개 · 내부 설정 필드는 내려보내지 않는다)
  app.get('/api/ai/config', (req, res) => {
    res.json(getAiConfig());
  });

  // Google AI Pro 사찰·마음 상담 및 노트북 도슨트 (멀티턴 · RAG 인용 지원)
  app.post('/api/ai/counsel', async (req, res) => {
    if (!aiGate(req, res)) return;
    try {
      const { prompt, mood, templeId, history, includeNotes, notes } = req.body || {};
      const result = await generateCounsel({ prompt, mood, templeId, history, includeNotes, notes });
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, error: 'ai_error', message: err.message || 'AI 응답 생성 중 오류가 발생했습니다.' });
    }
  });

  // 2인 대화형 오디오 브리핑 대본 생성 (Audio Overview 스타일)
  app.post('/api/ai/docent', async (req, res) => {
    if (!aiGate(req, res)) return;
    try {
      const { templeId, storyId } = req.body || {};
      const result = await generateDocentDialogue({ templeId, storyId });
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, error: 'ai_error', message: err.message || '오디오 브리핑 생성 중 오류가 발생했습니다.' });
    }
  });

  // 옵트인 개인 순례 노트북 종합 브리핑
  app.post('/api/ai/notebook-report', async (req, res) => {
    const { counsel, journal, visits, consent } = req.body || {};
    if (!consent) return res.status(400).json({ ok: false, error: 'consent_required', message: '분석 동의가 필요합니다.' });
    if (!aiGate(req, res)) return;
    try {
      const result = await generateNotebookReport({ counsel, journal, visits });
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, error: 'ai_error', message: err.message || '노트북 리포트 생성 중 오류가 발생했습니다.' });
    }
  });

  // 자연어 순례 플래너 코디네이터
  app.post('/api/ai/plan-intent', async (req, res) => {
    if (!aiGate(req, res)) return;
    try {
      const { text } = req.body || {};
      const result = await parsePlanIntent({ text });
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, error: 'ai_error', message: err.message || '여행 조건 해석 중 오류가 발생했습니다.' });
    }
  });

  // 사찰 추가 본문 (무료는 제목만, 플러스만 전문)
  app.get('/api/temples/:id/extras', (req, res) => {
    const t = findTemple(req.params.id);
    if (!t) return res.status(404).json({ error: 'not_found' });
    const unlocked = entitled(req.uid);
    res.json(Object.assign({ unlocked }, templeExtras(t, unlocked)));
  });

  // 사이트 집계 — 화면·SEO·클라이언트가 쓰는 사찰 수 단일 출처(큐레이션 / 전국 전통사찰)
  app.get('/api/counts', (req, res) => {
    res.json(Object.assign({ ok: true }, getSiteCounts()));
  });

  // 전통사찰 현황 (2026.6.1. 현재) 전체 조회 API
  app.get('/api/traditional-temples', (req, res) => {
    const { sido, sgg, order, q } = req.query || {};
    const items = listTraditional({ sido, sgg, order, q });
    res.json({ total: items.length, items });
  });

  app.get('/api/traditional-temples/:no', (req, res) => {
    const item = findTraditionalByNo(req.params.no);
    if (!item) return res.status(404).json({ error: 'not_found' });
    res.json(item);
  });

  // 공개 스토리 목록
  app.get('/api/stories', (req, res) => {
    const uid = req.uid;
    const items = listStories().map(st => {
      const access = storyAccess(uid, st.id);
      return Object.assign(publicStory(st), { unlocked: access.unlocked, unlockReason: access.reason });
    });
    res.json({ stories: items, soon: listSoon() });
  });

  // 개별 스토리 조회: 서버가 잠금을 판정
  app.get('/api/stories/:id', (req, res) => {
    const st = findStory(req.params.id);
    if (!st) return res.status(404).json({ error: 'not_found' });
    const access = storyAccess(req.uid, st.id);
    const body = access.unlocked ? fullStory(st) : publicStory(st);
    res.json(Object.assign(body, { unlocked: access.unlocked, unlockReason: access.reason, unlockedUntil: access.unlockedUntil || null }));
  });

  // AdMob 보상 콜백 (SSV) — 서명 검증 후에만 지급
  app.get('/api/ads/ssv', async (req, res) => {
    if (!adUnitIds.length) return res.status(503).end();
    const parsed = ssv.parseCallback((req.originalUrl.split('?')[1]) || '');
    if (!parsed) return res.status(400).end();
    let pem = null;
    try { pem = await adKeys(parsed.keyId); } catch (e) { return res.status(503).end(); }
    if (!pem || !ssv.verifySignature(parsed.content, parsed.signature, pem)) return res.status(403).end();
    if (!adUnitIds.includes(parsed.params.get('ad_unit') || '')) return res.status(403).end();

    const txId = parsed.params.get('transaction_id') || '';
    const [uid, storyId] = (parsed.params.get('custom_data') || '').split('|');
    if (!txId || !identity.UID_RE.test(uid || '') || !findStory(storyId || '')) return res.status(400).end();

    const t = now(), day = kstDay(t);
    const result = store.tx(() => {
      if (!store.recordSsvTransaction(txId, uid, storyId, t)) return 'duplicate';
      if (entitled(uid)) return 'plus';
      if (store.getAdLog(uid, day) >= AD_DAILY_LIMIT) return 'limit';
      store.incAdLog(uid, day);
      store.setAdUnlock(uid, storyId, t + AD_UNLOCK_HOURS * 3600000);
      return 'granted';
    });
    res.json({ ok: true, result });
  });

  // 개발용 직접 광고 보상 엔드포인트
  app.post('/api/ads/:id/reward', (req, res) => {
    const uid = req.uid;
    if (!uid) return res.status(400).json({ error: 'uid_required' });
    const st = findStory(req.params.id);
    if (!st) return res.status(404).json({ error: 'not_found' });
    if (!devAdReward) return res.status(403).json({ error: 'ssv_required', message: '광고 보상은 광고 네트워크 검증 후에만 지급돼요.' });
    if (entitled(uid)) return res.json({ unlockedUntil: null, reason: 'plus' });
    const t = now(), day = kstDay(t);
    if (store.getAdLog(uid, day) >= AD_DAILY_LIMIT) return res.status(429).json({ error: 'daily_limit', limit: AD_DAILY_LIMIT });
    const until = t + AD_UNLOCK_HOURS * 3600000;
    store.incAdLog(uid, day);
    store.setAdUnlock(uid, st.id, until);
    res.json({ unlockedUntil: until, reason: 'ad' });
  });

  // 개발·데모 전용 권한 변경 (플러스 및 단품)
  app.post('/api/dev/entitlement', (req, res) => {
    if (!devEntitlement) return res.status(403).json({ error: 'dev_only' });
    const uid = req.uid;
    if (!uid) return res.status(400).json({ error: 'uid_required' });
    const action = req.body && req.body.action;
    const plan = (req.body && req.body.plan) || 'yearly';
    const t = now();
    if (action === 'trial') {
      store.setPlus(uid, { plan, expiresAt: t + 7 * 86400000, willRenew: false, trial: true }, t);
    } else if (action === 'plus' || action === 'on') {
      store.setPlus(uid, { plan, expiresAt: t + 365 * 86400000, willRenew: true, trial: false }, t);
    } else if (action === 'off' || action === 'expire') {
      store.setPlus(uid, { plan: null, expiresAt: 0, willRenew: false, trial: false }, t);
    } else if (action === 'pack' && req.body.packId && STORE_PACK_IDS.has(req.body.packId)) {
      store.addPack(uid, req.body.packId);
    } else {
      return res.status(400).json({ error: 'invalid_action' });
    }
    res.json({ ok: true, plus: store.getPlus(uid), packs: store.getPacks(uid) });
  });

  // RevenueCat 웹훅 — 권한의 유일한 출처 (카탈로그에 없는 상품은 무시)
  app.post('/api/webhooks/revenuecat', (req, res) => {
    if (!webhookAuth) return res.status(503).json({ error: 'webhook_not_configured' });
    if (!safeEqual(req.get('Authorization') || '', webhookAuth)) return res.status(401).json({ error: 'unauthorized' });
    const ev = (req.body && req.body.event) || null;
    if (!ev || !ev.id || !ev.type) return res.status(400).json({ error: 'bad_event' });

    const out = store.tx(() => {
      if (store.hasProcessed(ev.id)) return { duplicate: true };       // 중복 이벤트 무시
      const uid = ev.app_user_id;
      const applied = uid ? applyRevenueCatEvent(ev, uid, now()) : 'no_user';
      store.markProcessed(ev.id, now());
      return { duplicate: false, applied };
    });
    res.json(out.duplicate ? { ok: true, duplicate: true } : { ok: true, applied: out.applied });
  });

  const staticRoot = path.join(__dirname, '..');
  app.use(cachePolicy());
  app.use(express.static(staticRoot, { etag: true, lastModified: true, maxAge: 0 }));

  // SPA 되돌림(fallback). 여기서 두 가지를 지킨다.
  //  · 자산(.css/.js/.webmanifest…)이 없으면 index.html 이 아니라 404 — HTML 을 CSS/JS 로 받으면
  //    브라우저가 파싱을 포기해 화면이 통째로 깨진다(2026-10 Vercel 배포에서 실제로 겪음).
  //  · 화면 경로가 아닌 임의의 경로는 앱 셸을 내려주되 **404 + noindex** 로 답한다. 200 으로 답하면
  //    검색엔진이 같은 내용의 페이지를 무한히 '소프트 404'로 쌓는다(Worker 판과 같은 규칙).
  //  · 되돌림 응답은 항상 no-cache — cachePolicy 가 붙인 '1년 immutable' 이 HTML 에 붙으면
  //    한 번 잘못된 응답이 캐시되면 그 URL 은 1년 동안 고쳐지지 않는다.
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'not_found' });
    const noStore = { headers: { 'Cache-Control': 'no-cache' } };
    if (ASSET_EXT_RE.test(req.path)) {
      res.setHeader('Cache-Control', 'no-cache');
      return res.status(404).type('text/plain; charset=utf-8').send('not_found');
    }
    res.setHeader('X-Robots-Tag', 'noindex');
    return res.status(404).sendFile(path.join(staticRoot, 'index.html'), noStore);
  });

  return app;
}

module.exports = { createApp, kstDay };
