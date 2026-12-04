'use strict';

require('./env');
const { GoogleGenAI, Type, ThinkingLevel } = require('@google/genai');
const { listTemples, findTemple } = require('./content/temples');
const { listStories, findStory } = require('./content/stories');
const { loadTraditionalTemples } = require('./content/traditional');
const { getFengshuiData, getPrayerData } = require('./content/corpus');
const {
  sanitizePII,
  sanitizeHistory,
  retrieveSources,
  resolveValidatedCitations,
  buildFollowUps,
  buildNotebookCounselFallback,
  buildDocentDialogueFallback,
  buildNotebookReportFallback,
  parsePlanIntentFallback
} = require('./ai-notebook');

const DEFAULT_AI_TIER = process.env.AI_TIER || 'Google AI Pro';
const DEFAULT_PRO_MODEL = process.env.GEMINI_MODEL || 'gemini-4-argon';
const FALLBACK_FLASH_MODEL = process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.8-flash';

function createAiClient(apiKey) {
  const key = apiKey || process.env.API_KEY || process.env.GEMINI_API_KEY;
  if (!key) return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });
}

async function runGeminiJson({ ai, systemInstruction, userContent, responseSchema, thinkingLevel = ThinkingLevel.LOW }) {
  for (const modelName of [DEFAULT_PRO_MODEL, FALLBACK_FLASH_MODEL]) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: userContent,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel },
          responseMimeType: 'application/json',
          responseSchema
        }
      });
      if (response && response.text) {
        return { model: modelName, parsed: JSON.parse(response.text.trim()) };
      }
    } catch (_) {
      // 다음 폴백 모델 또는 큐레이션 엔진으로 전환
    }
  }
  return null;
}

async function generateCounsel({ prompt, mood, templeId, history, includeNotes, notes, apiKey } = {}) {
  const cleanPrompt = sanitizePII(String(prompt || '').trim()) || '오늘 마음을 맑히고 조용히 걸을 수 있는 사찰과 명상법을 추천해 주세요.';
  const temples = listTemples();
  const stories = listStories();
  const traditional = loadTraditionalTemples();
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
    proModel: DEFAULT_PRO_MODEL
  });

  const ai = createAiClient(apiKey);
  if (!ai) return fallback;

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

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      empathy: { type: Type.STRING, description: '사용자의 마음에 공감하고 근거 자료에 맞춰 답하는 따뜻한 안내 (2~4문장)' },
      verse: {
        type: Type.OBJECT,
        properties: {
          text: { type: Type.STRING },
          source: { type: Type.STRING }
        },
        required: ['text', 'source']
      },
      practice: { type: Type.ARRAY, items: { type: Type.STRING } },
      citationIds: { type: Type.ARRAY, items: { type: Type.STRING }, description: '실제로 참고한 [S1] 등의 소스 번호 목록' },
      followUps: { type: Type.ARRAY, items: { type: Type.STRING }, description: '이어서 물어볼 만한 후속 질문 2~3개' }
    },
    required: ['empathy', 'verse', 'practice']
  };

  const out = await runGeminiJson({ ai, systemInstruction, userContent, responseSchema });
  if (!out) return fallback;

  const { model, parsed } = out;
  return {
    ok: true,
    tier: DEFAULT_AI_TIER,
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

// 2단계 A: 2인 대화형 오디오 브리핑 (Audio Overview 스타일)
async function generateDocentDialogue({ templeId, storyId, apiKey } = {}) {
  const temples = listTemples();
  const stories = listStories();
  const fengshui = getFengshuiData();

  const story = storyId ? findStory(storyId) : stories.find(s => s.tid === templeId) || null;
  const temple = templeId ? findTemple(templeId) : (story ? findTemple(story.tid) : temples[0]);
  const fengshuiEntry = temple && fengshui.atlas && Array.isArray(fengshui.atlas.entries)
    ? fengshui.atlas.entries.find(e => (e.temples || []).includes(temple.id))
    : null;

  const fallback = buildDocentDialogueFallback({ temple, story, fengshuiEntry });
  const ai = createAiClient(apiKey);
  if (!ai || (!temple && !story)) return fallback;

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

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING },
      turns: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            speaker: { type: Type.STRING },
            role: { type: Type.STRING },
            text: { type: Type.STRING }
          },
          required: ['speaker', 'role', 'text']
        }
      }
    },
    required: ['summary', 'turns']
  };

  const out = await runGeminiJson({ ai, systemInstruction, userContent, responseSchema });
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

// 2단계 B: 옵트인 개인 순례 노트북 종합 브리핑
async function generateNotebookReport({ counsel = [], journal = [], visits = [], apiKey } = {}) {
  const temples = listTemples();
  const fallback = buildNotebookReportFallback({ counsel, journal, visits, temples });
  const ai = createAiClient(apiKey);
  if (!ai || (!counsel.length && !journal.length && !visits.length)) return fallback;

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

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      headline: { type: Type.STRING },
      themes: { type: Type.ARRAY, items: { type: Type.STRING } },
      journeySummary: { type: Type.STRING },
      reflectionQuestions: { type: Type.ARRAY, items: { type: Type.STRING } }
    },
    required: ['headline', 'themes', 'journeySummary', 'reflectionQuestions']
  };

  const out = await runGeminiJson({ ai, systemInstruction, userContent, responseSchema });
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

// 3단계 B: 자연어 순례 플래너 코디네이터
async function parsePlanIntent({ text, themes = {}, apiKey } = {}) {
  const cleanText = sanitizePII(String(text || '').trim()).slice(0, 300);
  const fallback = parsePlanIntentFallback({ text: cleanText, themes });
  const ai = createAiClient(apiKey);
  if (!ai || !cleanText) return fallback;

  const systemInstruction = [
    '사용자의 자연어 사찰 여행 요청을 지정된 허용 옵션 값으로만 정규화하세요.',
    'region: "" 또는 서울/경기/인천/강원/충북/충남/대전/세종/전북/전남/광주/경북/경남/대구/부산/울산/제주 중 하나.',
    'theme: "" 또는 energy/wish/photo/legend/quiet/family/sea/autumn/hike/city/history/fengshui/prayer 중 하나.',
    'days: 반나절·당일 / 당일치기 / 1박 2일 / 2박 3일 / 3박 4일 이상 중 하나.',
    'transport: 자가용 / 대중교통 / 대중교통·도보 / 산행·트레킹 중 하나.',
    'companion: 혼자 조용히 / 가족·부모님과 / 연인·친구와 / 아이와 함께 / 불자·순례 모임 / 기도처 중심 일정 중 하나.'
  ].join(' ');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      region: { type: Type.STRING },
      theme: { type: Type.STRING },
      days: { type: Type.STRING },
      transport: { type: Type.STRING },
      companion: { type: Type.STRING },
      paceNote: { type: Type.STRING }
    },
    required: ['region', 'theme', 'days', 'transport', 'companion', 'paceNote']
  };

  const out = await runGeminiJson({ ai, systemInstruction, userContent: cleanText, responseSchema });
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

function getAiConfig() {
  const keyOn = Boolean(process.env.API_KEY || process.env.GEMINI_API_KEY);
  return {
    ok: true,
    tier: DEFAULT_AI_TIER,
    model: DEFAULT_PRO_MODEL,
    fallbackModel: FALLBACK_FLASH_MODEL,
    sdk: '@google/genai',
    status: 'active',
    mode: keyOn ? 'gemini' : 'curated',
    keyConfigured: keyOn,
    keyEnv: 'GEMINI_API_KEY',
    paidKeyActive: keyOn,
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

module.exports = {
  DEFAULT_PRO_MODEL,
  FALLBACK_FLASH_MODEL,
  generateCounsel,
  generateDocentDialogue,
  generateNotebookReport,
  parsePlanIntent,
  getAiConfig
};
