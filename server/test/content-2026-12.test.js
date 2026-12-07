'use strict';

// 2026-12 콘텐츠 확장 — 기도일 달력(음력 표), .ics, 찜·무장애·공유·오프라인 팩의 계약 검사.
// 순수 함수는 vm 으로 실제 파일을 실행해 확인하고, 화면 연결은 소스 계약으로 확인한다.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function load() {
  const window = {};
  const ctx = { window, globalThis: window };
  vm.createContext(ctx);
  for (const f of ['js/data-lunar.js', 'js/app/content.js']) vm.runInContext(read(f), ctx, { filename: f });
  return window;
}
const W = load();
const CORE = W.MJ_CONTENT_CORE;
const LUNAR = W.MJ_LUNAR;
const DAYS = CORE.buildPrayerDays(LUNAR, '2026-01-01', '2028-12-31');
const find = key => JSON.parse(JSON.stringify(DAYS.filter(e => e.items.some(it => it.key === key)).map(e => e.date)));

test('1. 음력 표 — 2026-01 ~ 2028-12 를 빈틈없이 덮고 달 길이는 29/30일', () => {
  const rows = LUNAR.months;
  assert.ok(rows[0][3] <= '2026-01-01', '첫 달이 2026-01-01 이전에 시작해야 함');
  const last = rows[rows.length - 1];
  assert.ok(CORE.addDays(last[3], last[4] - 1) >= '2028-12-31', '마지막 달이 2028-12-31 을 덮어야 함');
  for (let i = 0; i < rows.length; i++) {
    assert.ok(rows[i][4] === 29 || rows[i][4] === 30, `달 길이 ${rows[i]}`);
    if (i) assert.equal(CORE.addDays(rows[i - 1][3], rows[i - 1][4]), rows[i][3], `연속성 ${rows[i]}`);
  }
  // 윤달: 2028년 윤5월(KASI)
  assert.ok(rows.some(r => r[0] === 2028 && r[1] === 5 && r[2] === 1), '2028 윤5월');
});

test('2. 검증된 날짜 — 부처님오신날·설날·동지 (공휴일·천문연 자료와 대조)', () => {
  assert.deepEqual(find('buddha'), ['2026-05-24', '2027-05-13', '2028-05-02']);
  assert.deepEqual(find('seollal'), ['2026-02-17', '2027-02-07', '2028-01-27']);
  assert.deepEqual(find('dongji'), ['2026-12-22', '2027-12-22', '2028-12-21']);
  assert.deepEqual(find('baekjung'), ['2026-08-27', '2027-08-16', '2028-09-03']);
  assert.deepEqual(find('seongdo'), ['2026-01-26', '2027-01-15', '2028-01-04'], '음 12/8 (전년 음력 12월 포함)');
});

test('3. 매달 초하루·보름이 있고, 윤달엔 연중 기념일을 두 번 두지 않는다', () => {
  const months = new Set();
  for (const e of DAYS) {
    if (e.items.some(it => it.key === 'choharu')) assert.equal(e.lunar.d, 1);
    if (e.items.some(it => it.key === 'boreum')) assert.equal(e.lunar.d, 15);
    months.add(e.date.slice(0, 7));
  }
  for (let y = 2026; y <= 2028; y++) for (let m = 1; m <= 12; m++) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    assert.ok(months.has(ym), `${ym} 에 기도일이 있어야 함`);
  }
  const choharu = find('choharu'), boreum = find('boreum');
  assert.ok(choharu.length >= 36, '3년간 초하루 36회 이상(윤달 포함)');
  // 2028 윤5월 초하루(2028-06-23)는 재일로 있고, 연중 기념일은 없다
  const leap = DAYS.find(e => e.date === '2028-06-23');
  assert.ok(leap && leap.lunar.leap, '윤5월 초하루 존재');
  assert.ok(leap.items.every(it => it.kind === 'monthly'));
  for (const key of ['buddha', 'baekjung', 'chulga', 'yeolban']) assert.equal(find(key).length, 3, key + ' 해마다 한 번');
});

test('4. 같은 날 겹치면 한 날짜에 모은다 — 설날=초하루, 큰 기념일이 먼저', () => {
  const s = DAYS.find(e => e.date === '2026-02-17');
  assert.equal(s.items[0].key, 'seollal');
  assert.ok(s.items.some(it => it.key === 'choharu'));
  for (const e of DAYS) for (const it of e.items) {
    assert.ok(it.about.length >= 30 && it.how.length >= 15, `${it.name} 설명·기도 방법`);
  }
  assert.equal(CORE.dday('2026-12-07', '2026-12-10'), 'D-3');
  assert.equal(CORE.dday('2026-12-07', '2026-12-07'), 'D-DAY');
  assert.equal(CORE.lunarLabel({ m: 5, d: 1, leap: true }), '음력 윤5월 1일');
  assert.equal(CORE.weekday('2026-05-24'), '일');
});

test('5. .ics — RFC 5545 형식(CRLF, 종일 DTEND=다음 날, 이스케이프, 75옥텟 접기)', () => {
  const e = DAYS.find(x => x.date === '2026-05-24');
  const ics = CORE.buildIcs([CORE.prayerEvent(e)], { name: '절로가 기도일', now: Date.UTC(2026, 11, 7) });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(/\r\nDTSTART;VALUE=DATE:20260524\r\n/.test(ics));
  assert.ok(/\r\nDTEND;VALUE=DATE:20260525\r\n/.test(ics));
  assert.ok(/\r\nDTSTAMP:20261207T000000Z\r\n/.test(ics));
  assert.ok(/\r\nUID:jeolloga-pray-2026-05-24-buddha@maeumjeongwon\r\n/.test(ics));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.ok(!/[^\r]\n/.test(ics), '모든 줄바꿈은 CRLF');
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line, 'utf8') <= 75, '75옥텟 초과: ' + line);
  // 접힌 줄을 펴면 원래 설명이 그대로
  const unfolded = ics.replace(/\r\n /g, '');
  assert.ok(unfolded.includes('SUMMARY:부처님오신날 · 약사재일 (기도일)'));
  assert.equal(CORE.icsEscape('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
  // 여러 날 일정(템플스테이 1박 2일): 끝 날짜 포함 → DTEND 는 그다음 날
  const ts = CORE.buildIcs([{ uid: 'x@y', start: '2027-03-06', end: '2027-03-07', title: '템플스테이' }]);
  assert.ok(ts.includes('DTSTART;VALUE=DATE:20270306') && ts.includes('DTEND;VALUE=DATE:20270308'));
  // 한 해 전체
  const y = DAYS.filter(x => x.date.startsWith('2027'));
  const all = CORE.buildIcs(y.map(CORE.prayerEvent));
  assert.equal((all.match(/BEGIN:VEVENT/g) || []).length, y.length);
  assert.ok(y.length >= 60, '2027년 기도일 60건 이상');
});

test('6. 무장애 정보 — 출처 없는 항목은 없고, 사찰 id 는 실제 데이터에 있다', () => {
  const temples = read('js/data-temples.js');
  const ids = CORE.easyWalkIds();
  assert.ok(ids.length >= 3);
  for (const id of ids) {
    const a = CORE.ACCESS[id];
    assert.ok(temples.includes(`id: '${id}'`), id + ' 사찰 데이터');
    assert.ok(CORE.LEVEL[a.level], id + ' level');
    assert.ok(Array.isArray(a.sources) && a.sources.length, id + ' 출처');
    for (const s of a.sources) { assert.ok(/^https?:\/\//.test(s.url)); assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(s.checked)); }
    assert.equal(a.meal, null, '공양 정보는 확인 전까지 비워 둔다(지어내지 않음)');
  }
  const src = read('js/app/content.js');
  assert.ok(src.includes('정보 준비 중') && src.includes('제보하기'), '미확인 사찰 안내 문구');
});

test('7. 지연 로드 — 새 기능은 첫 화면(index.html)에 없고 loader 의 content 자산으로만 받는다', () => {
  const html = read('index.html');
  for (const f of ['content.js', 'data-lunar.js', 'content.css']) assert.ok(!html.includes(f), f + ' 는 첫 화면에 없어야 함');
  const window = {};
  const ctx = { window, document: { createElement: () => ({}), head: { appendChild() {} } } };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(read('js/lib/loader.js'), ctx);
  const L = ctx.MJ_LOADER;
  assert.deepEqual([...L.ASSETS.content.js], ['js/data-lunar.js', 'js/app/content.js']);
  assert.deepEqual([...L.needsFor('#/prayer-days')], ['content']);
  assert.deepEqual([...L.needsFor('#/prayer-days/2027-05')], ['content']);
  assert.deepEqual([...L.needsFor('#/wishlist')], ['content']);
  assert.ok(L.softFor('#/home').includes('content'), '홈 카드는 첫 페인트 뒤 채운다');
  assert.ok(!L.needsFor('#/home').includes('content'), '홈은 content 를 기다리지 않는다');
  const sw = read('sw.js');
  for (const u of ['/js/app/content.js?v=', '/js/data-lunar.js?v=', '/css/content.css?v=']) assert.ok(sw.includes(u + L.VERSION), u);
  assert.ok(/OFFLINE_PREFIX/.test(sw) && /k\.indexOf\(OFFLINE_PREFIX\) !== 0/.test(sw), '오프라인 팩 캐시는 버전이 바뀌어도 유지');
});

test('8. 셸 연결 — 라우트·홈 카드·전체메뉴·오프라인 저장이 모듈에 이어진다', () => {
  const app = read('js/app.js');
  for (const r of ["case 'prayer-days'", "case 'wishlist'", "case 'easy-walk'"]) assert.ok(app.includes(r), r);
  assert.ok(app.includes('id="homePrayDay"') && app.includes('href="#/prayer-days"'), '홈 기도일 카드');
  assert.ok(app.includes("contentM.after($view, r, a)"), '화면 후처리 훅');
  assert.ok(app.includes('contentM.saveOffline(el.dataset.id)'), '오프라인 저장은 실제 캐시로');
  const src = read('js/app/content.js');
  assert.ok(src.includes('canvas') && src.includes('1080') && src.includes('1920'), '1080×1920 공유 카드');
  assert.ok(src.includes('nav.canShare') && src.includes('saveCard()'), 'Web Share + 저장 대체');
  assert.ok(src.includes('optimizeDraftOrder') && src.includes('draftStops'), '찜 → 계획(동선 정렬 재사용)');
  assert.ok(src.includes("caches.open(OFFLINE_CACHE)"), 'Cache API 오프라인 팩');
  // 새 버튼은 44px 이상
  const css = read('css/content.css');
  assert.ok(/\.wish-btn\{[^}]*min-height:44px/.test(css) && /\.pd-cell\{[^}]*min-height:48px/.test(css));
  assert.ok(css.includes('prefers-reduced-motion:no-preference'));
});
