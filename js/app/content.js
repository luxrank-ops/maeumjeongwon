/* 절로가 콘텐츠 확장(2026-12) — 기도일 달력·찜 목록·무장애 정보·템플스테이 일정·공유 카드·오프라인 팩.
 *
 * 첫 화면 예산(140KB) 밖에 있는 지연 모듈이다. js/lib/loader.js 의 'content' 자산으로
 * 첫 페인트 뒤(SOFT '*')나 기도일·찜 화면에 들어갈 때 받는다.
 *
 * 계약(셸 ↔ 모듈)
 *   MJ_CONTENT_CORE         DOM 을 쓰지 않는 순수 함수 묶음(테스트가 vm 으로 직접 부른다)
 *   MJ_CONTENT_FACTORY(ctx) 셸의 상태·유틸을 받아 화면(view)·후처리(after)·액션을 돌려준다
 *   · 이 모듈의 버튼은 data-cact 를 쓴다 — 셸의 data-act 위임과 섞이지 않는다.
 */
(function (root) {
  'use strict';

  // ---------- 기도일 정의 ----------
  // 문구 기준: 대한불교조계종 관행을 중심으로, 종단마다 다를 수 있는 부분은 '사찰마다 달라요'로 적는다.
  var MONTHLY = [
    { d: 1, key: 'choharu', name: '초하루', short: '초하루', alias: '초하루 법회·신중기도',
      about: '음력 매달 첫날로, 한 달을 시작하며 부처님께 발원하는 날이에요. 많은 사찰이 초하루 법회를 열고, 초하루부터 사흘 동안 신중기도를 올리기도 해요.',
      how: '법회에 참석하거나 집에서 삼귀의와 반야심경을 독송하고, 이번 달의 발원을 한 줄로 적어 보세요.' },
    { d: 8, key: 'yaksa', name: '약사재일', short: '약사', alias: '약사여래 기도',
      about: '약사여래께 몸과 마음의 병이 낫기를 비는 재일이에요. 나와 가족의 건강을 함께 발원하는 경우가 많아요.',
      how: '"나무 약사유리광여래불" 정근이나 약사경 독송으로, 아픈 이를 떠올리며 회복을 빌어 보세요.' },
    { d: 15, key: 'boreum', name: '보름', short: '보름', alias: '미타재일·보름 법회',
      about: '음력 보름은 아미타불께 기도하는 미타재일이에요. 보름 법회를 여는 사찰이 많고, 돌아가신 분의 극락왕생을 함께 발원해요.',
      how: '"나무아미타불" 염불이나 아미타경 독송으로 마음을 고요히 하고, 떠난 이를 위해 회향해 보세요.' },
    { d: 18, key: 'jijang', name: '지장재일', short: '지장', alias: '지장보살 기도',
      about: '지장보살께 돌아가신 분들의 왕생과 고통받는 이들의 구제를 비는 재일이에요. 조상과 영가를 위한 기도가 많이 올려져요.',
      how: '"나무 지장보살" 정근이나 지장경 독송으로 조상과 인연 있는 영가를 위해 기도해 보세요.' },
    { d: 24, key: 'gwaneum', name: '관음재일', short: '관음', alias: '관세음보살 기도',
      about: '자비의 관세음보살께 기도하는 재일이에요. 어려움에서 벗어나기를, 가족이 평안하기를 비는 기도가 많아요.',
      how: '"나무 관세음보살" 정근이나 천수경 독송으로, 지금 마음에 걸린 일을 내려놓고 발원해 보세요.' }
  ];

  // 해마다 한 번 — 음력 날짜. 윤달에는 두 번 지내지 않는다(평달 기준).
  var ANNUAL = [
    { m: 1, d: 1, key: 'seollal', name: '설날 · 정초기도', short: '설날', major: true,
      about: '새해 첫날, 사찰에서는 합동 차례를 올리고 한 해의 평안을 비는 정초기도를 시작해요. 정초기도 기간은 사흘·이레 등 사찰마다 달라요.',
      how: '다니는 사찰의 정초기도 기간을 확인하고, 올해의 발원을 적어 함께 올려 보세요.' },
    { m: 1, d: 15, key: 'dongangeo-end', name: '동안거 해제', short: '해제',
      about: '겨울 석 달(음력 10월 15일~1월 15일) 동안 선방에서 이어 온 안거 수행을 마치는 날이에요. 정월 대보름이기도 해요.',
      how: '수행자들의 정진을 생각하며, 나도 지난 겨울 이어 온 작은 습관 하나를 돌아보세요.' },
    { m: 2, d: 8, key: 'chulga', name: '출가재일', short: '출가', major: true,
      about: '싯다르타 태자가 깨달음을 구하려 왕궁을 떠나 출가한 날이에요. 이날부터 열반재일까지 여드레를 정진 주간으로 삼는 사찰이 많아요.',
      how: '열반재일까지 매일 같은 시간에 108배나 경전 한 편 읽기처럼 작은 정진을 이어 가 보세요.' },
    { m: 2, d: 15, key: 'yeolban', name: '열반재일', short: '열반', major: true,
      about: '부처님께서 열반에 드신 날이에요. 무상(無常)의 가르침을 되새기며 법회를 열어요.',
      how: '정진 주간을 회향하며, 붙잡고 있던 것 하나를 내려놓겠다는 다짐을 적어 보세요.' },
    { m: 4, d: 8, key: 'buddha', name: '부처님오신날', short: '초파일', major: true,
      about: '석가모니 부처님의 탄생을 기리는 불교 최대의 명절이자 법정 공휴일이에요. 봉축 법요식과 연등 달기, 아기 부처님을 씻기는 관불 의식이 열려요.',
      how: '가까운 사찰에서 연등을 달거나 관불에 참여하고, 내 안의 등불을 밝히는 발원을 해 보세요.' },
    { m: 4, d: 15, key: 'haangeo-start', name: '하안거 결제', short: '결제',
      about: '여름 석 달 동안 선방에 들어 수행하는 하안거를 시작하는 날이에요. 7월 15일 백중에 해제해요.',
      how: '석 달 동안 이어 갈 나만의 작은 수행(아침 5분 좌선 등)을 하나 정해 보세요.' },
    { m: 7, d: 15, key: 'baekjung', name: '백중 · 우란분절', short: '백중', major: true,
      about: '하안거를 마치는 해제일이자, 돌아가신 부모와 조상의 왕생을 비는 우란분재를 올리는 날이에요. 49일 전부터 이레마다 재를 올리는 백중기도를 하는 사찰이 많아요.',
      how: '조상과 떠난 이들의 이름을 적어 영가 등을 올리거나, 집에서 그분들을 떠올리며 회향 기도를 해 보세요.' },
    { m: 10, d: 15, key: 'dongangeo-start', name: '동안거 결제', short: '결제',
      about: '겨울 석 달 동안 선방에 들어 수행하는 동안거를 시작하는 날이에요. 이듬해 정월 대보름에 해제해요.',
      how: '겨울 동안 이어 갈 작은 정진을 정하고 달력에 표시해 보세요.' },
    { m: 12, d: 8, key: 'seongdo', name: '성도재일', short: '성도', major: true,
      about: '부처님께서 보리수 아래에서 깨달음을 이루신 날이에요. 전날 밤부터 새벽까지 철야 정진을 하는 사찰이 많아요.',
      how: '조용한 밤에 잠시 앉아 호흡을 세거나, 철야 정진에 참여해 보세요.' }
  ];
  var DONGJI = { key: 'dongji', name: '동지', short: '동지', major: true,
    about: '밤이 가장 긴 절기로, 사찰에서는 동지 법회를 열고 팥죽을 나누며 새해 달력을 건네는 곳이 많아요. 묵은 기운을 보내고 새 기운을 맞는다는 뜻이 전해져요.',
    how: '동지 법회에 들르거나 집에서 팥죽 한 그릇과 함께 한 해를 돌아보는 기도를 해 보세요.' };

  // ---------- 날짜 유틸 (모두 '달력 날짜' — 시간대 영향 없이 UTC 자정으로 센다) ----------
  function parse(iso) { var p = String(iso).split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
  function fmt(ms) { var d = new Date(ms); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); }
  function addDays(iso, n) { return fmt(parse(iso) + n * 86400000); }
  function diffDays(a, b) { return Math.round((parse(b) - parse(a)) / 86400000); }
  var WD = ['일', '월', '화', '수', '목', '금', '토'];
  function weekday(iso) { return WD[new Date(parse(iso)).getUTCDay()]; }

  /* 음력 표(MJ_LUNAR) → 기도일 목록. 같은 날 여러 의미가 겹치면 한 날짜에 모은다(예: 설날 = 초하루).
   * 윤달: 매달 돌아오는 재일은 그 달에도 지낸다(사찰들이 윤달에도 초하루·보름 법회를 연다).
   *       해마다 한 번인 기념일은 평달에만 둔다. */
  function buildPrayerDays(lunar, from, to) {
    var byDate = {};
    function put(date, lunarInfo, item) {
      if (date < from || date > to) return;
      var e = byDate[date] || (byDate[date] = { date: date, lunar: lunarInfo, items: [] });
      if (lunarInfo && !e.lunar) e.lunar = lunarInfo;
      e.items.push(item);
    }
    (lunar.months || []).forEach(function (row) {
      var ly = row[0], lm = row[1], leap = !!row[2], start = row[3], len = row[4];
      if (!leap) {
        ANNUAL.forEach(function (a) {
          if (a.m === lm && a.d <= len) put(addDays(start, a.d - 1), { y: ly, m: lm, d: a.d, leap: false }, item(a, 'annual'));
        });
      }
      MONTHLY.forEach(function (j) {
        if (j.d <= len) put(addDays(start, j.d - 1), { y: ly, m: lm, d: j.d, leap: leap }, item(j, 'monthly'));
      });
    });
    Object.keys(lunar.dongji || {}).forEach(function (y) {
      var date = lunar.dongji[y];
      put(date, lunarOf(lunar, date), item(DONGJI, 'solar'));
    });
    return Object.keys(byDate).sort().map(function (k) {
      var e = byDate[k];
      // 큰 기념일 → 연중 행사 → 매달 재일 순으로 보이게
      var rank = function (it) { return it.major ? 0 : it.kind === 'annual' ? 1 : 2; };
      e.items.sort(function (a, b) { return rank(a) - rank(b); });
      return e;
    });
  }
  function item(def, kind) {
    return { key: def.key, name: def.name, short: def.short || def.name, alias: def.alias || '', about: def.about, how: def.how, major: !!def.major, kind: kind };
  }
  // 양력 → 음력 (표 범위 안에서만)
  function lunarOf(lunar, iso) {
    var rows = lunar.months || [];
    for (var i = rows.length - 1; i >= 0; i--) {
      var r = rows[i];
      if (iso >= r[3]) {
        var d = diffDays(r[3], iso) + 1;
        return d <= r[4] ? { y: r[0], m: r[1], d: d, leap: !!r[2] } : null;
      }
    }
    return null;
  }
  function lunarLabel(l) { return l ? '음력 ' + (l.leap ? '윤' : '') + l.m + '월 ' + l.d + '일' : ''; }
  function solarLabel(iso) { var p = iso.split('-'); return (+p[1]) + '월 ' + (+p[2]) + '일(' + weekday(iso) + ')'; }
  function dday(todayIso, iso) { var n = diffDays(todayIso, iso); return n === 0 ? 'D-DAY' : n > 0 ? 'D-' + n : 'D+' + (-n); }
  function upcoming(days, todayIso, n) { return days.filter(function (e) { return e.date >= todayIso; }).slice(0, n || 8); }

  // ---------- .ics (RFC 5545) ----------
  function icsEscape(s) { return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
  // 한 줄은 75옥텟을 넘지 않게 접는다 — 한글(UTF-8 3바이트)을 글자 중간에서 자르지 않는다
  function fold(line) {
    var out = [], cur = '', bytes = 0;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i], code = line.charCodeAt(i);
      if (code >= 0xD800 && code <= 0xDBFF && i + 1 < line.length) { ch += line[++i]; }
      var b = unescape(encodeURIComponent(ch)).length;
      var limit = out.length ? 74 : 75;      // 이어지는 줄은 앞에 공백 1옥텟
      if (bytes + b > limit) { out.push(cur); cur = ''; bytes = 0; }
      cur += ch; bytes += b;
    }
    out.push(cur);
    return out.join('\r\n ');
  }
  function icsStamp(now) {
    return new Date(now || Date.now()).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  }
  /* events: [{ uid, start:'YYYY-MM-DD', end?:'YYYY-MM-DD'(포함), title, desc, url }] — 모두 종일 일정 */
  function buildIcs(events, opts) {
    opts = opts || {};
    var stamp = icsStamp(opts.now);
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//jeolloga//prayer-days 2026-12//KO', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    if (opts.name) lines.push('X-WR-CALNAME:' + icsEscape(opts.name));
    events.forEach(function (ev) {
      var last = ev.end || ev.start;
      lines.push('BEGIN:VEVENT');
      lines.push('UID:' + ev.uid);
      lines.push('DTSTAMP:' + stamp);
      lines.push('DTSTART;VALUE=DATE:' + ev.start.replace(/-/g, ''));
      lines.push('DTEND;VALUE=DATE:' + addDays(last, 1).replace(/-/g, ''));   // 종일 일정의 DTEND 는 '다음 날'(포함하지 않음)
      lines.push('SUMMARY:' + icsEscape(ev.title));
      if (ev.desc) lines.push('DESCRIPTION:' + icsEscape(ev.desc));
      if (ev.url) lines.push('URL:' + ev.url);
      lines.push('TRANSP:TRANSPARENT');
      lines.push('END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    return lines.map(fold).join('\r\n') + '\r\n';
  }
  function prayerEvent(e) {
    var main = e.items[0];
    var names = e.items.map(function (it) { return it.name; }).join(' · ');
    return {
      uid: 'jeolloga-pray-' + e.date + '-' + main.key + '@maeumjeongwon',
      start: e.date,
      title: names + ' (기도일)',
      desc: lunarLabel(e.lunar) + '\n' + e.items.map(function (it) { return '[' + it.name + '] ' + it.about + '\n기도: ' + it.how; }).join('\n\n') + '\n\n— 절로가 기도일 달력 (사찰마다 법회 일정이 다를 수 있어요)',
      url: 'https://maeumjeongwon.luxrank.workers.dev/#/prayer-days'
    };
  }

  // ---------- 걸음 난이도·무장애 정보 ----------
  /* 스키마(사찰 id → 정보). 확인된 출처가 있는 항목만 채운다. 모르는 값은 null — 화면은 '확인 안 됨'으로 보인다.
   *   level      'easy'(무장애 동선 확인) | 'help'(경사·요철 등 도움 필요 구간 있음) | 'entrance'(출입구까지만 확인)
   *   walk       주차장→법당 도보 거리·시간 (문자열, 출처에 있을 때만)
   *   slope      계단·경사 설명
   *   wheelchair 'yes' | 'partial' | 'no' | null,  wheelchairRent: 대여 여부/대수
   *   toilet     장애인 화장실 설명, parking: 장애인 주차 설명
   *   meal       공양·사찰음식 정보 — 아직 확인된 값 없음(정보 준비 중)
   *   sources    [{ label, url, checked }]
   */
  var KTO = '한국관광공사 열린관광 모두의 여행';
  var ACCESS = {
    bulguksa: {
      level: 'help', walk: null,
      slope: '주출입구에서 대웅전까지 경사로가 있지만, 청운교·백운교 앞에서 대웅전으로 오르는 길은 가파르고 자연석 요철이 심해 도움이 필요해요. 관음전·비로전·나한전은 계단이 많아 휠체어로 오를 수 없어요.',
      wheelchair: 'partial', wheelchairRent: '휠체어 대여 8대(일주문)',
      toilet: '장애인 화장실: 주차장과 경내에 각 1곳', parking: '장애인 주차구역: 주출입구(일주문) 근처',
      meal: null,
      sources: [
        { label: KTO + ' · 불국사', url: 'https://access.visitkorea.or.kr/ms/detail.do?cotId=df5ddf78-0cbf-47df-bf9c-5945933466b9', checked: '2026-12-07' },
        { label: '경주장애인관광도우미센터 · 불국사', url: 'http://jangtour.org/board_information/board_content.asp?board_idx=15', checked: '2026-12-07' }
      ]
    },
    seokguram: {
      level: 'help', walk: null,
      slope: '주차장에서 매표소 진입로까지 경사로가 있으나 도움이 필요해요. 내부 이동은 조사되지 않았어요.',
      wheelchair: 'partial', wheelchairRent: '휠체어 대여 있음',
      toilet: '화장실 있음(장애인용 여부는 출처에 따로 없음)', parking: '석굴암 주차장 장애인 주차 2면',
      meal: null,
      sources: [{ label: KTO + ' · 석굴암', url: 'https://access.visitkorea.or.kr/ms/detail.do?cotId=31cef08c-1da8-4d13-9104-96da117a9ffc', checked: '2026-12-07' }]
    },
    bongeunsa: {
      level: 'easy', walk: null,
      slope: '진입로에 턱이 없고 경사가 완만해요. 경내 단차마다 경사로가 있지만, 길게 이어지는 경사로 일부는 휠체어 혼자 오르기 어려워요.',
      wheelchair: 'yes', wheelchairRent: null,
      toilet: '장애인 화장실 있음(비상벨)', parking: '장애인 주차구역 있음',
      meal: null,
      sources: [
        { label: KTO + ' · 봉은사(서울)', url: 'https://access.visitkorea.or.kr/ms/detail.do?cotId=6edc27cd-8c29-4615-8df7-006a8b4203b7', checked: '2026-12-07' },
        { label: '킨드레디아(서울다누림관광·열린관광 자료, 기준일 2026-03-09)', url: 'https://kindredia.com/travel/place.aspx?id=20740', checked: '2026-12-07' }
      ]
    },
    beopjusa: {
      level: 'easy', walk: null,
      slope: '열린관광지로 조성된 무장애 동선이 있어요: 장애인 주차장(법주사 소형주차장) → 오리숲·세조길 → 경내·대웅전.',
      wheelchair: 'yes', wheelchairRent: '오프로드형 휠체어 보조기기·전동휠체어 급속충전기',
      toilet: '경내에 장애인 등 이용 가능 화장실', parking: '법주사 소형주차장 장애인 주차',
      meal: null,
      sources: [{ label: KTO + ' · 열린관광지 속리산 법주사', url: 'https://access.visitkorea.or.kr/opentour/detail.do?cotId=2444f668-6427-45ca-a632-80c9811f8522', checked: '2026-12-07' }]
    },
    silleuksa: {
      level: 'easy', walk: null,
      slope: '출입구까지 완만한 경사로가 있고, 주 출입구로 휠체어 접근이 가능해요.',
      wheelchair: 'yes', wheelchairRent: null,
      toilet: '화장실 있음', parking: '장애인 주차 2면',
      meal: null,
      sources: [{ label: KTO + ' · 신륵사(여주)', url: 'https://access.visitkorea.or.kr/ms/detail.do?cotId=d1b8eb48-67ca-4ee7-985b-f72c0f54656e', checked: '2026-12-07' }]
    },
    haeinsa: {
      level: 'entrance', walk: null,
      slope: '출입구까지 턱이 없고 주 출입구에 경사로가 있어 휠체어 접근이 가능해요. 경내 이동(장경판전 등)은 출처에 없어 확인되지 않았어요.',
      wheelchair: 'partial', wheelchairRent: null,
      toilet: '화장실 있음', parking: '공용주차장 이용',
      meal: null,
      sources: [{ label: KTO + ' · 해인사(합천)', url: 'https://access.visitkorea.or.kr/ms/detail.do?cotId=411f8908-aead-4ba2-a9bf-a79cedb88daf', checked: '2026-12-07' }]
    }
  };
  var LEVEL = {
    easy: { label: '걷기 쉬움', desc: '무장애 동선이 확인된 곳' },
    help: { label: '도움 필요 구간', desc: '경사·요철이 있어 동행이 있으면 좋아요' },
    entrance: { label: '출입구까지 확인', desc: '경내 이동은 아직 확인되지 않았어요' }
  };
  function easyWalkIds() { return Object.keys(ACCESS); }

  // ---------- 공유 카드 문구(테스트 가능한 부분) ----------
  function wrapText(text, maxChars) {
    var words = String(text || '').split(/\s+/), lines = [], cur = '';
    words.forEach(function (w) {
      if ((cur + ' ' + w).trim().length > maxChars && cur) { lines.push(cur); cur = w; }
      else cur = (cur + ' ' + w).trim();
    });
    if (cur) lines.push(cur);
    return lines;
  }

  var CORE = {
    MONTHLY: MONTHLY, ANNUAL: ANNUAL, DONGJI: DONGJI, ACCESS: ACCESS, LEVEL: LEVEL,
    buildPrayerDays: buildPrayerDays, lunarOf: lunarOf, lunarLabel: lunarLabel, solarLabel: solarLabel,
    dday: dday, upcoming: upcoming, addDays: addDays, diffDays: diffDays, weekday: weekday,
    buildIcs: buildIcs, prayerEvent: prayerEvent, fold: fold, icsEscape: icsEscape,
    easyWalkIds: easyWalkIds, wrapText: wrapText
  };
  root.MJ_CONTENT_CORE = CORE;

  // =====================================================================
  // 화면 모듈 (브라우저 전용)
  // =====================================================================
  var OFFLINE_CACHE = 'mj-offline-v1';
  var APP_URL = 'https://maeumjeongwon.luxrank.workers.dev/';

  function createContent(ctx) {
    var S = ctx.S, save = ctx.save, render = ctx.render, toast = ctx.toast, esc = ctx.esc, ic = ctx.ic;
    var resolveTemple = ctx.resolveTemple, openModal = ctx.openModal, closeModal = ctx.closeModal || function () {};
    var doc = root.document;
    var lunar = root.MJ_LUNAR || { months: [], dongji: {} };
    var range = lunar.range || ['2026-01-01', '2028-12-31'];
    var DAYS = buildPrayerDays(lunar, range[0], range[1]);
    var dayMap = {};
    DAYS.forEach(function (e) { dayMap[e.date] = e; });
    var selected = null;

    if (!Array.isArray(S.wish)) S.wish = [];
    if (!S.prayLog || typeof S.prayLog !== 'object') S.prayLog = {};
    if (!Array.isArray(S.offline)) S.offline = [];

    function today() { return ctx.today(); }
    function clampMonth(ym) {
      var min = range[0].slice(0, 7), max = range[1].slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(ym || '')) ym = today().slice(0, 7);
      return ym < min ? min : ym > max ? max : ym;
    }
    function shiftMonth(ym, n) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + '-' + String(m + 1).padStart(2, '0'); }

    function download(name, text, type) {
      var blob = new Blob([text], { type: type || 'text/calendar;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = doc.createElement('a');
      a.href = url; a.download = name; a.rel = 'noopener';
      doc.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
    }

    // ---------- 기도일 화면 ----------
    function dayCard(e, opts) {
      opts = opts || {};
      var td = today();
      var main = e.items[0];
      var done = !!S.prayLog[e.date];
      return '<article class="card pd-day' + (main.major ? ' is-major' : '') + '" id="pd-' + e.date + '">' +
        '<div class="pd-head"><div><span class="pd-dday' + (e.date === td ? ' is-today' : '') + '">' + dday(td, e.date) + '</span>' +
        '<h3>' + esc(e.items.map(function (it) { return it.name; }).join(' · ')) + '</h3>' +
        '<p class="sub">' + esc(solarLabel(e.date)) + ' · ' + esc(lunarLabel(e.lunar)) + '</p></div></div>' +
        e.items.map(function (it) {
          return '<div class="pd-item"><p>' + esc(it.about) + '</p><p class="pd-how"><b>이렇게 기도해요</b> ' + esc(it.how) + '</p></div>';
        }).join('') +
        '<div class="btn-group pd-actions">' +
        '<button type="button" class="btn ghost small" data-cact="ics-day" data-date="' + e.date + '">' + ic('calendar') + ' 캘린더에 추가</button>' +
        (e.date <= td ? '<button type="button" class="btn ' + (done ? '' : 'ghost ') + 'small" data-cact="pray-log" data-date="' + e.date + '" aria-pressed="' + done + '">' + ic(done ? 'check' : 'lotus') + (done ? ' 기도 기록됨' : ' 오늘 기도했어요') + '</button>' : '') +
        '</div></article>';
    }

    function monthGrid(ym) {
      var y = +ym.slice(0, 4), m = +ym.slice(5, 7);
      var first = ym + '-01';
      var startWd = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
      var len = new Date(Date.UTC(y, m, 0)).getUTCDate();
      var td = today();
      var cells = [];
      for (var i = 0; i < startWd; i++) cells.push('<span class="pd-cell is-empty" aria-hidden="true"></span>');
      for (var d = 1; d <= len; d++) {
        var iso = addDays(first, d - 1);
        var e = dayMap[iso];
        var l = lunarOf(lunar, iso);
        var lab = l && (l.d === 1 || l.d === 15) ? (l.leap ? '윤' : '') + l.m + '.' + l.d : '';
        var cls = 'pd-cell' + (e ? ' has-day' + (e.items[0].major ? ' is-major' : '') : '') + (iso === td ? ' is-today' : '') + (iso === selected ? ' is-sel' : '') + (S.prayLog[iso] ? ' is-done' : '');
        var aria = solarLabel(iso) + (e ? ', ' + e.items.map(function (it) { return it.name; }).join(', ') : '') + (l ? ', ' + lunarLabel(l) : '');
        cells.push(e
          ? '<button type="button" class="' + cls + '" data-cact="pd-pick" data-date="' + iso + '" aria-label="' + esc(aria) + '"><b>' + d + '</b><small>' + esc(e.items[0].short) + '</small></button>'
          : '<span class="' + cls + '" aria-label="' + esc(aria) + '"><b>' + d + '</b>' + (lab ? '<small class="pd-lunar">' + lab + '</small>' : '') + '</span>');
      }
      var min = range[0].slice(0, 7), max = range[1].slice(0, 7);
      return '<section class="card pd-cal" aria-label="' + y + '년 ' + m + '월 기도일 달력">' +
        '<div class="pd-cal-head">' +
        '<a class="btn ghost small pd-nav' + (ym <= min ? ' is-off' : '') + '" href="#/prayer-days/' + shiftMonth(ym, -1) + '" aria-label="이전 달"' + (ym <= min ? ' aria-disabled="true" tabindex="-1"' : '') + '>' + ic('back') + '</a>' +
        '<h2>' + y + '년 ' + m + '월</h2>' +
        '<a class="btn ghost small pd-nav' + (ym >= max ? ' is-off' : '') + '" href="#/prayer-days/' + shiftMonth(ym, 1) + '" aria-label="다음 달"' + (ym >= max ? ' aria-disabled="true" tabindex="-1"' : '') + '>' + ic('chevron') + '</a>' +
        '</div>' +
        '<div class="pd-grid" role="grid">' + WD.map(function (w, i) { return '<span class="pd-wd' + (i === 0 ? ' sun' : i === 6 ? ' sat' : '') + '" aria-hidden="true">' + w + '</span>'; }).join('') + cells.join('') + '</div>' +
        '<p class="sub pd-legend"><span class="pd-dot"></span> 재일 · <span class="pd-dot major"></span> 큰 기념일 · 오늘은 금색 테두리</p>' +
        '</section>';
    }

    function viewPrayerDays(ym) {
      ym = clampMonth(ym);
      var td = today();
      var next = upcoming(DAYS, td, 6);
      var inMonth = DAYS.filter(function (e) { return e.date.slice(0, 7) === ym; });
      var sel = selected && dayMap[selected] ? dayMap[selected] : null;
      var years = ['2026', '2027', '2028'];
      return '<div class="screen-head"><div><span class="section-kicker">' + ic('lotus') + ' 불교 기도일 · 법회 달력</span><h1>기도일</h1>' +
        '<p class="sub">초하루·보름 같은 재일과 부처님오신날 등 큰 기념일을 음력·양력으로 함께 보여 드려요. 법회 시간은 사찰마다 달라요.</p></div></div>' +
        monthGrid(ym) +
        (sel ? '<section class="pd-selected" aria-live="polite">' + dayCard(sel) + '</section>' : '') +
        '<section class="pd-list"><h2>다가오는 기도일</h2>' + (next.length ? next.map(function (e) { return dayCard(e); }).join('') : '<p class="sub">달력 범위(2028년 12월)를 지났어요. 앱 업데이트를 기다려 주세요.</p>') + '</section>' +
        (inMonth.length ? '<section class="card pd-month-list"><h2>' + (+ym.slice(5, 7)) + '월 한눈에</h2><ul>' + inMonth.map(function (e) {
          return '<li><button type="button" data-cact="pd-pick" data-date="' + e.date + '"><b>' + esc(solarLabel(e.date)) + '</b><span>' + esc(e.items.map(function (it) { return it.name; }).join(' · ')) + '</span><small>' + esc(lunarLabel(e.lunar)) + ' · ' + dday(td, e.date) + '</small></button></li>';
        }).join('') + '</ul></section>' : '') +
        '<section class="card pd-export"><h2>' + ic('download') + ' 한 해 기도일을 캘린더에</h2><p class="sub">휴대폰 캘린더(구글·애플·삼성)에 .ics 파일로 한 번에 넣어요.</p>' +
        '<div class="btn-group">' + years.map(function (y) { return '<button type="button" class="btn ghost small" data-cact="ics-year" data-year="' + y + '">' + y + '년 전체</button>'; }).join('') + '</div>' +
        '<p class="sub pd-note">음력 표: 한국천문연구원 음양력 기준 · 동지: 천문연 달력자료. 윤달에는 매달 재일만 표시하고 연중 기념일은 평달에만 둬요.</p></section>';
    }

    // ---------- 찜 목록 ----------
    function isWished(id) { return S.wish.indexOf(id) > -1; }
    function heartBtn(id, big) {
      var on = isWished(id);
      var t = resolveTemple(id);
      return '<button type="button" class="wish-btn' + (on ? ' on' : '') + (big ? ' big' : '') + '" data-cact="wish" data-id="' + esc(id) + '" aria-pressed="' + on + '" aria-label="' + esc((t ? t.name : '사찰') + (on ? ' 찜 해제' : ' 찜하기')) + '">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20.5s-7.5-4.4-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.8-7.5 10.2-7.5 10.2z"/></svg>' +
        (big ? '<span>' + (on ? '찜했어요' : '가고 싶어요') + '</span>' : '') + '</button>';
    }
    function toggleWish(id) {
      if (!resolveTemple(id)) return;
      var i = S.wish.indexOf(id);
      if (i > -1) { S.wish.splice(i, 1); toast('찜 목록에서 뺐어요.'); }
      else { S.wish.push(id); toast('가고 싶은 사찰에 담았어요 ♡ 전체메뉴 › 찜 목록'); }
      save();
      doc.querySelectorAll('[data-cact="wish"][data-id="' + id + '"]').forEach(function (b) {
        var on = isWished(id);
        b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
        var sp = b.querySelector('span'); if (sp) sp.textContent = on ? '찜했어요' : '가고 싶어요';
      });
      if (location.hash.indexOf('#/wishlist') === 0) render();
    }
    function viewWishlist() {
      var list = S.wish.map(resolveTemple).filter(Boolean);
      var offline = S.offline.map(resolveTemple).filter(Boolean);
      var item = function (t, extra) {
        return '<div class="wish-row">' + ctx.templeItem(t, extra || '') + heartBtn(t.id) + '</div>';
      };
      return '<div class="screen-head"><div><span class="section-kicker">' + ic('star') + ' 가고 싶은 사찰</span><h1>찜 목록</h1>' +
        '<p class="sub">사찰 상세의 ♡로 담아 두고, 한 번에 순례 계획으로 보내요. 이 기기에 저장돼요.</p></div></div>' +
        (list.length ? '<section class="card"><div class="tlist">' + list.map(function (t) { return item(t); }).join('') + '</div>' +
          '<div class="btn-group" style="margin-top:12px"><button type="button" class="btn" data-cact="wish-plan">' + ic('calendar') + ' 이 목록으로 계획 짜기</button>' +
          '<button type="button" class="btn ghost" data-cact="wish-clear">목록 비우기</button></div>' +
          (list.length >= 3 ? '<p class="sub" style="margin:8px 0 0">3곳 이상이면 가까운 순서로 동선을 자동 정렬해 드려요.</p>' : '') + '</section>'
          : '<div class="empty">' + ic('star') + '<b>아직 찜한 사찰이 없어요</b><p>사찰 상세에서 ♡ "가고 싶어요"를 누르면 여기에 모여요.</p><a class="btn" style="text-decoration:none" href="#/explore">사찰 둘러보기</a></div>') +
        '<section class="card"><h2>' + ic('download') + ' 오프라인 저장한 사찰</h2>' +
        (offline.length ? '<div class="tlist">' + offline.map(function (t) {
          return '<div class="wish-row">' + ctx.templeItem(t, '오프라인') + '<button type="button" class="btn text small" data-cact="offline-rm" data-id="' + esc(t.id) + '">삭제</button></div>';
        }).join('') + '</div>' : '<p class="sub">산에 가기 전 사찰 상세 › "오프라인 저장"을 누르면 통신이 끊겨도 이야기·안내를 볼 수 있어요.</p>') + '</section>' +
        '<p class="sub"><a href="#/easy-walk">걷기 쉬운 사찰 보기 ›</a></p>';
    }
    function wishToPlan() {
      var ids = S.wish.filter(function (id) { return resolveTemple(id); });
      if (!ids.length) { toast('먼저 사찰을 찜해 주세요.'); return; }
      ctx.withPlanner(function (m) {
        m.state.draftStops = ids.slice();
        m.state.draftForm = {};
        m.state.draftCleared = false;
        location.hash = '#/planner/new';
        if (ids.length >= 3 && typeof m.optimizeDraftOrder === 'function') {
          var ready = root.MJ_NAV_READY ? root.MJ_NAV_READY() : Promise.resolve();
          ready.then(function () { setTimeout(function () { m.optimizeDraftOrder(); }, 0); });
        } else toast('찜한 ' + ids.length + '곳을 새 계획에 담았어요');
      });
    }

    // ---------- 걸음 난이도·무장애 ----------
    var WC = { yes: '휠체어 이동 가능', partial: '일부 구간 가능', no: '휠체어 어려움' };
    function accessCard(id) {
      var a = ACCESS[id];
      var t = resolveTemple(id);
      if (!a) {
        return '<section class="card access-card is-pending" id="accessCard"><span class="section-kicker">' + ic('info') + ' 걸음 난이도 · 무장애</span>' +
          '<p><b>정보 준비 중</b> · 주차장에서 법당까지 거리, 계단·경사, 휠체어, 화장실 정보를 확인하고 있어요.</p>' +
          '<p class="sub">공양·사찰음식 시간도 정보 준비 중이에요.</p>' +
          '<div class="btn-group"><a class="btn ghost small" href="#/board">' + ic('pencil') + ' 다녀온 분, 제보하기</a></div></section>';
      }
      var lv = LEVEL[a.level];
      var row = function (k, v) { return '<div><dt>' + k + '</dt><dd>' + (v ? esc(v) : '<span class="sub">확인 안 됨</span>') + '</dd></div>'; };
      return '<section class="card access-card" id="accessCard"><div class="row between"><span class="section-kicker">' + ic('info') + ' 걸음 난이도 · 무장애</span><span class="access-badge lv-' + a.level + '">' + esc(lv.label) + '</span></div>' +
        '<dl class="access-dl">' +
        row('주차장→법당', a.walk) + row('계단·경사', a.slope) +
        row('휠체어', (a.wheelchair ? WC[a.wheelchair] : '') + (a.wheelchairRent ? ' · ' + a.wheelchairRent : '')) +
        row('화장실', a.toilet) + row('주차', a.parking) +
        row('공양·사찰음식', a.meal || '정보 준비 중') +
        '</dl>' +
        '<p class="sub access-src">출처: ' + a.sources.map(function (s) { return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.label) + '</a> (' + esc(s.checked) + ' 확인)'; }).join(' · ') + '. 현장 상황은 바뀔 수 있으니 방문 전 사찰에 확인해 주세요.</p>' +
        '<div class="btn-group"><a class="btn ghost small" href="#/board">' + ic('pencil') + ' 바뀐 점 제보하기</a></div></section>';
    }
    function viewEasyWalk() {
      var ids = easyWalkIds().filter(function (id) { return resolveTemple(id); });
      var order = { easy: 0, help: 1, entrance: 2 };
      ids.sort(function (a, b) { return order[ACCESS[a].level] - order[ACCESS[b].level]; });
      return '<div class="screen-head"><div><span class="section-kicker">' + ic('info') + ' 부모님과 · 휠체어 · 유아차</span><h1>걷기 쉬운 사찰</h1>' +
        '<p class="sub">공공 무장애 관광정보로 확인된 곳만 보여요(' + ids.length + '곳). 확인되지 않은 사찰은 넣지 않았어요.</p></div></div>' +
        '<section class="card"><div class="tlist">' + ids.map(function (id) {
          var t = resolveTemple(id), a = ACCESS[id];
          return '<div class="wish-row">' + ctx.templeItem(t, LEVEL[a.level].label) + heartBtn(id) + '</div>';
        }).join('') + '</div></section>' +
        '<section class="card"><h2>배지 읽는 법</h2><ul class="access-legend">' + Object.keys(LEVEL).map(function (k) {
          return '<li><span class="access-badge lv-' + k + '">' + LEVEL[k].label + '</span> ' + esc(LEVEL[k].desc) + '</li>';
        }).join('') + '</ul><p class="sub">더 많은 사찰 정보를 모으고 있어요. 다녀오신 곳이 있다면 <a href="#/board">게시판</a>에 알려 주세요.</p></section>';
    }

    // ---------- 템플스테이 일정 .ics ----------
    function openTemplestayIcs(id) {
      var t = resolveTemple(id); if (!t) return;
      var d0 = ctx.today();
      openModal('<div class="sheet ts-sheet"><h2>🎋 템플스테이 일정 저장</h2>' +
        '<p class="sub">가려는 날짜를 직접 고르면 캘린더 파일(.ics)로 저장해요. 공식 일정이 아니라 내 계획이에요. 신청·확정은 공식 예약에서 해 주세요.</p>' +
        '<form id="tsIcsForm" class="ts-form" data-id="' + esc(id) + '">' +
        '<label>시작 날짜<input type="date" name="start" required min="' + d0 + '" value="' + ctx.today() + '"></label>' +
        '<label>일정<select name="nights"><option value="0">당일형(휴식·체험)</option><option value="1" selected>1박 2일</option><option value="2">2박 3일</option><option value="3">3박 4일</option></select></label>' +
        '<label>메모(선택)<input type="text" name="memo" maxlength="80" placeholder="예: 휴식형, 가족 2명"></label>' +
        '<div class="grid2"><button type="button" class="btn ghost" data-act="close">취소</button><button type="submit" class="btn">' + ic('download') + ' .ics로 저장</button></div>' +
        '</form><p class="sub"><a href="https://www.templestay.com/select-temple?search=' + encodeURIComponent(t.name) + '" target="_blank" rel="noopener">공식 예약 바로가기 ↗</a></p></div>');
    }
    function submitTemplestay(form) {
      var t = resolveTemple(form.dataset.id); if (!t) return;
      var start = form.elements.start.value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) { toast('시작 날짜를 골라 주세요.'); return; }
      var nights = Math.max(0, Math.min(6, +form.elements.nights.value || 0));
      var memo = String(form.elements.memo.value || '').slice(0, 80);
      var ics = buildIcs([{
        uid: 'jeolloga-ts-' + t.id + '-' + start + '-' + Date.now() + '@maeumjeongwon',
        start: start, end: addDays(start, nights),
        title: '🎋 ' + t.name + ' 템플스테이' + (nights ? ' (' + nights + '박 ' + (nights + 1) + '일)' : ' (당일)'),
        desc: (memo ? memo + '\n' : '') + t.addr + '\n신청·확정은 templestay.com 공식 예약에서 해 주세요.\n— 절로가에서 저장한 내 계획',
        url: 'https://www.templestay.com/select-temple?search=' + encodeURIComponent(t.name)
      }], { name: '절로가 템플스테이' });
      download('templestay-' + t.id + '-' + start + '.ics', ics);
      closeModal();
      toast('캘린더 파일을 저장했어요. 파일을 열면 일정에 들어가요.');
    }

    // ---------- 공유용 이미지 카드 (1080×1920) ----------
    function drawShareCard(t) {
      var W = 1080, H = 1920;
      var cv = doc.createElement('canvas'); cv.width = W; cv.height = H;
      var g = cv.getContext('2d');
      var verse = ctx.getDailyVerse ? ctx.getDailyVerse() : { text: '', src: '' };
      var visit = (S.visits || []).filter(function (v) { return v.tid === t.id && !v.sample; }).slice(-1)[0];
      var grad = g.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#F6F1E7'); grad.addColorStop(1, '#E9E0CF');
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(107,78,46,.35)'; g.lineWidth = 4; g.strokeRect(60, 60, W - 120, H - 120);
      var sans = '"Gothic A1","Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
      var serif = '"Noto Serif KR","Nanum Myeongjo","AppleMyungjo",serif';
      g.textAlign = 'center'; g.fillStyle = '#6B4E2E';
      g.font = '600 44px ' + sans; g.fillText('절로가 · 사찰 순례', W / 2, 190);
      // 도장
      g.save(); g.translate(W / 2, 560);
      g.fillStyle = visit ? '#B71C1C' : 'rgba(183,28,28,.12)';
      g.beginPath(); g.arc(0, 0, 210, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#B71C1C'; g.lineWidth = 10; g.beginPath(); g.arc(0, 0, 230, 0, Math.PI * 2); g.stroke();
      g.fillStyle = visit ? '#FFFDF9' : '#B71C1C'; g.font = '700 220px ' + serif; g.textBaseline = 'middle';
      g.fillText(t.name.replace(/\(.*\)/, '').trim().charAt(0), 0, 10);
      g.restore(); g.textBaseline = 'alphabetic';
      g.fillStyle = '#1A1A1A'; g.font = '800 120px ' + sans; g.fillText(t.name.replace(/\(.*\)/, '').trim(), W / 2, 960);
      g.fillStyle = '#6E6759'; g.font = '500 46px ' + sans;
      g.fillText((t.hanja ? t.hanja + ' · ' : '') + t.sido + ' ' + t.sgg, W / 2, 1040);
      g.fillStyle = '#8E3B2C'; g.font = '600 44px ' + sans;
      g.fillText(visit ? visit.date.replace(/-/g, '.') + ' 순례 도장' : '· 가고 싶은 절 ·', W / 2, 1120);
      // 오늘의 구절
      g.fillStyle = 'rgba(255,253,249,.75)'; roundRect(g, 120, 1230, W - 240, 420, 36); g.fill();
      g.fillStyle = '#3E3A34'; g.font = '500 52px ' + serif;
      var lines = wrapText('“' + verse.text + '”', 16).slice(0, 4);
      var y0 = 1330 + (4 - lines.length) * 34;
      lines.forEach(function (ln, i) { g.fillText(ln, W / 2, y0 + i * 72); });
      if (verse.src) { g.fillStyle = '#6E6759'; g.font = '500 38px ' + sans; g.fillText('— ' + verse.src, W / 2, y0 + lines.length * 72 + 20); }
      g.fillStyle = '#6B4E2E'; g.font = '600 40px ' + sans; g.fillText('오늘의 한 구절', W / 2, 1210);
      g.fillStyle = '#1A1A1A'; g.font = '700 42px ' + sans; g.fillText('maeumjeongwon.luxrank.workers.dev', W / 2, 1780);
      return cv;
    }
    function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
    var lastCard = null;
    function openShareCard(id) {
      var t = resolveTemple(id); if (!t) return;
      var cv;
      try { cv = drawShareCard(t); } catch (e) { toast('이 브라우저에서는 이미지를 만들 수 없어요.'); return; }
      cv.toBlob(function (blob) {
        if (!blob) { toast('이미지를 만들지 못했어요.'); return; }
        lastCard = { blob: blob, name: 'jeolloga-' + t.id + '.png', title: t.name };
        var url = URL.createObjectURL(blob);
        openModal('<div class="sheet share-sheet"><h2>' + ic('share') + ' 공유 이미지</h2>' +
          '<img class="share-preview" src="' + url + '" alt="' + esc(t.name) + ' 순례 공유 이미지 미리보기 (도장·오늘의 구절·앱 주소)">' +
          '<div class="grid2"><button type="button" class="btn ghost" data-cact="share-save">' + ic('download') + ' 이미지 저장</button><button type="button" class="btn" data-cact="share-send">' + ic('share') + ' 공유하기</button></div></div>');
      }, 'image/png');
    }
    function shareCard() {
      if (!lastCard) return;
      var file;
      try { file = new File([lastCard.blob], lastCard.name, { type: 'image/png' }); } catch (e) { file = null; }
      var nav = root.navigator;
      if (file && nav.canShare && nav.canShare({ files: [file] })) {
        nav.share({ files: [file], title: '절로가 · ' + lastCard.title, text: lastCard.title + ' 순례 — 절로가 ' + APP_URL })
          .catch(function (err) { if (!err || err.name !== 'AbortError') saveCard(); });
      } else { saveCard(); toast('공유를 지원하지 않아 이미지로 저장했어요.'); }
    }
    function saveCard() {
      if (!lastCard) return;
      var url = URL.createObjectURL(lastCard.blob);
      var a = doc.createElement('a'); a.href = url; a.download = lastCard.name; doc.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
    }

    // ---------- 오프라인 사찰 팩 ----------
    function offlineUrls(id) {
      var L = root.MJ_LOADER, urls = ['/', '/index.html', '/manifest.webmanifest'];
      var origin = location.origin;
      doc.querySelectorAll('script[src],link[rel="stylesheet"][href]').forEach(function (el) {
        var u = el.src || el.href;
        if (u && u.indexOf(origin) === 0) urls.push(u.slice(origin.length));
      });
      if (L) {
        var keys = L.needsFor('#/temple/' + id).concat(L.softFor('#/temple/' + id));
        keys.forEach(function (k) {
          var a = L.ASSETS[k]; if (!a) return;
          (a.css || []).concat(a.js || []).forEach(function (src) { urls.push('/' + src.replace(/^\//, '') + '?v=' + L.VERSION); });
        });
      }
      urls.push('/pwa-192x192.png', '/apple-touch-icon.png');
      return urls.filter(function (u, i) { return urls.indexOf(u) === i; });
    }
    function saveOffline(id) {
      var t = resolveTemple(id); if (!t) return Promise.resolve(false);
      if (!('caches' in root)) { toast('이 브라우저는 오프라인 저장을 지원하지 않아요.'); return Promise.resolve(false); }
      var urls = offlineUrls(id);
      return root.caches.open(OFFLINE_CACHE).then(function (cache) {
        return Promise.all(urls.map(function (u) {
          return fetch(u, { cache: 'reload' }).then(function (res) { if (res && res.ok) return cache.put(u, res); }).catch(function () {});
        }));
      }).then(function () {
        if (S.offline.indexOf(id) === -1) S.offline.push(id);
        save(); render();
        toast('「' + t.name + '」을 이 기기에 저장했어요. 통신이 끊겨도 열려요.');
        return true;
      }).catch(function () { toast('저장 공간이 부족하거나 저장하지 못했어요.'); return false; });
    }
    function removeOffline(id) {
      S.offline = S.offline.filter(function (x) { return x !== id; });
      ctx.S.offline = S.offline;
      save();
      if (!S.offline.length && 'caches' in root) root.caches.delete(OFFLINE_CACHE).catch(function () {});
      render();
      toast('오프라인 저장을 지웠어요.');
    }

    // ---------- 화면 후처리 ----------
    function fillHomeCard(view) {
      var el = view.querySelector('#homePrayDay');
      if (!el) return;
      var td = today();
      var e = upcoming(DAYS, td, 1)[0];
      if (!e) return;
      var main = e.items[0];
      el.innerHTML = '<span class="pm-ic" aria-hidden="true">' + ic('lotus') + '</span><span class="pm-copy"><small>다가오는 기도일</small><b>' + esc(main.name) + ' <em>' + dday(td, e.date) + '</em></b><small>' + esc(solarLabel(e.date)) + ' · ' + esc(lunarLabel(e.lunar)) + '</small></span>' + ic('chevron');
      el.setAttribute('aria-label', '다가오는 기도일 ' + main.name + ' ' + dday(td, e.date) + ', 기도일 달력 열기');
    }
    function decorateTemple(view, id) {
      var t = resolveTemple(id); if (!t) return;
      // ♡·공유 버튼 — 사찰 상세 첫 행동 줄 바로 아래
      var host = view.querySelector('.actionbar');
      if (host && !view.querySelector('.ct-extra')) {
        host.insertAdjacentHTML('afterend', '<div class="ct-extra noprint">' + heartBtn(id, true) +
          '<button type="button" class="btn ghost small" data-cact="share-card" data-id="' + esc(id) + '">' + ic('share') + ' 공유 이미지</button></div>');
      }
      if (!view.querySelector('#accessCard')) {
        var anchor = view.querySelector('.templestay-hero');
        if (anchor) anchor.insertAdjacentHTML('beforebegin', accessCard(id));
        else view.insertAdjacentHTML('beforeend', accessCard(id));
      }
      var ts = view.querySelector('.templestay-hero .grid2');
      if (ts && !view.querySelector('[data-cact="ts-ics"]')) {
        ts.insertAdjacentHTML('afterend', '<button type="button" class="btn ghost small ts-ics" data-cact="ts-ics" data-id="' + esc(id) + '">' + ic('calendar') + ' 내 일정 .ics로 저장</button>');
      }
    }
    // 덧붙이기가 실패해도 화면 그리기는 막지 않는다(부가 요소)
    function after(view, r, a) {
      if (!view || typeof view.querySelector !== 'function' || typeof view.insertAdjacentHTML !== 'function') return;
      try {
        if (r === 'home' || !r) fillHomeCard(view);
        if (r === 'temple' && a) decorateTemple(view, a);
      } catch (err) { if (root.console) root.console.warn('[MJ] 콘텐츠 덧붙이기 실패:', err && err.message); }
    }

    // ---------- 이벤트 ----------
    function onClick(e) {
      var el = e.target.closest && e.target.closest('[data-cact]');
      if (!el) return;
      var act = el.dataset.cact, id = el.dataset.id, date = el.dataset.date;
      if (act === 'wish') { e.preventDefault(); toggleWish(id); }
      else if (act === 'wish-plan') wishToPlan();
      else if (act === 'wish-clear') { if (root.confirm('찜 목록을 모두 비울까요?')) { S.wish = []; ctx.S.wish = S.wish; save(); render(); } }
      else if (act === 'pd-pick') {
        selected = date; render();
        setTimeout(function () { var x = doc.getElementById('pd-' + date); if (x && x.scrollIntoView) x.scrollIntoView({ block: 'start', behavior: root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, 30);
      }
      else if (act === 'ics-day') { var d = dayMap[date]; if (d) { download('jeolloga-' + date + '.ics', buildIcs([prayerEvent(d)], { name: '절로가 기도일' })); toast('캘린더 파일을 저장했어요. 파일을 열면 일정에 들어가요.'); } }
      else if (act === 'ics-year') {
        var y = el.dataset.year;
        var evs = DAYS.filter(function (x) { return x.date.slice(0, 4) === y; }).map(prayerEvent);
        download('jeolloga-prayer-days-' + y + '.ics', buildIcs(evs, { name: '절로가 기도일 ' + y }));
        toast(y + '년 기도일 ' + evs.length + '건을 캘린더 파일로 저장했어요.');
      }
      else if (act === 'pray-log') {
        if (S.prayLog[date]) delete S.prayLog[date]; else S.prayLog[date] = 1;
        save(); render();
      }
      else if (act === 'ts-ics') openTemplestayIcs(id);
      else if (act === 'share-card') openShareCard(id);
      else if (act === 'share-send') shareCard();
      else if (act === 'share-save') saveCard();
      else if (act === 'offline-rm') removeOffline(id);
    }
    function onSubmit(e) {
      if (e.target && e.target.id === 'tsIcsForm') { e.preventDefault(); submitTemplestay(e.target); }
    }
    doc.addEventListener('click', onClick);
    doc.addEventListener('submit', onSubmit);

    function view(name, a) {
      if (name === 'prayerDays') return viewPrayerDays(a);
      if (name === 'wishlist') return viewWishlist();
      if (name === 'easyWalk') return viewEasyWalk();
      return '';
    }

    return { view: view, after: after, saveOffline: saveOffline, removeOffline: removeOffline, toggleWish: toggleWish, DAYS: DAYS, core: CORE };
  }

  root.MJ_CONTENT_FACTORY = createContent;
})(typeof window !== 'undefined' ? window : globalThis);
