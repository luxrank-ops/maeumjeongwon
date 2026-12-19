'use strict';

// /api/ai/* 인증·일일 한도 가드 — Express 판(server/app.js)과 Worker 판(worker/api.js) 공용.
//
// 시나리오 A (2026-12-20 대표 승인):
//   · 토큰 없는 /api/ai/* 요청은 401 auth_required
//   · 무료(Free) 하루 3회 · 플러스(Plus) 하루 30회 — 초과 시 429 ai_daily_limit
//   · GET /api/ai/config 는 공개 유지(내부 설정 필드는 빼고 내려보낸다)

const { AI_FREE_DAILY_LIMIT, AI_PLUS_DAILY_LIMIT } = require('./store');

const AI_AUTH_REQUIRED = {
  ok: false,
  error: 'auth_required',
  message: '로그인 후 AI 기능을 이용할 수 있어요.'
};

function aiDailyLimitMessage(tier) {
  return tier === 'plus'
    ? `오늘의 AI 이용 한도(플러스 하루 ${AI_PLUS_DAILY_LIMIT}회)를 모두 사용했어요. 내일 다시 이용해 주세요.`
    : `오늘의 AI 이용 한도(무료 하루 ${AI_FREE_DAILY_LIMIT}회)를 모두 사용했어요. 내일 다시 이용하거나 플러스에서 하루 ${AI_PLUS_DAILY_LIMIT}회까지 이용해 보세요.`;
}

// 오늘 호출 수를 확인하고, 여유가 있으면 1회 기록한다.
// 반환: { allowed: true, tier, limit, used, remaining } 또는 { allowed: false, body }
function consumeAiQuota(store, uid, day, nowMs) {
  const limit = store.aiDailyLimit(uid, nowMs);
  const tier = limit === AI_PLUS_DAILY_LIMIT ? 'plus' : 'free';
  const used = store.getAiLog(uid, day);
  if (used >= limit) {
    return {
      allowed: false,
      body: {
        ok: false,
        error: 'ai_daily_limit',
        message: aiDailyLimitMessage(tier),
        tier,
        limit,
        used,
        remaining: 0
      }
    };
  }
  const count = store.incAiLog(uid, day);
  return { allowed: true, tier, limit, used: count, remaining: Math.max(0, limit - count) };
}

module.exports = {
  AI_FREE_DAILY_LIMIT,
  AI_PLUS_DAILY_LIMIT,
  AI_AUTH_REQUIRED,
  aiDailyLimitMessage,
  consumeAiQuota
};
