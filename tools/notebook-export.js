'use strict';

/* 절로가 — NotebookLM 소스 내보내기 & 991 전통사찰 실용정보 보강 점검 도구
 *
 * 사용법:
 *   node tools/notebook-export.js                 (요약 리포트 출력)
 *   node tools/notebook-export.js --out tmp/nb    (권역별 NotebookLM 소스 Markdown + 미수록 전통사찰 JSON 생성)
 */

const fs = require('fs');
const path = require('path');
const { listTemples } = require('../server/content/temples');
const { listStories } = require('../server/content/stories');
const { loadTraditionalTemples } = require('../server/content/traditional');
const { getFengshuiData, getPrayerData } = require('../server/content/corpus');

function buildAudit() {
  const curated = listTemples();
  const traditional = loadTraditionalTemples();
  const stories = listStories();
  const fengshui = getFengshuiData();
  const prayer = getPrayerData();

  const curatedNames = new Set(curated.map(t => t.name));
  const missingPractical = curated.filter(t => {
    const p = t.practical || {};
    return !p.parking || !p.fee || !p.hours || !p.transit ||
      [p.parking, p.fee, p.hours, p.transit].some(v => /확인 필요/.test(String(v)));
  });

  const uncuratedTraditional = traditional.filter(tr => !curatedNames.has(tr.name));
  const bySido = {};
  for (const tr of uncuratedTraditional) {
    bySido[tr.sido] = (bySido[tr.sido] || 0) + 1;
  }

  return {
    curatedCount: curated.length,
    traditionalCount: traditional.length,
    uncuratedCount: uncuratedTraditional.length,
    storiesCount: stories.length,
    fengshuiCount: (fengshui.atlas && fengshui.atlas.entries && fengshui.atlas.entries.length) || 0,
    prayerCriterionCount: (prayer.criteria && prayer.criteria.length) || 0,
    missingPracticalTemples: missingPractical.map(t => ({ id: t.id, name: t.name, sido: t.sido })),
    uncuratedBySido: bySido,
    uncuratedTraditional
  };
}

function renderCorpusMarkdown(curated, stories, fengshui) {
  const lines = [
    '# 절로가(마음정원) NotebookLM 기준 소스팩',
    '',
    '> 원칙: 전설·풍수·기도는 반드시 "전해지는 이야기"로 구분하며 효험을 보장하지 않습니다.',
    '> 소스에 없는 주차·입장료·개방시간은 추측하지 말고 반드시 `확인 필요`로 남깁니다.',
    ''
  ];

  lines.push('## 1. 큐레이션 사찰 요약');
  for (const t of curated) {
    const p = t.practical || {};
    lines.push(`### ${t.name} (${t.sido} ${t.sgg} · ${t.mountain || ''})`);
    lines.push(`- 종단: ${t.order || '확인 필요'} | 창건: ${t.founded || '확인 필요'}`);
    lines.push(`- 문화재: ${(t.treasures || []).join(', ') || '확인 필요'}`);
    lines.push(`- 실용정보: 개방(${p.hours || '확인 필요'}) / 입장료(${p.fee || '확인 필요'}) / 주차(${p.parking || '확인 필요'}) / 대중교통(${p.transit || '확인 필요'})`);
    if (t.legend) lines.push(`- 전해지는 이야기(${t.legend.title}): ${t.legend.text}`);
    lines.push('');
  }

  lines.push('## 2. 심화 스토리 출처 목록');
  for (const st of stories) {
    lines.push(`- **${st.series} ${st.ep}편 「${st.title}」** (${st.id}): ${st.hook}`);
    for (const src of (st.sources || [])) {
      lines.push(`  - 출처: ${src.t} (${src.u})`);
    }
  }

  if (fengshui && fengshui.atlas && Array.isArray(fengshui.atlas.entries)) {
    lines.push('', '## 3. 풍수 대백과 (전해지는 이야기)');
    for (const e of fengshui.atlas.entries) {
      lines.push(`- **${e.name}**: ${e.hyeong} — ${e.story}`);
    }
  }

  return lines.join('\n');
}

function main() {
  const audit = buildAudit();
  const outIdx = process.argv.indexOf('--out');
  if (outIdx !== -1 && process.argv[outIdx + 1]) {
    const outDir = path.resolve(process.cwd(), process.argv[outIdx + 1]);
    fs.mkdirSync(outDir, { recursive: true });
    const curated = listTemples();
    const stories = listStories();
    const fengshui = getFengshuiData();

    fs.writeFileSync(path.join(outDir, 'maeumjeongwon-notebook-corpus.md'), renderCorpusMarkdown(curated, stories, fengshui), 'utf-8');
    fs.writeFileSync(path.join(outDir, 'traditional-temples-todo.json'), JSON.stringify({
      generatedAt: new Date().toISOString(),
      totalUncurated: audit.uncuratedCount,
      bySido: audit.uncuratedBySido,
      items: audit.uncuratedTraditional
    }, null, 2), 'utf-8');
    console.log(`NotebookLM 소스팩 생성 완료: ${outDir}`);
  }

  console.log(`큐레이션 사찰: ${audit.curatedCount}곳 / 전통사찰 전체: ${audit.traditionalCount}곳 (미확충 ${audit.uncuratedCount}곳)`);
  console.log(`심화 스토리: ${audit.storiesCount}편 / 풍수 대백과: ${audit.fengshuiCount}편`);
  console.log(`실용정보(확인 필요 포함) 점검 대상: ${audit.missingPracticalTemples.length}곳`);
  const topRegions = Object.entries(audit.uncuratedBySido).sort((a, b) => b[1] - a[1]).slice(0, 6);
  console.log('미확충 전통사찰 상위 권역:', topRegions.map(([s, n]) => `${s} ${n}곳`).join(', '));
}

if (require.main === module) main();
module.exports = { buildAudit, renderCorpusMarkdown };
