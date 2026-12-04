'use strict';

// 절로가 노트북(NotebookLM 스타일) 공용 엔진
//
// Node(server/ai.js) 와 Cloudflare Worker(worker/ai.js) 가 같은 RAG·인용·멀티턴·
// 2인 오디오 브리핑·개인 노트북 요약·자연어 플래너 코디네이터 규칙을 쓰도록 한 곳에 모은다.
// fs 나 Node 전용 모듈을 쓰지 않으므로 두 런타임에서 그대로 동작한다.

const { VERSES, DISCLAIMER, createCuratedFallback } = require('./ai-fallback');

const NOTEBOOK_DISCLAIMER = DISCLAIMER;

// 개인정보 마스킹 — 수첩·상담 기록을 AI 요약에 쓸 때 전화번호·이메일·주민번호 형식을 가린다.
function sanitizePII(text) {
  return String(text || '')
    .replace(/\b01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, '[연락처]')
    .replace(/\b\d{6}[-\s]?[1-4]\d{6}\b/g, '[식별번호]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[이메일]');
}

function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter(turn => turn && typeof turn === 'object' && typeof turn.text === 'string' && turn.text.trim())
    .slice(-6)
    .map(turn => ({
      role: turn.role === 'assistant' ? 'assistant' : 'user',
      text: sanitizePII(turn.text).trim().slice(0, 360)
    }));
}

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 2);
}

// 다중 소스 RAG 검색 — 사찰 65 + 심화 스토리 9 + 풍수 대백과 18 + 기도 예절/출처 + 전통사찰 991
function retrieveSources({ prompt, mood, templeId, temples = [], stories = [], fengshui = null, prayer = null, traditional = [], includeNotes = false, notes = [] }) {
  const q = `${prompt || ''} ${mood || ''}`.trim();
  const qLower = q.toLowerCase();
  const tokens = tokenize(q);
  const sources = [];
  const seenKey = new Set();

  function addSource(item) {
    if (!item || !item.id || seenKey.has(item.id)) return;
    seenKey.add(item.id);
    sources.push(item);
  }

  const templeById = new Map(temples.map(t => [t.id, t]));
  const focusTemple = templeId ? templeById.get(templeId) : null;

  // 1) 사찰 스코어링 (이름/지역/키워드)
  const scoredTemples = temples
    .map(t => {
      let score = t.id === templeId ? 100 : 0;
      const hay = `${t.name} ${t.sido} ${t.sgg} ${t.mountain || ''} ${t.founded || ''} ${(t.treasures || []).join(' ')} ${t.tip || ''}`.toLowerCase();
      if (qLower.includes(t.name.toLowerCase())) score += 40;
      if (t.mountain && qLower.includes(t.mountain.toLowerCase())) score += 15;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 4;
      }
      if (t.prayer && /기도|소원|예절|참배|시험|합격|건강/.test(qLower)) score += 6;
      if (t.fengshuiAtlas && /풍수|기운|명당|형국|터/.test(qLower)) score += 6;
      return { t, score };
    })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);

  for (const { t } of scoredTemples) {
    const p = t.practical || {};
    const facts = [
      `${t.name}(${t.sido} ${t.sgg}, ${t.mountain || '산사'}, ${t.order || '전통사찰'}): ${t.founded || '창건 연혁 확인 필요'}.`,
      t.treasures && t.treasures.length ? `문화재: ${t.treasures.slice(0, 3).join(', ')}.` : '',
      t.legend ? `전해지는 이야기(${t.legend.title}): ${t.legend.text.slice(0, 140)}` : '',
      t.prayer ? `기도 전승: 대상(${t.prayer.target}) — ${(t.prayer.why || []).slice(0, 1).join(' ')}` : '',
      `방문 정보: 개방(${p.hours || '확인 필요'}), 입장료(${p.fee || '확인 필요'}), 주차(${p.parking || '확인 필요'}).`
    ].filter(Boolean).join(' ');

    addSource({
      id: `temple:${t.id}`,
      label: `사찰 정보 · ${t.name}`,
      type: 'temple',
      target: `#/temple/${t.id}`,
      url: '',
      snippet: facts
    });
  }

  // 2) 사용자 옵트인 수첩 메모 컨텍스트 (선택적, 최우선 반영)
  if (includeNotes && Array.isArray(notes) && notes.length) {
    const safeNotes = notes
      .filter(n => n && !n.sample && (n.note || n.text || n.wish))
      .slice(-5)
      .map(n => {
        const t = n.tid ? templeById.get(n.tid) : null;
        const body = sanitizePII(n.note || n.text || n.wish || '').slice(0, 120);
        return `${n.date || ''} ${t ? t.name : ''} ${body}`.trim();
      })
      .filter(Boolean);

    if (safeNotes.length) {
      addSource({
        id: 'user:journal',
        label: '내 사찰 수첩(옵트인)',
        type: 'journal',
        target: '#/journal',
        url: '',
        snippet: `사용자 최근 기록: ${safeNotes.join(' / ')}`
      });
    }
  }

  // 3) 전통사찰 991곳 중 큐레이션에 없는 사찰을 직접 질문한 경우 — 확인 필요 표기
  let hasUnverifiedTraditional = false;
  if (!focusTemple && Array.isArray(traditional) && traditional.length) {
    const curatedNames = new Set(temples.map(t => t.name));
    const tradHit = traditional.find(tr =>
      tr && tr.name && !curatedNames.has(tr.name) && qLower.includes(tr.name.toLowerCase())
    );
    if (tradHit) {
      hasUnverifiedTraditional = true;
      addSource({
        id: `traditional:${tradHit.no}`,
        label: `전통사찰 현황 · ${tradHit.name}`,
        type: 'traditional',
        target: '#/explore/all',
        url: '',
        snippet: `공식 등재 정보: ${tradHit.name}(${tradHit.order}, ${tradHit.addr}). 상세 연혁·주차·개방시간·입장료는 앱 미수록 상태이므로 [확인 필요]로 안내하세요.`
      });
    }
  }

  // 4) 공통 기도 예절
  if (prayer && prayer.etiquette && /예절|절|참배|향|초|법당|문|복장|기도/.test(qLower)) {
    addSource({
      id: 'prayer:etiquette',
      label: '사찰 참배·기도 공통 예절',
      type: 'guide',
      target: '#/guide',
      url: (prayer.etiquette.src && prayer.etiquette.src.u) || '',
      snippet: (prayer.etiquette.items || []).slice(0, 4).join(' ')
    });
  }

  // 5) 심화 스토리 (stories) 매칭
  const scoredStories = stories
    .map(st => {
      let score = st.tid === templeId ? 30 : 0;
      const hay = `${st.title} ${st.series} ${st.hook} ${(st.chapters || []).map(c => c.h + ' ' + (c.body || []).join(' ')).join(' ')}`.toLowerCase();
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 3;
      }
      return { st, score };
    })
    .filter(x => x.score >= 6)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);

  for (const { st } of scoredStories) {
    const ch = (st.chapters || []).slice(0, 2).map(c => `${c.legend ? '[전해지는 이야기] ' : ''}${c.h}: ${(c.body || [])[0] || ''}`).join(' ');
    addSource({
      id: `story:${st.id}`,
      label: `심화 스토리 · ${st.series} ${st.ep}편`,
      type: 'story',
      target: `#/story/${st.id}`,
      url: '',
      snippet: `${st.title} — ${st.hook} ${ch.slice(0, 220)}`
    });
  }

  // 6) 풍수 대백과 (entries) 매칭
  const atlas = fengshui && fengshui.atlas;
  if (atlas && Array.isArray(atlas.entries)) {
    const fsHits = atlas.entries
      .map(e => {
        let score = (e.temples || []).includes(templeId) ? 30 : 0;
        if (/풍수|명당|기운|형국|혈처|운|재물|학업|합격|힐링/.test(qLower)) score += 3;
        const hay = `${e.name} ${e.hyeong} ${(e.power || []).join(' ')} ${e.story}`.toLowerCase();
        for (const tok of tokens) if (hay.includes(tok)) score += 4;
        return { e, score };
      })
      .filter(x => x.score >= 7)
      .sort((a, b) => b.score - a.score)
      .slice(0, 1);

    for (const { e } of fsHits) {
      addSource({
        id: `fengshui:${e.id}`,
        label: `풍수 대백과 · ${e.name}`,
        type: 'fengshui',
        target: '#/fengshui',
        url: '',
        snippet: `[전해지는 이야기·효험 보장 아님] 형국: ${e.hyeong} / ${e.story}`
      });
    }
  }

  // 7) 검증 외부 출처 (여유 슬롯에 추가)
  for (const { t } of scoredTemples) {
    if (t.prayer && Array.isArray(t.prayer.src) && t.prayer.src[0]) {
      addSource({
        id: `prayer-src:${t.id}`,
        label: t.prayer.src[0].t,
        type: 'external',
        target: '',
        url: t.prayer.src[0].u,
        snippet: `${t.name} 기도 안내 참고 출처: ${t.prayer.src[0].t}`
      });
    }
  }
  for (const { st } of scoredStories.slice(0, 1)) {
    if (Array.isArray(st.sources) && st.sources[0]) {
      addSource({
        id: `story-src:${st.id}`,
        label: st.sources[0].t,
        type: 'external',
        target: '',
        url: st.sources[0].u,
        snippet: `검증 출처: ${st.sources[0].t}`
      });
    }
  }

  const topSources = sources.slice(0, 8);
  const contextText = topSources.map((s, idx) => `[S${idx + 1}] (${s.label}) ${s.snippet}`).join('\n');
  return {
    sources: topSources,
    contextText,
    hasUnverifiedTraditional
  };
}

function resolveValidatedCitations(rawCitations, sourceCatalog) {
  const byId = new Map(sourceCatalog.map(s => [s.id, s]));
  const picked = [];
  const used = new Set();

  if (Array.isArray(rawCitations)) {
    for (const c of rawCitations) {
      const ref = typeof c === 'string' ? c : (c && (c.id || c.sourceId));
      let match = ref ? byId.get(ref) : null;
      if (!match && ref && /^S\d+$/i.test(ref)) {
        const idx = Number(ref.slice(1)) - 1;
        match = sourceCatalog[idx] || null;
      }
      if (match && !used.has(match.id)) {
        used.add(match.id);
        picked.push({
          id: match.id,
          label: match.label,
          type: match.type,
          target: match.target,
          url: match.url
        });
      }
    }
  }

  if (!picked.length) {
    for (const s of sourceCatalog.slice(0, 3)) {
      picked.push({
        id: s.id,
        label: s.label,
        type: s.type,
        target: s.target,
        url: s.url
      });
    }
  }
  return picked.slice(0, 4);
}

function buildFollowUps({ prompt, templeId, temples = [] }) {
  const t = templeId ? temples.find(x => x.id === templeId) : null;
  if (t) {
    return [
      `${t.name}에 전해지는 이야기와 관람 포인트가 궁금해요`,
      `${t.name} 방문 전 주차·개방시간·예절을 정리해 주세요`,
      `${t.name} 주변에 함께 걸을 만한 조용한 사찰이 있을까요?`
    ];
  }
  const q = String(prompt || '');
  if (/불안|지쳤|복잡|힘들/.test(q)) {
    return [
      '조용히 숲길 걸으며 호흡하기 좋은 사찰을 알려주세요',
      '대웅전 참배할 때 기본 예절이 헷갈려요',
      '마음을 비우는 5분 걷기 명상법을 알려주세요'
    ];
  }
  return [
    '이 사찰에 전해지는 이야기와 역사가 궁금해요',
    '대중교통으로 다녀오기 편한 당일 코스도 추천해 주세요',
    '사찰 방문 전에 꼭 확인할 예절을 알려주세요'
  ];
}

function buildNotebookCounselFallback({ prompt, mood, templeId, history, includeNotes, notes, temples, stories, fengshui, prayer, traditional, proModel }) {
  const { buildCuratedFallback } = createCuratedFallback({
    listTemples: () => temples,
    findTemple: id => temples.find(t => t.id === id) || null,
    proModel
  });
  const base = buildCuratedFallback({ prompt, mood, templeId });
  const rag = retrieveSources({
    prompt, mood, templeId, temples, stories, fengshui, prayer, traditional, includeNotes, notes
  });
  const safeHist = sanitizeHistory(history);

  let empathy = base.empathy;
  if (safeHist.length >= 2) {
    empathy = `앞서 나누신 말씀에 이어서 살펴보았어요. ${empathy}`;
  }
  if (rag.hasUnverifiedTraditional) {
    empathy += ' 문의하신 전통사찰의 세부 관람·주차 정보는 아직 확인 필요 항목입니다.';
  }

  return Object.assign({}, base, {
    empathy,
    citations: resolveValidatedCitations([], rag.sources),
    followUps: buildFollowUps({ prompt, templeId, temples }),
    needsVerification: rag.hasUnverifiedTraditional,
    historyCount: safeHist.length
  });
}

// ---------- 2단계 A: 2인 대화형 오디오 브리핑 (Audio Overview 스타일) ----------
function buildDocentDialogueFallback({ temple, story, fengshuiEntry }) {
  const name = (temple && temple.name) || (story && story.title) || '절로가 도량';
  const loc = temple ? `${temple.sido} ${temple.sgg} ${temple.mountain || ''}`.trim() : '';
  const p = (temple && temple.practical) || {};
  const treasures = (temple && temple.treasures && temple.treasures.slice(0, 2).join(', ')) || '고즈넉한 전각과 탑';
  const legend = temple && temple.legend;

  const turns = [
    {
      speaker: '해설가 도윤',
      role: 'host',
      text: `안녕하세요, 절로가 오디오 브리핑입니다. 오늘은 ${loc ? loc + '에 자리한 ' : ''}${name} 이야기를 여행자 서연 님과 함께 나눠보려 해요.`
    },
    {
      speaker: '여행자 서연',
      role: 'guest',
      text: `네, ${name}에 가기 전에 꼭 알고 가면 좋을 역사나 풍경 포인트를 쉽고 차분하게 들려주시면 좋겠어요.`
    },
    {
      speaker: '해설가 도윤',
      role: 'host',
      text: `${name}은 ${(temple && temple.founded) || '오랜 세월을 품은 천년고찰'}로 전해져요. 경내에서는 ${treasures}을 천천히 둘러보시는 걸 권해드려요.`
    }
  ];

  if (legend) {
    turns.push({
      speaker: '여행자 서연',
      role: 'guest',
      text: `전설 같은 이야기도 전해지나요?`
    });
    turns.push({
      speaker: '해설가 도윤',
      role: 'host',
      text: `‘${legend.title}’이라는 전해지는 이야기가 있어요. ${legend.text} 다만 설화는 구전 전승으로 즐기시되 역사적 사실과는 구분해 보시면 좋습니다.`
    });
  }

  if (fengshuiEntry) {
    turns.push({
      speaker: '해설가 도윤',
      role: 'host',
      text: `지형으로 보면 ‘${fengshuiEntry.hyeong}’으로 이야기되기도 해요. ${fengshuiEntry.story}`
    });
  }

  if (story && Array.isArray(story.chapters) && story.chapters[0]) {
    turns.push({
      speaker: '여행자 서연',
      role: 'guest',
      text: `심화 스토리 ‘${story.title}’에서는 어떤 점이 인상적인가요?`
    });
    turns.push({
      speaker: '해설가 도윤',
      role: 'host',
      text: `${story.hook} 현장에 가셔서 ${(story.chapters[0].body || [])[0] || '옛사람들의 발자취'}를 떠올리며 걸어보시면 훨씬 깊게 와닿을 거예요.`
    });
  }

  turns.push({
    speaker: '해설가 도윤',
    role: 'host',
    text: `방문 팁을 드리자면, 개방시간은 ‘${p.hours || '확인 필요'}’, 주차는 ‘${p.parking || '확인 필요'}’입니다. ${temple && temple.tip ? temple.tip + ' ' : ''}법당에서는 합장 반배로 조용히 인사하며 한 템포 쉬어 가세요.`
  });

  const citations = [];
  if (temple) citations.push({ id: `temple:${temple.id}`, label: `사찰 정보 · ${temple.name}`, type: 'temple', target: `#/temple/${temple.id}`, url: '' });
  if (story) citations.push({ id: `story:${story.id}`, label: `심화 스토리 · ${story.title}`, type: 'story', target: `#/story/${story.id}`, url: '' });
  if (fengshuiEntry) citations.push({ id: `fengshui:${fengshuiEntry.id}`, label: `풍수 대백과 · ${fengshuiEntry.name}`, type: 'fengshui', target: '#/fengshui', url: '' });

  return {
    ok: true,
    mode: 'curated',
    title: `${name} 2인 대화 오디오 브리핑`,
    speakers: [
      { name: '해설가 도윤', role: 'host', voiceHint: 'calm-baritone' },
      { name: '여행자 서연', role: 'guest', voiceHint: 'warm-alto' }
    ],
    summary: `${name}의 창건 배경, 대표 문화재, 전해지는 이야기와 참배 팁을 2인 대화로 정리한 오디오 가이드입니다.`,
    turns,
    citations,
    disclaimer: NOTEBOOK_DISCLAIMER
  };
}

// ---------- 2단계 B: 옵트인 개인 순례 노트북 종합 브리핑 ----------
function buildNotebookReportFallback({ counsel = [], journal = [], visits = [], temples = [] }) {
  const byId = new Map(temples.map(t => [t.id, t]));
  const safeCounsel = counsel.filter(c => c && c.prompt).slice(-20);
  const safeJournal = journal.filter(j => j && !j.sample).slice(-20);
  const safeVisits = visits.filter(v => v && !v.sample && byId.has(v.tid));

  const kwCount = {};
  safeCounsel.forEach(c => (Array.isArray(c.kw) ? c.kw : []).forEach(k => { kwCount[k] = (kwCount[k] || 0) + 1; }));
  const topThemes = Object.entries(kwCount).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => k);
  const visitedNames = [...new Set(safeVisits.map(v => byId.get(v.tid).name))];
  const visitedSet = new Set(safeVisits.map(v => v.tid));

  const nextTemples = temples
    .filter(t => !visitedSet.has(t.id) && (t.themes || []).includes('quiet'))
    .slice(0, 3)
    .map(t => ({ id: t.id, name: t.name, reason: `${t.sido} ${t.sgg} · ${t.tip || t.mountain}` }));

  const headline = visitedNames.length
    ? `${visitedNames.slice(0, 2).join('·')} 등 ${visitedNames.length}곳을 걸으며 마음을 다독인 순례 기록`
    : `사경 ${safeCounsel.length}장과 수첩 ${safeJournal.length}편에 담긴 고요한 사유의 기록`;

  const journeySummary = [
    safeCounsel.length ? `최근 사경첩에 ${safeCounsel.length}편의 마음을 남기셨고, ${topThemes.length ? `주로 ‘${topThemes.join('·')}’ 결이 자주 보였습니다.` : '조용한 성찰을 이어가셨습니다.'}` : '',
    safeJournal.length ? `사찰 수첩에는 ${safeJournal.length}편의 직접 기록이 쌓여 여정의 맥락이 또렷해졌어요.` : '',
    visitedNames.length ? `직접 발걸음한 도량(${visitedNames.slice(0, 4).join(', ')})의 기억을 다음 순례와 이어 보시면 좋아요.` : '아직 방문 기록이 없다면 가까운 산사 한 곳에서 짧은 포행을 시작해 보세요.'
  ].filter(Boolean).join(' ');

  return {
    ok: true,
    mode: 'curated',
    headline,
    themes: topThemes.length ? topThemes : ['쉼', '성찰'],
    journeySummary,
    reflectionQuestions: [
      '최근 사찰이나 산책길에서 가장 마음이 편안해졌던 순간은 언제였나요?',
      '다음 순례에서는 ‘비움’과 ‘감사’ 중 어떤 마음을 한 걸음 더 품어 보고 싶나요?'
    ],
    suggestedNextTemples: nextTemples,
    disclaimer: NOTEBOOK_DISCLAIMER
  };
}

// ---------- 3단계 B: 자연어 순례 플래너 코디네이터 ----------
function parsePlanIntentFallback({ text, themes = {} }) {
  const q = String(text || '').trim();
  const ql = q.toLowerCase();

  let region = '';
  for (const r of ['서울', '경기', '인천', '강원', '충북', '충남', '대전', '세종', '전북', '전남', '광주', '경북', '경남', '대구', '부산', '울산', '제주']) {
    if (ql.includes(r)) { region = r; break; }
  }
  if (!region && /남해|통영|거제|하동/.test(ql)) region = '경남';
  if (!region && /경주|안동|영주/.test(ql)) region = '경북';
  if (!region && /순천|여수|구례|장성|해남/.test(ql)) region = '전남';
  if (!region && /양양|평창|설악|오대산/.test(ql)) region = '강원';

  let theme = '';
  if (/바다|일출|해변|파도/.test(ql)) theme = 'sea';
  else if (/단풍|가을|벚꽃|꽃길|숲/.test(ql)) theme = 'autumn';
  else if (/조용|명상|혼자|힐링|쉼|숲길/.test(ql)) theme = 'quiet';
  else if (/기도|소원|시험|합격|건강/.test(ql)) theme = 'prayer';
  else if (/풍수|명당|기운/.test(ql)) theme = 'fengshui';
  else if (/가족|부모님|아이|유모차|평탄|완만/.test(ql)) theme = 'family';
  else if (/국보|역사|유네스코|문화재/.test(ql)) theme = 'history';
  else if (/전설|이야기|설화/.test(ql)) theme = 'legend';
  else if (/뚜벅|지하철|버스|대중교통|도심/.test(ql)) theme = 'city';
  else if (/등산|산행|트레킹|암자/.test(ql)) theme = 'hike';

  let days = '당일치기';
  if (/반나절/.test(ql)) days = '반나절·당일';
  else if (/1박\s*2일|이틀|주말/.test(ql)) days = '1박 2일';
  else if (/2박\s*3일|사흘/.test(ql)) days = '2박 3일';
  else if (/3박|4일|장기/.test(ql)) days = '3박 4일 이상';

  let transport = '자가용';
  if (/대중교통|기차|버스|전철|뚜벅/.test(ql)) transport = '대중교통';
  else if (/도보|걷/.test(ql) && /버스|대중교통/.test(ql)) transport = '대중교통·도보';
  else if (/산행|트레킹|등산/.test(ql)) transport = '산행·트레킹';

  let companion = '혼자 조용히';
  if (/부모님|가족|어머니|아버지/.test(ql)) companion = '가족·부모님과';
  else if (/아이|아기|초등/.test(ql)) companion = '아이와 함께';
  else if (/연인|친구|남편|아내|커플/.test(ql)) companion = '연인·친구와';
  else if (/모임|단체|불자/.test(ql)) companion = '불자·순례 모임';
  else if (/기도/.test(ql)) companion = '기도처 중심 일정';

  const themeLabel = theme && themes[theme] ? themes[theme].name : (theme || '전체 테마');
  const paceNote = /부모님|완만|평탄|여유|천천히/.test(ql)
    ? '걷기 부담이 적은 평탄한 동선과 충분한 휴식 간격을 우선해 코스를 맞췄어요.'
    : '선택하신 지역·기간·테마에 맞춰 이동 거리를 줄인 순례 동선으로 정리했어요.';

  return {
    ok: true,
    mode: 'curated',
    intent: { region, theme, days, transport, companion },
    paceNote,
    summary: `${region || '전국'} · ${themeLabel} · ${days} · ${transport} (${companion})`
  };
}

module.exports = {
  VERSES,
  NOTEBOOK_DISCLAIMER,
  sanitizePII,
  sanitizeHistory,
  retrieveSources,
  resolveValidatedCitations,
  buildFollowUps,
  buildNotebookCounselFallback,
  buildDocentDialogueFallback,
  buildNotebookReportFallback,
  parsePlanIntentFallback
};
