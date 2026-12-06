# 절로가 — 마음 따라 걷는 사찰 순례 (MVP 프로토타입)

전국 사찰의 기원·역사·전설을 이야기로 읽고, 순례 미션으로 모으고, 여행을 계획하는 사찰 순례·힐링 여행 앱의 정적 SPA 프로토타입입니다. 백엔드 없이 모든 기록은 브라우저 localStorage(`maeumjeongwon.v1`)에 저장됩니다.

## 실행
```bash
cd maeumjeongwon
python3 -m http.server 8642      # 또는: npx serve -l 8642 .
# 브라우저에서 http://localhost:8642  (모바일·태블릿·데스크톱 모두 최적화 — 창을 넓히면 사이드 내비로 재배치)
```
GPS 인증은 브라우저 보안상 `localhost` 또는 HTTPS에서만 동작합니다. 지도 타일(OpenStreetMap)은 인터넷 연결이 필요합니다.

## 배포 (Cloudflare Workers) — 지금의 실사용 주소

실제 서비스는 **`https://maeumjeongwon.luxrank.workers.dev`** (Cloudflare Worker `maeumjeongwon`, 계정 `b95a6c54…`, D1 `maeumjeongwon`). `main` 에 푸시하면 Cloudflare Workers Builds 가 `npm run build` → `npx wrangler deploy` 로 자동 배포합니다.

- **정적 자산**: `npm run build` 가 `seo-out`(사찰·스토리 SEO 페이지, sitemap, robots, 소유확인 파일)을 만들고 `tools/build-worker.js` 가 루트 자산과 합쳐 `dist/` 를 만든다. `wrangler.jsonc` 의 `assets` 가 그 폴더를 올린다(끝 슬래시 없는 `/temple/x` 는 `worker/index.js` 가 `/temple/x/index.html` 로 찾아 준다).
- **API**: `worker/api.js` 가 `server/app.js`(Express)와 같은 경로·같은 응답을 낸다. 회원·게시판 규칙은 `server/auth.js`·`server/board.js` 를 그대로 쓰고, 저장소만 `worker/db.js` 의 D1 어댑터를 거친다(`await` 기반이라 Node 의 `node:sqlite` 테스트와 같은 코드가 돈다).
- **콘텐츠**: Worker 에는 `fs` 가 없어서 `tools/build-worker.js` 가 `server/content/*` 로 뽑은 `worker/generated/content.json` 을 쓴다(커밋하지 않음).
- **DB**: D1 테이블은 첫 DB 접근 때 `worker/db.js` 의 `ensureSchema` 가 만든다(`users`·`sessions`·`posts`·`comments`·`mj_state`·`mj_events`·`mj_ssv`).
- **시크릿**: `SESSION_SECRET`·`ADMIN_PASSWORD`·`REVENUECAT_WEBHOOK_AUTH`(필요 시 `GEMINI_API_KEY`)는 대시보드의 암호화된 Secret 으로만 둔다. 나머지 환경변수는 `wrangler.jsonc` 의 `vars`.
  - `ADMIN_PASSWORD` 는 **기본값이 없다(2026-11-18)**. 설정하지 않으면 관리자 시딩을 하지 않고 관리자 이메일의 로그인을 403 `admin_login_disabled` 로 막는다(관리자 권한도 내려가지 않는다). 값을 넣으면 다음 인증 요청에서 그 값으로 비밀번호가 다시 맞춰지므로, **비밀번호를 바꾸는 일 = Secret 을 새 값으로 다시 넣는 일**이다: `npx wrangler secret put ADMIN_PASSWORD`.
  - `GEMINI_API_KEY` 가 없으면 AI 상담은 큐레이션 폴백으로 답한다. 지금 어느 길로 답하는지는 `GET /api/ai/config` 의 `mode`(`gemini`|`curated`)·`keyConfigured`·`lastCall` 로 확인한다.
- 로컬 확인: `npm run build && npm run dev:worker` (`.dev.vars` 에 로컬 시크릿).

## 보안·색인 운영 메모 (2026-11-18)

- **관리자 비밀번호**: 예전 `server/auth.js`·`server/env.js` 에 있던 기본 비밀번호(`DEFAULT_ADMIN_PASSWORD`)를 없앴다. 공개 저장소에 평문으로 올라가 있던 값이라, 코드에서 지우는 것과 별개로 **운영 Secret 을 새 값으로 회전**해야 실제로 닫힌다(기존 DB 해시는 그대로 남아 있다).
- **유출 값 차단**: 그 값은 저장소에 다시 적지 않고 SHA-256 해시(`COMPROMISED_ADMIN_PW_SHA256`)로만 두고, Secret 이 그 값 그대로면 관리자 모드를 열지 않는다(로그인 403 · 관리자 권한 없음 · 시딩 없음). 새 값으로 바꾸면 그때부터 정상이다. 값이 코드·문서·테스트에 다시 들어가지 않게 하는 가드도 있다.
- **정적 SEO 페이지**: `sitemap.xml` 은 끝 슬래시 주소(`/temple/x/`·`/story/x/`·`/temples/`·`/stories/`)만 쓰고, 각 페이지의 `canonical` 도 같은 주소다. 목록 허브(`/temples/`·`/stories/`)는 모든 페이지 하단에서 링크되어 크롤 경로를 만든다(가드: `server/test/seo-analytics.test.js` 9).
- **없는 경로**: 앱 셸은 그대로 내려주되 **404 + `X-Robots-Tag: noindex`** 로 응답한다(Express·Worker 공통). 200 으로 답하면 검색엔진이 같은 내용의 페이지를 무한히 '소프트 404'로 쌓는다.
- 첫 화면 전송 예산(`npm run budget -- --check`)은 2026-11-14 이후 144KB/140KB 로 이미 초과 상태다(이번 작업과 무관, CI 는 `verify` 없이 `build` 까지만 돈다).

## 배포 (Vercel · 이전 배포)

**GitHub Pages(`luxrank-ops.github.io/maeumjeongwon`)는 정적 미러입니다** — 서버가 없어서 회원가입·게시판·AI 상담이 동작하지 않습니다. 그래서 `index.html` 이 그 주소로 들어온 방문자를 서버가 있는 실제 배포로 즉시 보냅니다(해시 유지). 2026-11-14 이전까지의 실사용 주소는 `https://maeumjeongwon.vercel.app` 이었고, 지금도 그 주소로 열립니다.

Vercel 의 Express 빌드는 `server.js` 가 **실제로 참조하는 파일만** 함수 번들에 넣습니다. 그래서 `express.static()` 이 내려주는 `css/`·`vendor/`·`sw.js`·`manifest.webmanifest` 는 `vercel.json` 의 `functions["server.js"].includeFiles` 에 적어 주지 않으면 운영에서 404(정확히는 SPA 되돌림 HTML)가 됩니다 — 스타일이 사라지고 서비스워커·PWA 아이콘이 죽는 원인입니다. `includeFiles` 는 문자열 글롭 하나여야 하고, `builds` 는 쓰지 않습니다(zero-config 빌드가 꺼집니다). 없는 자산은 `index.html` 대신 404 + `no-cache` 로 응답합니다. 가드: `server/test/delivery.test.js` 7·8

## 검증·GitHub 동기화

- GitHub Actions의 `.github/workflows/ci.yml`은 `main` 푸시와 `main` 대상 Pull Request에서 Node.js 22로 `npm ci`, `npm test`, 콘텐츠·사찰 데이터 검사, API 스모크 테스트, SEO 정적 페이지 빌드를 실행합니다. 이 워크플로우는 읽기 전용 권한만 사용하며 배포 자격 증명은 필요하지 않습니다.
- 로컬에서 전체 검증: `npm run verify` (단위/통합 테스트 → 스토리·전설·풍수 콘텐츠 검사 → 큐레이션/전통사찰 991건·API 스모크 검사 → **첫 화면 전송 예산** → `npm run build`). 개별 명령은 `npm test`, `npm run test:content`, `npm run test:temples`, `npm run budget`, `npm run build`입니다.
- `npm run budget` — 첫 화면이 실제로 받는 파일과 화면별 지연 자산을 gzip 으로 재서 표로 보여줍니다. 목록은 손으로 적지 않고 `index.html` 과 `js/lib/loader.js` 표에서 읽습니다. `npm run budget -- --check` 는 첫 화면 gzip 이 140KB 를 넘으면 실패합니다(그래서 `verify` 에 포함).
- 선택적 GitHub 푸시 도구: 실제 PAT는 저장소 루트의 무시된 `.env.local`에 `GITHUB_REPO`, `GITHUB_BRANCH`(기본 `main`), `GITHUB_TOKEN`으로 설정하고 `npm run push`를 실행합니다. 커밋 메시지는 `node tools/git-push.js "원하는 커밋 메시지"`처럼 지정할 수 있습니다. 토큰을 채팅·커밋 메시지에 붙여 넣지 마세요.
- 푸시 도구는 토큰을 Git 원격 URL이나 `.git/config`에 저장하지 않고, Git 네트워크 명령의 일회성 Authorization 설정으로만 전달합니다. `.git`이 없으면 초기화하고 원격 브랜치를 가져와 작업 파일을 보존한 채 기준 인덱스를 복구합니다. 원격 변경은 리베이스하며 충돌 시 푸시하지 않고 중단합니다. `.env`·`.env.local`이 추적되거나 무시되지 않은 경우에도 안전을 위해 중단합니다.
- PAT는 대상 저장소만 허용하는 Fine-grained token으로 만들고, `Contents: Read and write` 권한만 부여하는 방식을 권장합니다. `.env.local`은 Git 추적 대상이 아닙니다 (`.env.example`만 빈 템플릿으로 추적).

## 구성
- `index.html` — 앱 셸, 하단 탭(홈/탐색/지도/순례/수첩)·본문 바로가기 링크, 큰글씨 토글
  - 2026-10: 탭·버튼·제목의 이모지를 **24px SVG 아이콘 스프라이트 38종**(`<symbol id="i-…">`)으로 교체 — JS의 `ic(name)`이 `<use>`로 참조한다. 기분·날씨·계절처럼 '내용인 이모지'는 그대로 남긴다. `theme-color`를 manifest·SEO와 같은 값(2026-11 사경첩에서 `#FAF7F2`)으로 통일(앱이 열리는 순간 상태바 색 점프 제거)
  - 2026-10: 첫 화면 직접 로드를 **6개(loader·data-temples·planner-reco·config·analytics·app.js)**로 줄이고 `preload` 힌트 2개 + 준비 중 화면(`.boot-splash`)을 넣었다. `features.js`도 모든 라우트에서 첫 렌더 뒤 소프트 로드하며, 지도·전통사찰·기도·풍수·스토리 데이터는 필요한 화면에서 받는다
  - 넓은 화면(≥1120px) 좌측 레일에만 보이는 보조 메뉴(계획·상점, `.tabbar a.rail-only`) — 모바일 하단 탭은 5칸 유지
- `css/style.css` — 따뜻한 한지 톤 **모바일 우선 반응형 시스템**(브레이크포인트 560·760·1120·1440·1760 + 가로모드·초소형 폰), `body.big` 큰 글씨·간편 모드
  - 2026-10: **화면별 구성 배치 최적화** — `#app` 을 CSS 그리드(top/body/nav)로 재구성. 모바일·태블릿은 하단 스티키 탭바(고정 position 아님 → 주소창·키보드에 안 흔들림), **≥1120px 은 좌측 사이드 내비 + 900px 본문 열**, **≥1440px 은 카드를 2열 대시보드로 재배치**(`main[data-flow=cards]` 화면만). 열 개수는 `auto-fill·minmax` 가 남는 폭에서 계산(사찰 목록·배지·도감·기분 칩·요금제)
  - 같은 작업: `svh`+`vh` 폴백과 `env(safe-area-inset-*)`(`@supports` 폴백)로 노치·홈인디케이터·주소창 대응, 터치 타깃 44px·입력 `font-size:max(16px,1em)`(iOS 포커스 확대 방지), 모달은 모바일 하단 시트→태블릿 이상 중앙 대화상자(배경 스크롤 잠금·`Esc`·`overscroll-behavior`), 지도는 `resize/orientationchange/visualViewport` 디바운스 `invalidateSize()`, 큰 글씨 모드는 `--fs-base` 를 교체해 모든 화면 폭에서 배율이 함께 동작
  - 2026-10: **⑮ 디자인 시스템 v3** — 색 3+1+1(종이·먹·소나무 / 점토는 도장·기도 / 골드는 완성만), `--font-ui`·`--font-display` 토큰(없는 웹폰트 이름 폐지, 한글 자간 -.011em, 본문 줄높이 1.6, 최소 13px급), 여백·모서리·그림자 2종·`--ring`·`--ease/--dur-*` 단일 세트. 버튼 3단계(`.btn`/`.ghost`·`.soft`/`.text`), 세그먼트 컨트롤 `.seg`, 목록 행의 각진 도장(印), 시트 그랩 핸들·닫기, 빈 상태 `.empty`·스켈레톤 `.skel`, `entering` 클래스가 붙은 라우트 전환에서만 진입 애니메이션. 진입·hover lift·카드 안 카드·영문 마이크레이블 폐지
  - 2026-11: **모바일 조작 규칙 적용** — 1차 행동 터치 타깃 44 → **48px**(상단 칩은 44px + 히트 슬롭), 본문 기준 15 → **16px**, 모든 텍스트필드에 **Clear(×)**(`enhanceFields` 가 그린 뒤 한 번에 붙인다), 옵션 **5개 이하면 펼치고 7개 이상만 드롭다운**(`.choices`: 수첩 날씨·여행 기간·이동 수단·글 종류), 수량은 **스텝퍼**(`.stepper`: 함께 가는 사람 1~20명), 제출 중 `aria-busy` 스피너·행 누름 피드백, 저조도에서 깨지던 인라인 색(계획 패널·흰 박스·염주 SVG 글자) 정리, 대비 미달 2곳(placeholder 2.89:1 · 골드 배지 4.40:1) 수정. 예산 초과분은 **추천 엔진을 지연 자산으로** 옮겨 회수(첫 화면 141.5 → **136.4KB**/140KB)
  - 2026-11: **사경첩(寫經帖) — 주사 한 색** — 종이 `#FAF7F2` · 글 `#1A1A1A` · 강조 **주사 `#B71C1C` 하나**(점토는 도장, 먹금은 '이루었다'에만). 팔레트 두 블록만 갈아 끼웠고 컴포넌트는 시맨틱 토큰을 그대로 부른다. AI 상담은 **사경첩**: 32px 주사 격자 위에 질문 하나가 '한 장(第 一 問)', 답은 **붓글씨 타이핑**(축소 설정이면 즉시 완성), 전송은 **72px 인장**(시트 하단 고정 + `--safe-b`). `#/report` 위에 **마음 사경** 블록(1~2장 격려 / 3장부터 마음 온도 꺾은선 · `#불안 3회` 낱말 · PDF). 가입은 **이메일+비밀번호 두 칸**(닉네임은 서버가 이메일 앞부분으로). **로딩 스플래시는 없앴다**(실기기에서 몇 초씩 붙잡고 있었다) — `#boot` 인라인 카드는 `hidden` 으로 시작하고, 첫 화면을 6초 안에 못 그렸을 때만 실패 화면으로 열린다(네트워크 점검 · 새로고침 · 캐시 초기화 · 게스트로 보기). 그 사이 '준비 중'은 본문 안의 가벼운 스켈레톤(`.boot-splash`)이 맡는다. 예산은 격자·리포트를 **지연 자산 `sagye`**(`css/sagye.css` + `js/app/report.js`)로 옮겨 회수 — 138.9KB/140KB
  - 상세: `docs/responsive-layout.md` · `docs/design-refresh.md` · `docs/mobile-ux-guidelines.md` · `docs/design-sagyeong.md` · 가드: `server/test/responsive-layout.test.js` · `server/test/mobile-ux.test.js` · `server/test/design-sagyeong.test.js`
  - 2026-11: **화면 ID · 회복 정책** — `main` 에 `data-screen`/`data-motion` 을 남겨 기획서의 이름을 DOM 에 그대로 둔다(SCR-MAIN-001 Fade 400ms · SCR-AUTH-002 Slide Left 300ms · SCR-REP-003 Staggered Lift 250ms, `prefers-reduced-motion` 이면 끔). 요청받은 회복 정책을 화면으로 옮겼다 — ① 상담 응답 유실은 **같은 장에서 3회**(300ms×i) 재시도하고, 실패하면 유실 지점에 "…(정원의 연결이 흐려져 잠시 후 이어집니다)"와 **[다시 이어 쓰기]** 를 남긴다 ② 빈 입력은 **테두리 주사색 2회 점멸** + 포커스 유지(`.is-alert`·`aria-invalid`) ③ 사경 시트 CSS 유실은 `applyFallbackTheme()` 인라인 번들이 받는다(`data-fallback-theme`) ④ 인증 **8초 타임아웃·5xx** 면 시트 하단에 **[인터넷 없이 게스트로 임시 입장]**(`html[data-guest]` + `maeumjeongwon.guest.v1`) ⑤ 리포트는 N<3 이면 **차트를 만들지 않고** 🌱 마음 씨앗 카드, 기록이 깨졌으면 대시보드 대신 **[기록 새로고침]**(상담 기록만 초기화 — 순례·수첩은 그대로). 상담 기록 계산(낱말·마음 온도·주간 감정선)은 지연 모듈 `js/app/report.js` 로 옮겨 앱 셸은 저장소 문(`window.MJ_STORE`)만 연다 — 첫 화면 **139.8KB/140KB**. 브라우저에서 `#/report?demo=A`(씨앗) · `?demo=B`(차트)로 두 상태를 바로 볼 수 있다
  - 2026-11: **모션 · 질감 (2026~2027 모바일 디자인)** — ① **스크롤 주도형**: 스크롤을 내리면 상단 바가 4px 로 줄고 부제가 접히며 배경이 74% 투명 + `blur(20px)` **리퀴드 글래스** 한 줄로 바뀐다(`body.scrolled`, 기존 스크롤 감시 재사용). 리포트 꺾은선은 **CSS 뷰 타임라인**(`animation-timeline:view()`, JS 0바이트)으로 화면에 들어올 때 붓이 지나가듯 그려지고, 지원하지 않는 브라우저는 완성된 차트를 본다 ② **가변 컴포넌트**: 마음 리포트가 3장=벤토 두 칸 → **6장부터 숫자 타일 3개**(쌓인 장·평균 불안·고요했던 날)로 넓어지고 560px 이상 2열, 사경 답을 기다리는 자리에는 **구절·실천·사찰 세 줄 파형 스켈레톤**(`aria-hidden`) ③ **마이크로 인터랙션**: 인장을 누르면 `.9 → .88 → 1.05 → 1` 반동 + 8ms 진동, 모든 버튼 눌림 `scale(.97)` ④ **엄지 존**: 하단 시트·48dp·Clear(✕)는 그대로 두고 가로 칩 줄에 **마스크**만 보강 ⑤ **안티 퍼펙트 질감**: `#FFFFFF` 대신 한지 + **32px 눈금**(낮 3.2% · 저조도 4%), 시스템 라벨은 고딕·콘텐츠 제목·구절은 **명조**로 두 목소리 분리. 새 모션은 전부 **지연 자산**(`sagye.css`·`report.js`·`features.js`)에 두고 첫 화면 증가분은 사문 압축으로 상계 — **138.7KB/140KB**
  - 상세: `docs/responsive-layout.md` · `docs/design-refresh.md` · `docs/mobile-ux-guidelines.md` · `docs/design-sagyeong.md` · `docs/routing-resilience-spec.md` · `docs/design-2026-motion.md` · 가드: `server/test/responsive-layout.test.js` · `server/test/mobile-ux.test.js` · `server/test/design-sagyeong.test.js` · `server/test/recovery-report.test.js` · `server/test/design-2026-motion.test.js`
  - 2026-11: **단청 대시보드 (첨부 시안 풍 리디자인)** — 청회색 바탕 · 흰 카드 · **남색 굵은 고딕** · 두툼한 남색 테두리로 바꾸고, 홈을 대시보드처럼 재배치했다: 흐르는 **오늘의 안내** 띠(+ → 게시판) · **연속/도장 숫자 배지** · 노란 **내 단골 사찰 빠른 실행 바**(이야기·길찾기·지도·계획·호흡·염주) · 큰 기능 타일(**여행 계획·사찰 수첩**) · 펼치는 **마음 도구함** · **영남/호남/수도권/충청 권역 띠**(펼치면 사찰 목록) · 노란 **사찰 도감** 카드 · 떠 있는 **마음 상담** 버튼. 탭 아이콘은 단청 빛깔. 팔레트만 갈아 끼워 다른 화면도 같은 톤으로 따라오고, 저조도는 남색 밤 팔레트. 첫 화면 **138.4KB/140KB**. 상세: `docs/design-dancheong.md` · 가드: `server/test/design-dancheong.test.js`
  - 2026-11: **한지 에디토리얼 + 잉크 블랙·골드** — 사용자가 고른 시안 A(낮)/B(저조도)를 반영한 팔레트 리프레시. 낮: 한지 `#FAF7F2` 바탕·먹 `#1A1A1A` 글자·**주사 `#B71C1C` 하나**(주 행동·인장), 제목·워드마크는 **명조 800**으로 되돌리고 시스템 라벨만 고딕. 두툼한 남색 대시보드 테두리를 **먹 헤어라인(1px)**으로, 타일·권역 띠는 먹 짙은 단으로 차분하게. 저조도: **잉크 블랙 `#0E1116` + 금박**(CTA `#C9A961`, 완성·성취 순간에만). 상태바·스플래시·부트 카드·완주 인증(오프라인 복구 번들 포함)을 함께 동기화, 자산 버전 `20261125ed1`·서비스워커 `maeumjeongwon-v21`. 화면 구조·기능은 그대로, 시안은 `design-mockups/`(커밋 제외). 첫 화면 gzip **145.7KB/140KB**(+0.1KB, 예산 초과는 2026-11-14 이후의 사전 상태)
  - 2026-11: **기본 테마를 방향 B(잉크 블랙 + 골드)로** — 요청: "디자인을 방향 B로". 앱은 이제 잉크 블랙 배경·금박 CTA로 열리고, 사용자가 직접 **낮 모드**(한지 에디토리얼)를 고른 경우에만 항상 그 값을 따른다. 상단 토글·`maeumjeongwon.theme.v1`·상태바·스플래시·부트 인라인을 B 기본으로 동기화. 자산 버전 `20261126ed2` · 서비스워커 `maeumjeongwon-v22`. 낮 모드 팔레트와 토글 전환은 그대로 유지
- `js/lib/loader.js` — **지연 자산 표**와 로더: 라우트 → 필요한 데이터·지도(`ASSETS`·`NEEDS`), 첫 화면을 막지 않는 자산(`SOFT`). 라우터와 서비스워커가 같은 표를 본다. 가드: `server/test/app-runtime.test.js`
  - 2026-10: **회원가입 화면이 열리지 않던 문제 수정** — 회원 모듈(`js/app/community.js`)이 늦거나 실패해도 가입·로그인 화면은 셸(`js/app.js`)이 직접 그린다(제출 처리는 원래 셸 담당). 로더는 스크립트를 받은 뒤 **모듈이 실제로 등록됐는지** 확인하고, 아니면 `?bust=` 로 캐시를 우회해 한 번 더 받는다. 서비스워커는 JS/CSS 를 **네트워크 우선**으로 바꾸고 `Content-Type` 이 맞는 응답만 캐시한다(오류 페이지가 스크립트로 캐시되던 경로 차단). 정리: `docs/architecture.md` 6절
  - 2026-10: `js/data-traditional.js` 가 내려주는 이름(`TRADITIONAL_TEMPLES`)과 셸이 읽던 이름(`TRADITIONAL_TEMPLATES`)이 달라 전통사찰 991곳 목록이 비어 있던 문제도 함께 고쳤다(둘 다 인정)
- `js/app.js` — **앱 셸**: 해시 라우터, 마음 처방전, 탐색, 상세, GPS/데모 체크인, 미션·배지, 염주(108), 등급, 도감, 순례 지도, 사찰 수첩, 풍수 대백과(`#/fengshui`), 지연 데이터 채우기(`hydrateLazyData`)
  - 2026-10 화면 배치도 디자인 리뷰에 맞춰 다시 정했다 — 홈은 `오늘 인사 → 마음 처방전(주 행동) → 리추얼 → 내 순례(결과) → 지금 가기 좋은 곳(가로 스냅 레일) → 여행 계획 → 쉬는 도구 → 읽을거리·상점` 순으로, 등급·염주 히어로를 1등석에서 내리고 상점·플러스 배너는 한 장으로 합쳤다. 사찰 상세는 `방문 준비` 카드 바로 뒤에 `방문 인증`·`길찾기` 하단 고정 행동판을 두고 나머지 7개 도구는 리스트로 위계화, 데모 체크인은 리스트 아래로 이동. 탭 선택은 `aria-current="page"`로 알린다
  - 2026-10-16 현장 중심 리프레시 — 브랜드를 **절로가 — 마음 따라 걷는 사찰 순례**로 통일하고, 첫 실행에서 예시 방문 기록을 자동 생성하지 않는다. 마음 추천 뒤에만 선택 온보딩·분석 동의를 보여 준다. 사찰 상세 상단에는 주소·개방시간·입장료·주차·대중교통을 모은 `방문 준비` 카드와 `도착 후 방문 인증`·`길찾기` 행동판을 배치했다. `나의 순례`에는 방문·수첩 타임라인, 지도에는 필터 연동 목록 보기와 전국 축척 마커 군집화를 추가했다.
  - 2026-10: 단일 파일 2,768줄에서 앱 셸 2,315줄로 줄였다. 계획 화면은 `js/app/planner.js`, 지도 UI는 `js/app/map.js`로 분리하고 `js/lib/loader.js`가 해당 화면에서 불러온다. 무거운 데이터도 라우트에 맞춰 지연 로드한다. 첫 화면 전송량 699KB→407.2KB(원본)·208KB→128.9KB(gzip, 140KB 예산 통과, 11.1KB 여유)
  - 구조·배치 설계와 측정값: `docs/architecture.md`
  - 2026-10: **전국 명당 사찰 풍수 대백과** 화면 신규 — 권역별(수도권·강원/충청/영남/호남) 명당 사찰 18편의 형국·핵심 기운·풍수 해설, 목적별 맞춤 사찰 매트릭스(6종), 사찰 방문법 3가지. 사찰 상세 '풍수 이야기'에서 형국·핵심 기운 요약과 함께 연결
- `js/app/planner.js` — **사찰 여행 계획(Trip Planner)** 화면 모듈: 추천 코스 템플릿·준비물 체크리스트·새 계획 짜기(경유 사찰 구성·동선 정렬·거리/소요시간)·조건별 추천 코스. 셸이 상태·유틸을 넘겨 주는 `MJ_PLANNER_FACTORY(ctx)` 형태라 계획 화면에서만 로드된다(58KB, gzip 17.7KB)
- `js/app/map.js` — 지도 전용 화면 모듈: 필터 연동 사찰 목록, 전국 축척 마커 클러스터, 지도 줌에 따른 개별 마커 전환. 지도·순례 라우트에서만 로드된다(4.1KB, gzip 1.9KB)
  - 사찰 여행 계획 `#/planner` — 추천 코스 템플릿(사찰 테마별 필터 · 단풍·산행·바다·명상·설화·도심·기도·기운 좋은 곳)·준비물 체크리스트, `#/planner/new` 새 계획 짜기(경유 사찰 구성·동선 자동 정렬·거리/소요시간 추정)
  - 2026-10: `#/planner/new` 에 **🔎 추천 계획 검색** 추가 — 지역·테마를 고르고 **✨ 추천 계획 받기**를 누르면 기간·이동 수단·동행 스타일까지 반영한 순례 코스(사찰·동선·추천 이유·시간대별 일정표)를 만들어 준다. '📥 이 코스로 계획 채우기'로 사찰·제목·일정표를 한 번에 채우고, '🔄 다른 코스 추천'은 앞서 보여 준 코스를 피해 새 코스를 만든다. 같은 상자의 **🔍 검색** 버튼은 사찰명·지역으로 전통사찰 991곳까지 찾아 몇 곳이 걸렸는지 알려 준다
  - 2026-10: **기도·기운 좋은 곳** 추천 테마에 영남·서울·남해 코스 추가. 기도 효험을 점수화하지 않고, 기도 전통·산행 안전·여행 실용정보를 구분
  - 2026-10: 동행 스타일(COMPANION_OPTS)에 **'기도효험 좋은 곳'** 추가, 추천 코스 **'영남 영험 소원성지 1박 2일 기도 순례'**(팔공산 갓바위 → 경산 불굴사·홍주암 → 청도 운문사 사리암) 템플릿 신규 등록
  - 2026-10: 새 계획 짜기 화면에 **🧹 초기화 버튼**(상단·저장 버튼 옆) 추가 — 확인 후 경유 사찰·제목·날짜·기간·이동 수단·동행·메모를 한 번에 비움. 지울 내용이 없으면 버튼이 비활성화되고, 저장된 여행 계획·수첩 기록에는 영향을 주지 않음. 작성 중 입력값은 사찰을 추가·삭제해도 유지되며, 계획을 저장하면 다음 새 계획은 빈 계획표로 시작
- `js/planner-reco.js` — 사찰 여행 추천 계획 엔진(DOM 없이 동작하는 순수 계산 모듈): 조건 점수·동선(최근접 + 2-opt)·기간별 사찰 수·추천 이유·시간대별 일정표 생성. 가드: `server/test/planner-reco.test.js`
- `js/data-temples.js` — 상세 사찰 65곳 (좌표·종단·창건·문화재·연혁·전설·관람 포인트·풍수 이야기·확인 필요 항목)
  - 2026-10: 공개된 풍수 해설 자료를 참고해 풍수 이야기가 전해지는 암자·사찰 13곳 추가, 기존 12곳 보강 (풍수 해석은 개인의 견해·전해지는 이야기, 효험 보장 아님)
  - 2026-10: 풍수 대백과 수록 사찰 4곳 추가(양평 용문사·계룡산 갑사·신원사·선운사, 좌표 근사값은 verify로 표기)
- `js/data-fengshui.js` — 전국 명당 사찰 풍수 대백과 데이터(2026-10): 권역별 형국·핵심 기운·풍수 해설 18편, 목적별 맞춤 사찰 매트릭스, 사찰 방문법. 공개된 현장 답사·해설 자료를 앱 문체로 요약·재구성했으며 **영상 링크·색인은 넣지 않음** (효험 보장 아님, 감수 전)
- `js/data-stories.js` — 심화 스토리 9편 (2026-10: 신규 4편 — 통도사 1·해인사 2·불국사 2·송광사 2, 기존 송광사 1편 사실 수정)
- `js/data-prayer.js` — 기도처·기운 좋은 사찰 조사(2026-10): 기도 안내(기도 대상·전승·방법·출처), 사찰별 테마, 공통 기도 예절, 탐색 화면의 추천 기준·한계 문구(`PRAYER_CRITERIA`·`PRAYER_LIMITATIONS`). 신규 테마 '🕯️ 기도·기운 좋은 곳' 추가
- `docs/prayer-theme-method.md` — 기도·기운 테마 추천 기준과 자료 수집 원칙: 기도 전통·자료 성격·여행 안전을 구분하고 영험함을 점수화하지 않으며, 외부 영상은 앱에 연결하지 않음
- `docs/fengshui-atlas.md` — 풍수 대백과 정리 원칙: 공개 답사·해설 요약·재구성, 영상 링크 미연결, 효험 비보장, 목적별 매트릭스·방문법의 성격
- `js/data-traditional.js` — 첨부 PDF「전통사찰 현황」(2026.6.1.) 991곳 전체 목록
- `vendor/` — Leaflet 1.9.4
- `docs/monetization.md` — 콘텐츠 전용 유료화 설계 v2(경쟁 분석·가격·페이월 지도·제작 로드맵·1년 매출 시나리오·법적 리스크)
- `docs/paid-success-playbook.md` — 유료·상업 성공 플레이북(2026-10): 성공 유료앱 10개 해부, 2026 실측 벤치마크, 전환·리텐션·유입·수익 구조 추가 제안 15개(우선순위·공수·근거), 90일 실행 로드맵, KPI 대시보드
- `docs/scripture-content.md` — 불경(경전) 콘텐츠 검토(2026-10): 시장 근거, 유형별 품질 분석, 저작권·번역·음원 조건, 무료 미끼 + 유료 상품 설계, 로드맵
- `docs/architecture.md` — **앱 구조와 배치**: 계층 지도, 라우트→자산 표, 첫 화면 로딩 예산(측정), 셸/모듈 경계를 정한 근거, 홈 카드 위계·내비게이션 배치, 서버 캐시 정책, 가드 테스트 지도
- `docs/design-refresh.md` — **디자인 리뷰 & 리프레시(2026-10)**: 13가지 관찰 → 7원칙 → 셸·타이포·홈 정보구조·사찰 상세 행동판·컴포넌트 변경과 근거, 검증(테스트·전송 예산), 의도적으로 미룬 다음 라운드
- `docs/responsive-layout.md` — 화면(모바일·태블릿·웹)별 구성 배치 설계: 브레이크포인트 표, 셸 그리드 구조, 유동 타이포·여백 토큰, 지도·모달·SEO 페이지 대응, 알려진 한계
- `docs/mobile-ux-guidelines.md` — **모바일 조작 규칙 적용(2026-11)**: 가이드 15항목 × 이 앱의 진단표, 48dp 손끝(보이는 크기 vs 닿는 크기), Clear(×) 일괄 적용, 5/7개 옵션 경계, 스텝퍼, 저조도 인라인 색 버그 3곳, 예산 회수(추천 엔진 지연 로드), 실DOM 확인과 실기기 확인 항목
- `docs/design-sagyeong.md` — **사경첩 · 주사 한 색 적용(2026-11)**: 시안 6항목 × 적용 전/후 진단표, 팔레트를 하나로 줄인 근거와 실측 대비, 격자·붓글씨·인장 구현 규칙, 부트 카드(인라인 CSS, 실패 시에만)와 가입 2칸, 리포트 상태1/상태2 기준(3장)과 마음 온도 계산, 예산 회수(사경 자산 지연 로드 142.8 → 138.9KB), 실DOM 검증과 실기기 확인 항목
- `tools/payload-budget.js` — 전송 예산 측정: 첫 화면 파일 목록은 `index.html` 에서, 지연 자산은 `js/lib/loader.js` 의 `ASSETS` 에서 읽어 gzip 크기와 라우트별 추가 전송량을 계산. `npm run budget [-- --check]`
- `tools/_dep-audit.js` — 구조 감사 도구: `node tools/_dep-audit.js js/app.js` 로 섹션별 줄 범위와 밖에서 참조하는 심볼(결합도)을 센다. 모듈 경계를 정할 때 사용(`docs/architecture.md` 4절)
- `tools/content-smoke.js` — 스토리·전설·풍수·기도 콘텐츠 정합성 검사, `tools/temple-smoke.js` — 큐레이션·전통사찰 991건 및 API 스모크 검사. `tools/test-content.js`·`tools/test-plus.js`·`tools/smoke-test.js`는 Playwright 브라우저 테스트/스크린샷용, `tools/geocode.py`는 좌표 조회 스크립트

## 데이터 원칙
- 유튜브 등 외부 영상은 앱에 연결하지 않음 — 사찰 상세·추천 코스의 영상 링크·색인과 수집 도구는 2026-10 제거
- 전설은 모두 「전해지는 이야기」로 표기, 효험 보장 문구 없음
- 모르는 실용정보(주차·입장료·개방시간·교통·소요시간)는 「확인 필요」로 표기
- 출시 전 불교학·문화유산 전문가 감수 필요

## 절로가 플러스 (유료화 프런트엔드 데모)
- 상단 `✨ 플러스` → 요금제(월 4,900원 / 연 39,000원, 7일 무료 체험), 무료 vs 플러스 비교, 자동 갱신·해지 고지
- 수익은 앱 안의 원작 콘텐츠로만: `#/store` 콘텐츠 상점(1회 결제 데모), `#/story/haeinsa-1` 심화 스토리(첫 장 무료), 보상형 광고 데모, `#/report` 나의 순례 리포트, `#/mind` 마음 처방전 심화(오락)
- **실제 결제 없음.** 체험·플러스 상태는 `localStorage['maeumjeongwon.v1'].plus`에 저장되는 데모 토글
- 소프트 페이월: 전설 2편째·풍수 2항목째부터, 테마 순례 코스 일정표, 🎧 오디오(기기 음성 데모), ⬇ 오프라인 저장, 계절 한정 스탬프
- 무료 유지: 탐색·지도·GPS 인증·스탬프·염주·도감·수첩·기도 안내/예절/출처

## 운영 메모 (2026-12)

- **AI 상담 모드**: Worker 시크릿 `GEMINI_API_KEY` 가 없으면 상담·오디오 브리핑·노트북 리포트·자연어 계획은 준비된 안내(`mode: 'curated'`)로 답하고, 화면에 "지금은 AI 연결 전이라…" 배지(`.ai-fallback-note`)를 띄운다. 키는 `npx wrangler secret put GEMINI_API_KEY` 로 넣는다.
- **AdMob 광고 단위**: `wrangler.jsonc` 의 `ADMOB_AD_UNIT_IDS` 첫 값 `ca-app-pub-3940256099942544/…` 는 Google **테스트** ID다. 실제 출시 전 AdMob 콘솔에서 만든 보상형 광고 단위 ID 로 바꿔야 수익이 잡힌다(테스트 ID 로는 수익이 없다).
- **저장소 홈페이지**: GitHub 저장소 설정의 Website 가 아직 옛 vercel.app 주소다. 실제 서비스 주소는 `https://maeumjeongwon.luxrank.workers.dev`.
- **디자인**: 2026-12 리프레시는 `docs/design-2026-12.md`.
