'use strict';

require('../server/env');
const fs = require('fs');
const path = require('path');
const { listStories } = require('../server/content/stories');
const { listTemples } = require('../server/content/temples');
const { publicStory } = require('../server/content/project');
const { getSiteCounts } = require('../server/content/counts');
const site = require('../config/site');

const DEFAULT_OUT = path.join(__dirname, '..', 'seo-out');
// 정적 페이지가 부르는 자산의 캐시 버전 — index.html·js/lib/loader.js(VERSION)·sw.js(CACHE_NAME)와 함께 올린다.
const ASSET_V = '20261220cnt1';

// 사찰 수 단일 출처 — 데이터에서 센 값(큐레이션 / 전국 전통사찰)을 메타·본문·바닥글에 그대로 쓴다.
const SITE_COUNTS = getSiteCounts();

const ADS_PUB_RE = /^pub-\d{16}$/;
const ADS_SLOT_RE = /^\d{6,}$/;
const ADS_CERT_ID = 'f08c47fec0942fa0';   // Google 공식 인증 기관 ID

// 측정 ID는 환경변수 우선, 없으면 config/site.js 의 이 사이트 속성 ID.
// (배포 환경변수를 아직 넣지 못한 배포에서도 정적 SEO 페이지가 GA4로 잡히게 한다)
const GA_ID_RE = /^G-[A-Z0-9]{4,}$/;
function gaConfig(env = process.env, fallback = site.GA_MEASUREMENT_ID) {
  const id = (env.GA_MEASUREMENT_ID || fallback || '').trim();
  if (!id) return null;
  if (!GA_ID_RE.test(id)) throw new Error('GA_MEASUREMENT_ID는 G-영문대문자와숫자 형식이어야 해요. 예: G-ABCDEF1234');
  return id;
}

// 정식 주소 결정: Cloud Run 미리보기(*.run.app)·개발 주소가 SITE_URL 로 들어와 있으면
// 그 값이 sitemap·robots·canonical 에 박혀 검색엔진이 엉뚱한 도메인을 수집한다.
// 그래서 정식 도메인만 받아들이고 나머지는 config/site.js 의 주소를 쓴다.
function siteUrl(env = process.env) {
  const raw = String(env.SITE_URL || '').trim().replace(/\/+$/, '');
  if (!raw) return site.SITE_URL;
  if (!/^https?:\/\//i.test(raw)) return site.SITE_URL;
  try {
    const host = new URL(raw).hostname;
    if (/\.run\.app$/i.test(host) || host === 'localhost' || host === '127.0.0.1') return site.SITE_URL;
    return raw;
  } catch (e) {
    return site.SITE_URL;
  }
}

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function adsConfig(env = process.env) {
  const pub = (env.ADSENSE_PUB_ID || '').trim();
  if (!pub) return null;
  if (!ADS_PUB_RE.test(pub)) throw new Error('ADSENSE_PUB_ID는 pub- 뒤에 숫자 16자리여야 해요. 예: pub-1234567890123456');
  const slot = (env.ADSENSE_TEMPLE_SLOT || '').trim();
  if (slot && !ADS_SLOT_RE.test(slot)) throw new Error('ADSENSE_TEMPLE_SLOT은 숫자여야 해요.');
  return { pub, client: 'ca-' + pub, slot: slot || null };
}

function adsTxt(ads) {
  return `google.com, ${ads.pub}, DIRECT, ${ADS_CERT_ID}\n`;
}

function adUnit(ads) {
  return `<div class="ad" style="margin:16px 0"><ins class="adsbygoogle" style="display:block" data-ad-client="${esc(ads.client)}" data-ad-slot="${esc(ads.slot)}" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(adsbygoogle = window.adsbygoogle || []).push({});</script></div>`;
}

function page({ base, urlPath, title, desc, body, ld, ads = null, ga = null, track = null }) {
  const url = base + urlPath;
  const ogImage = `${base}/pwa-512x512.png`;
  // 광고 칸이 실제로 들어갈 때만 로더 스크립트를 넣는다
  const adLoader = ads && ads.slot ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(ads.client)}" crossorigin="anonymous"></script>\n` : '';
  const adBlock = ads && ads.slot ? adUnit(ads) : '';
  const jsonLd = ld ? `<script type="application/ld+json">${JSON.stringify(ld)}</script>\n` : '';
  // page() 안: 측정 ID가 있을 때만 주입
  const gaMeta = ga ? `<meta name="mj-ga-id" content="${esc(ga)}">\n` : '';
  const bodyAttr = ga && track ? ` data-mj-page="${esc(track.page)}" data-mj-item="${esc(track.item)}"` : '';
  const analyticsJs = ga ? '<script src="/js/analytics.js" defer></script>\n' : '';

  const settingsLink = ga ? ' · <a href="#" data-mj-consent-open>분석 설정</a>' : '';

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="theme-color" content="#FAF7F2" />
<title>${esc(title)} — 절로가</title>
<meta name="description" content="${esc(desc)}" />
<!-- 색인 허용을 명시한다 — 검색엔진이 색인 여부를 추측하지 않게 한다 -->
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1" />
<link rel="canonical" href="${esc(url)}" />
<meta property="og:title" content="${esc(title)} — 절로가" />
<meta property="og:description" content="${esc(desc)}" />
<meta property="og:url" content="${esc(url)}" />
<meta property="og:type" content="article" />
<meta property="og:site_name" content="절로가" />
<meta property="og:locale" content="ko_KR" />
<meta property="og:image" content="${esc(ogImage)}" />
<meta property="og:image:width" content="512" />
<meta property="og:image:height" content="512" />
<meta name="twitter:card" content="summary" />
<meta name="twitter:title" content="${esc(title)} — 절로가" />
<meta name="twitter:description" content="${esc(desc)}" />
<meta name="twitter:image" content="${esc(ogImage)}" />
${gaMeta}${jsonLd}${adLoader}${analyticsJs}<link rel="stylesheet" href="/css/style.css?v=${ASSET_V}" />
</head>
<body${bodyAttr}>
<main style="width:min(100% - 32px, 780px);max-width:100%;margin-inline:auto;padding:clamp(14px,3.4vw,26px) 0 calc(36px + env(safe-area-inset-bottom))">
${body}
${adBlock}
<footer style="margin-top:24px;padding-top:12px;border-top:1px solid #e3d8c4;font-size:.85em;color:#7a6f62">
  <nav aria-label="사이트 지도" style="margin-bottom:6px"><a href="/temples/">큐레이션 사찰 ${SITE_COUNTS.curated}곳</a> · <a href="/#/explore/all">전국 전통사찰 ${SITE_COUNTS.traditional}곳</a> · <a href="/stories/">사찰 이야기 ${SITE_COUNTS.stories}편</a></nav>
  <a href="/#/home">🪷 절로가 앱으로 열기</a>${settingsLink}
</footer>
</main>
</body>
</html>\n`;
}

function storyPage(st, base, ga = null) {
  const pub = publicStory(st);
  const c0 = pub.chapters[0];
  const prev = pub.preview;
  const title = pub.title;
  const desc = pub.hook;
  const body = `<article>
<p class="sub">${esc(pub.series)} ${pub.ep}편 · 약 ${pub.minutes}분</p>
<h1>${esc(pub.title)}</h1>
<p>${esc(pub.hook)}</p>
<section class="card"><h2>${esc(c0.h)}</h2>${c0.body.map(p => `<p>${esc(p)}</p>`).join('')}</section>
${prev ? `<section class="card locked"><h2>${esc(prev.h)}</h2><p>${esc(prev.body[0] || '')}</p><p class="notice">🔒 나머지 장은 앱에서 이어서 읽을 수 있어요. <a href="/#/story/${encodeURIComponent(pub.id)}">앱에서 열기 →</a></p></section>` : ''}
<p><a class="btn small" href="/stories/">다른 사찰 이야기 보기 →</a></p>
</article>`;
  return page({
    base, urlPath: `/story/${st.id}/`, title, desc, body, ga, track: { page: 'story', item: st.id },
    ld: {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'Article', headline: pub.title, description: pub.hook },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: '절로가', item: `${base}/` },
            { '@type': 'ListItem', position: 2, name: '사찰 이야기', item: `${base}/stories/` },
            { '@type': 'ListItem', position: 3, name: pub.title, item: `${base}/story/${st.id}/` }
          ]
        }
      ]
    },
    ads: null
  });
}

function assertNoLockedText(html, st) {
  const lockedChapters = (st.chapters || []).slice(1);
  for (let i = 0; i < lockedChapters.length; i++) {
    const ch = lockedChapters[i];
    const startIdx = i === 0 ? 1 : 0; // 2장의 첫 문단은 미리보기 허용, 그 이후 문단은 절대 포함 금지
    for (let j = startIdx; j < ch.body.length; j++) {
      const snippet = ch.body[j].slice(0, 25);
      if (snippet && html.includes(snippet)) {
        throw new Error(`잠긴 본문이 SEO 페이지에 노출되었어요: ${st.id} (${ch.h})`);
      }
    }
  }
}

function templePage(t, base, storyIds, ads, ga = null, siblings = []) {
  const stId = storyIds[t.id];
  const title = `${t.name} (${t.sido} ${t.sgg})`;
  const desc = `${t.name} 기원·역사·전해지는 이야기와 방문 정보`;
  const body = `<article>
<h1>${esc(t.name)} <span class="sub">${esc(t.hanja || '')}</span></h1>
<p class="sub">${esc(t.sido)} ${esc(t.sgg)} · ${esc(t.mountain || '')} · ${esc(t.order || '')}</p>
<section class="card"><h2>한눈에 보기</h2><p>소재지: ${esc(t.addr)}</p><p>창건: ${esc(t.founded)}</p></section>
${t.legend ? `<section class="card legend"><span class="lbl">전해지는 이야기</span><h2>${esc(t.legend.title)}</h2><p>${esc(t.legend.text)}</p></section>` : ''}
${stId ? `<p><a class="btn small" href="/story/${encodeURIComponent(stId)}/">📖 심화 스토리 읽기 →</a></p>` : ''}
<p><a class="btn" href="/#/temple/${encodeURIComponent(t.id)}">앱에서 ${esc(t.name)} 상세·지도·순례 인증 보기 →</a></p>
${siblings.length ? `<section class="card"><h2>${esc(t.sido)}의 다른 사찰</h2><ul>${siblings.map(s => `<li><a href="/temple/${encodeURIComponent(s.id)}/">${esc(s.name)}</a> <span class="sub">${esc(s.sgg || '')} ${esc(s.mountain || '')}</span></li>`).join('')}</ul></section>` : ''}
</article>`;
  return page({
    base, urlPath: `/temple/${t.id}/`, title, desc, body, ads, ga, track: { page: 'temple', item: t.id },
    ld: {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'BuddhistTemple', name: t.name, address: t.addr },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: '절로가', item: `${base}/` },
            { '@type': 'ListItem', position: 2, name: `큐레이션 사찰 ${SITE_COUNTS.curated}곳`, item: `${base}/temples/` },
            { '@type': 'ListItem', position: 3, name: t.name, item: `${base}/temple/${t.id}/` }
          ]
        }
      ]
    }
  });
}

// 허브 페이지 — 정적 사찰·스토리 페이지는 서로를 거의 링크하지 않아 크롤러가 사이트맵에만 기대게 된다.
// 목록 페이지 하나를 두고 모든 페이지의 하단 내비게이션에서 링크하면 크롤 경로가 생긴다.
function templesHub(temples, base, ads, ga = null) {
  const groups = new Map();
  for (const t of temples) {
    const key = t.sido || '기타';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  const order = [...groups.keys()].sort((a, b) => groups.get(b).length - groups.get(a).length);
  const body = `<article>
<h1>전국 사찰 목록 <span class="sub">큐레이션 ${temples.length}곳</span></h1>
<p>기원·전해지는 이야기·방문 정보를 정리한 <b>큐레이션 사찰 ${temples.length}곳</b>입니다. 이름을 누르면 그 사찰의 이야기 페이지로 갑니다.</p>
<p class="sub">문화체육관광부 「전통사찰 현황」에 등재된 <b>전국 전통사찰 ${SITE_COUNTS.traditional}곳</b> 전체 목록은 따로 있어요 — <a href="/#/explore/all">앱에서 전통사찰 ${SITE_COUNTS.traditional}곳 찾아보기 →</a></p>
${order.map(sido => `<section class="card"><h2>${esc(sido)} <span class="sub">${groups.get(sido).length}곳</span></h2><ul>${groups.get(sido).map(t => `<li><a href="/temple/${encodeURIComponent(t.id)}/">${esc(t.name)}</a> <span class="sub">${esc(t.sgg || '')} ${esc(t.mountain || '')}</span></li>`).join('')}</ul></section>`).join('')}
<p><a class="btn small" href="/stories/">사찰 이야기 모음 보기 →</a></p>
</article>`;
  return page({
    base, urlPath: '/temples/', title: `전국 사찰 목록 (큐레이션 ${temples.length}곳)`, desc: `큐레이션 사찰 ${temples.length}곳의 기원·전설·방문 정보 목록 · 전국 전통사찰 ${SITE_COUNTS.traditional}곳 안내`, body, ads, ga,
    track: { page: 'temples', item: 'all' },
    ld: {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: `큐레이션 사찰 ${temples.length}곳 · 전국 전통사찰 ${SITE_COUNTS.traditional}곳`,
      about: '한국 사찰',
      hasPart: temples.map(t => ({ '@type': 'BuddhistTemple', name: t.name, url: `${base}/temple/${t.id}/` }))
    }
  });
}

function storiesHub(stories, base, ads, ga = null) {
  const groups = new Map();
  for (const st of stories) {
    const key = st.series || '사찰 이야기';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(st);
  }
  const body = `<article>
<h1>사찰 이야기 모음</h1>
<p>전설·창건·스님 이야기를 편으로 나눠 읽습니다. 모두 ${stories.length}편입니다.</p>
${[...groups.entries()].map(([series, list]) => `<section class="card"><h2>${esc(series)}</h2><ul>${list.map(st => `<li><a href="/story/${encodeURIComponent(st.id)}/">${esc(st.title)}</a> <span class="sub">${st.ep}편 · 약 ${st.minutes}분</span></li>`).join('')}</ul></section>`).join('')}
<p><a class="btn small" href="/temples/">전체 사찰 목록 보기 →</a></p>
</article>`;
  return page({
    base, urlPath: '/stories/', title: '사찰 이야기 모음', desc: `사찰 전설·창건 이야기 ${stories.length}편 모음`, body, ads, ga,
    track: { page: 'stories', item: 'all' },
    ld: {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: '사찰 이야기 모음',
      hasPart: stories.map(st => ({ '@type': 'Article', headline: st.title, url: `${base}/story/${st.id}/` }))
    }
  });
}

function buildSeo(outDir = DEFAULT_OUT, opts = {}) {
  const env = opts.env || process.env;
  const base = String(opts.siteUrl || siteUrl(env)).replace(/\/+$/, '');
  const ads = adsConfig(env);   // 잘못된 값이면 여기서 멈춘다
  const ga = opts.ga === false ? null : gaConfig(env, opts.gaId || site.GA_MEASUREMENT_ID);   // 잘못된 측정 ID면 빌드 중단

  fs.mkdirSync(outDir, { recursive: true });
  const write = (rel, content) => {
    const full = path.join(outDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf-8');
  };

  const stories = listStories();
  const temples = listTemples();
  const storyIds = {};
  for (const st of stories) {
    if (!storyIds[st.tid]) storyIds[st.tid] = st.id;
  }

  const urls = [`${base}/`];

  for (const st of stories) {
    const html = storyPage(st, base, ga);             // 스토리 페이지: 광고 없음
    assertNoLockedText(html, st);
    if (/adsbygoogle|googlesyndication/.test(html)) throw new Error('스토리 페이지에 광고 코드가 들어가면 안 돼요: ' + st.id);
    write(`story/${st.id}/index.html`, html);
    urls.push(`${base}/story/${st.id}/`);
  }

  for (const t of temples) {
    // 같은 시·도의 사찰 몇 곳을 함께 링크한다 — 사이트맵만으로는 크롤러가 페이지 사이를 걷지 않는다.
    const siblings = temples.filter(o => o.sido === t.sido && o.id !== t.id).slice(0, 6);
    write(`temple/${t.id}/index.html`, templePage(t, base, storyIds, ads, ga, siblings));  // 사찰 페이지만 광고 가능
    urls.push(`${base}/temple/${t.id}/`);
  }

  // 목록 허브 — 모든 정적 페이지 하단에서 링크된다(page() 의 footer).
  write('temples/index.html', templesHub(temples, base, ads, ga));
  urls.push(`${base}/temples/`);
  write('stories/index.html', storiesHub(stories, base, null, ga));
  urls.push(`${base}/stories/`);

  if (ads) write('ads.txt', adsTxt(ads));             // 도메인 루트에서 제공

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${esc(u)}</loc></url>`).join('\n')}\n</urlset>\n`;
  write('sitemap.xml', sitemap);
  write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`);

  // 구글 서치콘솔·네이버 서치어드바이저 소유확인 파일 (루트에서 그대로 내려야 확인된다)
  for (const [name, body] of Object.entries(site.VERIFICATION_FILES)) write(name, body + '\n');

  const publicStories = stories.map(publicStory);
  write('stories-public.json', JSON.stringify(publicStories, null, 2));

  return { outDir, stories: stories.length, temples: temples.length, urls: urls.length, ads: !!ads, ga: !!ga };
}

if (require.main === module) {
  const res = buildSeo();
  console.log(`Built SEO pages in ${res.outDir} (${res.temples} temples, ${res.stories} stories, ${res.urls} URLs, ads=${res.ads}, ga=${res.ga})`);
}

module.exports = {
  ASSET_V,
  siteUrl,
  ADS_PUB_RE,
  ADS_SLOT_RE,
  ADS_CERT_ID,
  GA_ID_RE,
  adsConfig,
  gaConfig,
  adsTxt,
  adUnit,
  page,
  buildSeo
};
