'use strict';

// Google AI 상담 & 노트북 엔진 — Worker 판.
//
// Node 쪽(server/ai.js)은 @google/genai SDK 를 쓰지만, Worker 번들에는 SDK 를 넣지 않고
// 같은 요청을 REST 로 보낸다. RAG·멀티턴·인용·오디오 브리핑·노트북 요약·플래너 코디네이터
// 로직과 폴백(server/ai-notebook.js)은 Node 와 공유하므로 두 환경의 결과가 같다.

import {
  sanitizePII,
  sanitizeHistory,
  retrieveSources,
  resolveValidatedCitations,
  buildNotebookCounselFallback,
  buildDocentDialogueFallback,
  buildNotebookReportFallback,
  parsePlanIntentFallback
} from '../server/ai-notebook.js';
import {
  listTemples,
  findTemple,
  listStories,
  findStory,
  listTraditional,
  getFengshuiData,
  getPrayerData
} from './content.js';

let lastCall = { at: 0, ok: false, model: '', error: '' };

function noteCall(model, error) {
  lastCall = { at: Date.now(), ok: !error, model, error: error || '' };
}

export function aiSettings(env) {
  const rawThinking = String(env.GEMINI_THINKING_LEVEL || 'low').trim().toLowerCase();
  const thinkingLevel = ['minimal', 'low', 'medium', 'high'].includes(rawThinking) ? rawThinking : 'low';
  return {
    tier: env.AI_TIER || 'Google AI Pro',
    pro: env.GEMINI_MODEL || 'gemini-4-argon',
    flash: env.GEMINI_FALLBACK_MODEL || 'gemini-3.8-flash',
    thinkingLevel,
    key: env.API_KEY || env.GEMINI_API_KEY || ''
  };
}

export function getAiConfig(env) {
  const s = aiSettings(env);
  return {
    ok: true,
    tier: s.tier,
    model: s.pro,
    fallbackModel: s.flash,
    thinkingLevel: s.thinkingLevel,
    sdk: '@google/genai',
    status: 'active',
    mode: s.key ? 'gemini' : 'curated',
    keyConfigured: Boolean(s.key),
    keyEnv: 'GEMINI_API_KEY',
    paidKeyActive: Boolean(s.key),
    lastCall,
    capabilities: [
      'MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API',
      'mindful_counsel',
      'temple_docent',
      'pilgrimage_recommendation',
      'notebook_rag_citations',
      'multiturn_counsel',
      'audio_overview_docent',
      'notebook_report_synthesis',
      'planner_intent_coordinator'
    ]
  };
}

async function callGemini(env, model, systemInstruction, userContent, responseSchema) {
  const s = aiSettings(env);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': s.key,
      'User-Agent': 'aistudio-build'
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: 'user', parts: [{ text: userContent }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema,
        thinkingConfig: { thinkingLevel: s.thinkingLevel }
      }
    })
  });
  if (!res.ok) throw new Error('gemini_http_' + res.status);
  const data = await res.json();
  const parts = (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
  const text = parts.map(p => p.text || '').join('').trim();
  if (!text) throw new Error('gemini_empty');
  return JSON.parse(text);
}

async function runGeminiJson(env, systemInstruction, userContent, responseSchema) {
  const s = aiSettings(env);
  if (!s.key) return null;
  for (const modelName of [s.pro, s.flash]) {
    try {
      const parsed = await callGemini(env, modelName, systemInstruction, userContent, responseSchema);
      noteCall(modelName, '');
      return { model: modelName, parsed };
    } catch (e) {
      noteCall(modelName, e && e.message ? e.message : 'gemini_error');
    }
  }
  return null;
}

const COUNSEL_SCHEMA = {
  type: 'object',
  properties: {
    empathy: { type: 'string' },
    verse: {
      type: 'object',
      properties: { text: { type: 'string' }, source: { type: 'string' } },
      required: ['text', 'source']
    },
    practice: { type: 'array', items: { type: 'string' } },
    citationIds: { type: 'array', items: { type: 'string' } },
    followUps: { type: 'array', items: { type: 'string' } }
  },
  required: ['empathy', 'verse', 'practice']
};

export async function generateCounsel(env, { prompt, mood, templeId, history, includeNotes, notes } = {}) {
  const s = aiSettings(env);
  const cleanPrompt = sanitizePII(String(prompt || '').trim()) || '오늘 마음을 맑히고 조용히 걸을 수 있는 사찰과 명상법을 추천해 주세요.';
  const temples = listTemples();
  const stories = listStories();
  const traditional = listTraditional();
  const fengshui = getFengshuiData();
  const prayer = getPrayerData();

  const fallback = buildNotebookCounselFallback({
    prompt: cleanPrompt,
    mood,
    templeId,
    history,
    includeNotes: Boolean(includeNotes),
    notes,
    temples,
    stories,
    fengshui,
    prayer,
    traditional,
    proModel: s.pro
  });

  if (!s.key) return fallback;

  const rag = retrieveSources({
    prompt: cleanPrompt,
    mood,
    templeId,
    temples,
    stories,
    fengshui,
    prayer,
    traditional,
    includeNotes: Boolean(includeNotes),
    notes
  });
  const safeHist = sanitizeHistory(history);

  const systemInstruction = [
    '당신은 한국 전통 사찰 순례·힐링 여행 앱 「절로가」의 노트북 기반 마음 안내자이자 도슨트입니다.',
    '아래 [참고 소스]에 근거해서만 사실(연혁·문화재·주차·개방시간)을 답하세요.',
    '소스에 없는 실용정보나 연혁은 추측하지 말고 반드시 "확인 필요"라고 밝히세요.',
    '전설·풍수·기도 관련 내용은 항상 "전해지는 이야기"로 소개하고 소원 성취나 효험을 단정하거나 보장하지 마세요.',
    'citationIds 에는 실제로 참고한 소스의 ID(예: "S1", "S2")만 적으세요.',
    '차분하고 따뜻한 한국어 경어체(~해요, ~입니다)로 지정된 JSON 스키마로만 답하세요.'
  ].join(' ');

  const userContent = [
    safeHist.length ? `이전 대화:\n${safeHist.map(h => `- ${h.role === 'user' ? '질문자' : '안내자'}: ${h.text}`).join('\n')}` : '',
    `현재 질문/상태: ${cleanPrompt}`,
    mood ? `현재 기분: ${mood}` : '',
    templeId ? `현재 보고 있는 사찰 ID: ${templeId}` : '',
    rag.contextText ? `[참고 소스]\n${rag.contextText}` : '',
    `추천 사찰 후보:\n${fallback.recommendations.map(r => `- ${r.name}(${r.id}): ${r.reason}`).join('\n')}`
  ].filter(Boolean).join('\n\n');

  const out = await runGeminiJson(env, systemInstruction, userContent, COUNSEL_SCHEMA);
  if (!out) return fallback;

  const { model, parsed } = out;
  return {
    ok: true,
    tier: s.tier,
    model,
    mode: 'gemini',
    empathy: parsed.empathy || fallback.empathy,
    verse: parsed.verse && parsed.verse.text ? parsed.verse : fallback.verse,
    recommendations: fallback.recommendations,
    practice: Array.isArray(parsed.practice) && parsed.practice.length ? parsed.practice : fallback.practice,
    citations: resolveValidatedCitations(parsed.citationIds, rag.sources),
    followUps: Array.isArray(parsed.followUps) && parsed.followUps.length ? parsed.followUps.slice(0, 3) : fallback.followUps,
    needsVerification: fallback.needsVerification,
    historyCount: safeHist.length,
    disclaimer: fallback.disclaimer
  };
}

export async function generateDocentDialogue(env, { templeId, storyId } = {}) {
  const temples = listTemples();
  const stories = listStories();
  const fengshui = getFengshuiData();

  const story = storyId ? findStory(storyId) : stories.find(s => s.tid === templeId) || null;
  const temple = templeId ? findTemple(templeId) : (story ? findTemple(story.tid) : temples[0]);
  const fengshuiEntry = temple && fengshui.atlas && Array.isArray(fengshui.atlas.entries)
    ? fengshui.atlas.entries.find(e => (e.temples || []).includes(temple.id))
    : null;

  const fallback = buildDocentDialogueFallback({ temple, story, fengshuiEntry });
  if (!temple && !story) return fallback;

  const systemInstruction = [
    '당신은 사찰 순례 앱 「절로가」의 오디오 브리핑 작가입니다.',
    '가상의 진행자 2명("해설가 도윤", "여행자 서연")이 6~8턴으로 나누는 자연스러운 대화형 오디오 대본을 쓰세요.',
    '실존 스님을 모방하거나 법문을 지어내지 말고, 제공된 사실 자료만 사용하세요.',
    '전설·풍수는 반드시 "전해지는 이야기"로 구분하고 효험을 보장하지 마세요.',
    '모르는 실용정보는 "확인 필요"로 말하세요.'
  ].join(' ');

  const userContent = [
    temple ? `사찰: ${temple.name} (${temple.sido} ${temple.sgg}, ${temple.mountain})\n창건: ${temple.founded}\n문화재: ${(temple.treasures || []).join(', ')}\n전설: ${temple.legend ? temple.legend.title + ' - ' + temple.legend.text : '없음'}\n방문 팁: ${temple.tip || ''}\n실용정보: ${JSON.stringify(temple.practical || {})}` : '',
    story ? `심화 스토리: ${story.series} ${story.ep}편 「${story.title}」\n요약: ${story.hook}` : '',
    fengshuiEntry ? `풍수 이야기: ${fengshuiEntry.hyeong} / ${fengshuiEntry.story}` : ''
  ].filter(Boolean).join('\n\n');

  const schema = {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      turns: {
        type: 'array',
        items: {
          type: 'object',
          properties: { speaker: { type: 'string' }, role: { type: 'string' }, text: { type: 'string' } },
          required: ['speaker', 'role', 'text']
        }
      }
    },
    required: ['summary', 'turns']
  };

  const out = await runGeminiJson(env, systemInstruction, userContent, schema);
  if (!out || !Array.isArray(out.parsed.turns) || out.parsed.turns.length < 3) return fallback;

  return Object.assign({}, fallback, {
    mode: 'gemini',
    model: out.model,
    summary: out.parsed.summary || fallback.summary,
    turns: out.parsed.turns.slice(0, 10).map(t => ({
      speaker: t.role === 'guest' ? '여행자 서연' : '해설가 도윤',
      role: t.role === 'guest' ? 'guest' : 'host',
      text: String(t.text || '').trim()
    })).filter(t => t.text)
  });
}

export async function generateNotebookReport(env, { counsel = [], journal = [], visits = [] } = {}) {
  const temples = listTemples();
  const fallback = buildNotebookReportFallback({ counsel, journal, visits, temples });
  if (!counsel.length && !journal.length && !visits.length) return fallback;

  const byId = new Map(temples.map(t => [t.id, t]));
  const safeCounsel = counsel.slice(-15).map(c => `${(c.at || '').slice(0, 10)} [${c.mood || ''}] ${sanitizePII(c.prompt).slice(0, 120)}`);
  const safeJournal = journal.filter(j => !j.sample).slice(-15).map(j => `${j.date || ''} ${byId.get(j.tid)?.name || ''} ${sanitizePII(j.note || j.text || '').slice(0, 120)}`);
  const safeVisits = visits.filter(v => !v.sample && byId.has(v.tid)).slice(-20).map(v => `${v.date || ''} ${byId.get(v.tid).name}`);

  const systemInstruction = [
    '당신은 사용자의 사경 기록과 사찰 수첩을 엮어 따뜻한 순례 회고 브리핑을 쓰는 「절로가」 노트북 어시스턴트입니다.',
    '진단이나 의학적 조언, 소원 성취/효험 보장을 하지 말고 차분히 성찰을 돕는 요약을 작성하세요.'
  ].join(' ');

  const userContent = [
    safeCounsel.length ? `[사경 기록]\n${safeCounsel.join('\n')}` : '',
    safeJournal.length ? `[사찰 수첩]\n${safeJournal.join('\n')}` : '',
    safeVisits.length ? `[방문 도량]\n${safeVisits.join(', ')}` : ''
  ].filter(Boolean).join('\n\n');

  const schema = {
    type: 'object',
    properties: {
      headline: { type: 'string' },
      themes: { type: 'array', items: { type: 'string' } },
      journeySummary: { type: 'string' },
      reflectionQuestions: { type: 'array', items: { type: 'string' } }
    },
    required: ['headline', 'themes', 'journeySummary', 'reflectionQuestions']
  };

  const out = await runGeminiJson(env, systemInstruction, userContent, schema);
  if (!out) return fallback;

  return Object.assign({}, fallback, {
    mode: 'gemini',
    model: out.model,
    headline: out.parsed.headline || fallback.headline,
    themes: Array.isArray(out.parsed.themes) && out.parsed.themes.length ? out.parsed.themes.slice(0, 5) : fallback.themes,
    journeySummary: out.parsed.journeySummary || fallback.journeySummary,
    reflectionQuestions: Array.isArray(out.parsed.reflectionQuestions) && out.parsed.reflectionQuestions.length
      ? out.parsed.reflectionQuestions.slice(0, 3)
      : fallback.reflectionQuestions
  });
}

export async function parsePlanIntent(env, { text, themes = {} } = {}) {
  const cleanText = sanitizePII(String(text || '').trim()).slice(0, 300);
  const fallback = parsePlanIntentFallback({ text: cleanText, themes });
  if (!cleanText) return fallback;

  const systemInstruction = [
    '사용자의 자연어 사찰 여행 요청을 지정된 허용 옵션 값으로만 정규화하세요.',
    'region: "" 또는 서울/경기/인천/강원/충북/충남/대전/세종/전북/전남/광주/경북/경남/대구/부산/울산/제주 중 하나.',
    'theme: "" 또는 energy/wish/photo/legend/quiet/family/sea/autumn/hike/city/history/fengshui/prayer 중 하나.',
    'days: 반나절·당일 / 당일치기 / 1박 2일 / 2박 3일 / 3박 4일 이상 중 하나.',
    'transport: 자가용 / 대중교통 / 대중교통·도보 / 산행·트레킹 중 하나.',
    'companion: 혼자 조용히 / 가족·부모님과 / 연인·친구와 / 아이와 함께 / 불자·순례 모임 / 기도처 중심 일정 중 하나.'
  ].join(' ');

  const schema = {
    type: 'object',
    properties: {
      region: { type: 'string' },
      theme: { type: 'string' },
      days: { type: 'string' },
      transport: { type: 'string' },
      companion: { type: 'string' },
      paceNote: { type: 'string' }
    },
    required: ['region', 'theme', 'days', 'transport', 'companion', 'paceNote']
  };

  const out = await runGeminiJson(env, systemInstruction, cleanText, schema);
  if (!out) return fallback;

  const p = out.parsed;
  const VALID_DAYS = new Set(['반나절·당일', '당일치기', '1박 2일', '2박 3일', '3박 4일 이상']);
  const VALID_TR = new Set(['자가용', '대중교통', '대중교통·도보', '산행·트레킹']);
  const VALID_COMP = new Set(['혼자 조용히', '가족·부모님과', '연인·친구와', '아이와 함께', '불자·순례 모임', '기도처 중심 일정']);

  return {
    ok: true,
    mode: 'gemini',
    model: out.model,
    intent: {
      region: String(p.region || fallback.intent.region),
      theme: String(p.theme || fallback.intent.theme),
      days: VALID_DAYS.has(p.days) ? p.days : fallback.intent.days,
      transport: VALID_TR.has(p.transport) ? p.transport : fallback.intent.transport,
      companion: VALID_COMP.has(p.companion) ? p.companion : fallback.intent.companion
    },
    paceNote: p.paceNote || fallback.paceNote,
    summary: fallback.summary
  };
}
