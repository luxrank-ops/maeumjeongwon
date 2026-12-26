# 전통사찰 해설 확충 초안 (2026-12-26, Arena · gemini-3.8-flash)

> **상태: AI 초안 · 감수 전 (draft PR)** — 프로덕션 앱 데이터(`js/data-temples.js`)에는 아직 반영하지 않았습니다.
> 불교학·문화유산 전문가 감수 후 반영 여부를 정합니다.

## 무엇을 했나

- 앱에는 **큐레이션 사찰 65곳**(`js/data-temples.js`)만 상세 해설(창건·연혁·전설·관람 포인트·팁)이 있고,
  문화체육관광부 「전통사찰 현황」의 **전국 전통사찰 991곳**(`js/data-traditional.js`)은 이름·주소·종단만 있었습니다.
- 991곳 중 큐레이션 65곳과 겹치는 **63곳을 제외한 나머지 928곳 전부**에 대해,
  기존 큐레이션 사찰과 같은 필드 구성의 해설 초안을 생성했습니다.
- 결과: **상세 해설 65/991 → 초안 포함 991/991곳(초안 928곳)**.
  (앱에 실제로 보이는 큐레이션 데이터는 65곳 그대로입니다. 이 PR은 검토용 초안 데이터입니다.)

| 구분 | 수 |
|---|---:|
| 전국 전통사찰 (공식 목록, 2026.6.1.) | 991 |
| 기존 큐레이션(상세 해설) | 65 |
| 큐레이션과 겹쳐 제외한 전통사찰 연번 | 63 |
| 확충 대상 | 928 |
| 확충 초안 생성 | **928 / 928 (누락 0)** |

## 산출물

- `docs/enrichment/temples-2026-12-26.json` — 확충 초안 본문(928곳 + 메타·검증 요약·비용)
- `tools/validate-temple-enrichment.js` — 스키마·중복·금지 패턴 검증기 (단독 실행 가능)
- `server/test/temple-enrichment.test.js` — 초안 데이터 가드 테스트
- 워크스페이스 사본: `downloads/maeumjeongwon-temples-arena-2026-12-26.json`

```bash
node tools/validate-temple-enrichment.js
# 검증 파일: .../docs/enrichment/temples-2026-12-26.json
# 항목 928곳 / 대상 928곳 (누락 0) / 큐레이션 중복제외 63곳
# PASS — 모든 검증을 통과했습니다.
```

## 생성 방식

- **Arena API** `POST https://api.arena.ai/v1/chat/completions` · 모델 **`gemini-3.8-flash`** · `response_format: json_object` · `max_tokens: 10000`
  (API 키는 Vault named secret `ARENA_API_KEY`, 환경변수로만 사용 — 파일·로그·커밋에 값 없음)
- 배치 6곳씩 155배치 + 재시도 포함 **157요청**. 응답의 `usage.cost` 합계 **$1.628** (프로모션 무료 크레딧, 카드·자동충전 없음).
  - prompt 147,771 토큰 · completion 404,580 토큰(그중 reasoning 152,368) · 요청당 약 $0.0104
- **우선순위**: 유명·대중적 사찰 260곳을 먼저, 나머지는 시·도 라운드로빈(지역 균형) 순서.
- 프롬프트 원칙(요약):
  - 공식 필드(이름·시도·시군구·주소·종단)는 그대로 쓰고, 해설만 생성
  - **전화번호·입장료·운영시간·주차요금·교통요금·템플스테이 운영 여부 같은 변동/실물 정보는 생성 금지**
  - 확실하지 않은 창건 연대·인물·문화재·전설은 지어내지 말 것 — 모르면 `창건 연대 미상 (자료 확인 필요)`,
    `['문화체육관광부 지정 전통사찰']`, 타임라인은 공식 등재 사실 1줄, `legend: null`, `confidence: "low"`
  - 전설은 「…라는 이야기가 전해집니다」처럼 전승임을 밝히고 효험·소원 성취를 보장하지 않음
  - `themes`는 기존 키 중 `history·quiet·photo·legend·family·autumn·hike·sea·city` 9종만 사용
    (기도·효험·풍수 테마 `prayer·wish·energy·fengshui` 제외)

## 스키마 (항목 1곳)

기존 `js/data-temples.js` 큐레이션 항목의 필드 이름·형태를 따릅니다. 공식 데이터에 없는 **좌표(lat/lng)는 넣지 않았습니다**(지어내지 않음).

| 필드 | 설명 |
|---|---|
| `no` | 「전통사찰 현황」 연번 (`js/data-traditional.js` r[0]) |
| `id` | `trad-<no>` — `js/app.js` `resolveTemple()` 이 쓰는 임시 id 와 같은 규칙 |
| `name` `sido` `sgg` `addr` `order` | 공식 데이터 그대로 (AI 생성 아님) |
| `hanja` `mountain` | 한자명·산 이름 (모르면 빈 문자열) |
| `founded` | 창건 요약 1문장 (확실한 자료 없으면 `창건 연대 미상 (자료 확인 필요)`) |
| `treasures` | 대표 문화재 1~4개 (모르면 `['문화체육관광부 지정 전통사찰']`) |
| `themes` | 위 9종 중 1~5개 |
| `timeline` | `[연대, 내용]` 1~5쌍 |
| `legend` | `{title, text}` 또는 `null` — 전승임을 밝히는 문장 |
| `tip` | 관람 팁 1~2문장 |
| `viewpoints` | 관람 포인트 0~4개 |
| `meditation` | 명상 한 줄 1문장 (새 필드) |
| `duration` | 대략적 관람 소요 (`약 1시간`, `약 1시간 30분` …) — 정확한 개방시간 아님 |
| `practical` | `parking·fee·hours·transit·templestay` **모두 `"방문 전 확인"` 고정**, `duration` 동일 |
| `verify` | `운영시간·입장료·주차·대중교통·템플스테이 운영 여부는 방문 전 공식 안내로 확인` |
| `confidence` | `high` 389 · `medium` 304 · `low` 235 |

## 검증 결과 (자동)

`tools/validate-temple-enrichment.js` · `server/test/temple-enrichment.test.js`

- JSON 문법·필수 필드·타입: **통과**
- 번호 중복 0 · 큐레이션/공식 목록과의 중복 0 · 공식 필드(이름·주소·종단) 일치 928/928
- 금지된 날조 패턴(전화번호·가격 `숫자+원`/`$`·시각 `00:00`·무료/유료·입장료/주차요금/운영시간/예약): **0건**
- `practical` 고정값 위반 0 · `themes`/`confidence`/`timeline`/`legend` 형식 위반 0
- 커버리지: 대상 928곳 중 누락 0 · 대상 외 0
- `confidence` 분포 high 389 / medium 304 / low 235 · 설화(`legend`) 461편 · `legend: null` 467곳
- `founded` 기본값("창건 연대 미상") 256곳 — 자료가 없는 암자·소규모 사찰은 무리하게 채우지 않음
- 수동 패치 1건: 273 건봉사 `한국전쟁 전화(戰火)→전란` (전화번호로 오독되지 않게 표현만 다듬음)

> 검증기가 막는 것은 "지어낸 운영정보·가격·전화번호"입니다.
> **창건 연대·인물·문화재·전설의 역사적 정확성은 AI 출력이므로 전문가 감수가 필요합니다.** (`confidence` 참고)

## 표본 3곳

- **190 봉선사** (경기 남양주시 · 조계종): `founded` "969년(고려 광종 20) 법인국사 탄문이 운악사로 창건… 1469년 정희왕후가 세조 능침사찰로 중창하며 봉선사라 개칭"
  · `legend` 「봉선사 명칭의 유래」 · `themes` history/photo/family · `confidence` high
- **412 관촉사** (충남 논산시 · 조계종): `treasures` 은진미륵(국보)·석등·배례석 · `legend` 「은진미륵과 바위 전설」 · `meditation` "천년을 버텨온 거대한 석불 앞에서…"
- **684 운주사** (전남 화순군 · 조계종): `legend` 「하룻밤 천불천탑과 와불 설화」 · `viewpoints` 와불·석조불감 · `confidence` high

## 한계와 다음 단계

1. **전문가 감수 전** — 특히 `confidence: medium/low` 539곳의 연혁·문화재·설화는 확인이 필요합니다. 감수자는 `confidence`가 높은 곳부터 보면 됩니다.
2. **앱 반영은 별도 PR** — 이 PR은 데이터 초안만 둡니다. 반영 시:
   - `js/data-temple-enrichment.js`(또는 JSON)로 분리해 `js/lib/loader.js`에서 **사찰 상세 화면에서만 지연 로드**(첫 화면 예산 보호)
   - `resolveTemple()` 의 `isTradOnly` 기본값을 확충 데이터로 덮어쓰기 (좌표는 기존처럼 시·도 중심 근사값 유지)
   - 감수 완료 항목만 `verified: true` 로 표시하거나, 검수 안 된 항목은 `confidence` 배지와 함께 노출
3. **운영정보(개방시간·입장료·주차·교통·템플스테이)** 는 이 작업에서 채우지 않았습니다.
   공식 자료 기반으로 별도 확보(예: 지자체·사찰 공식 안내, 한국불교문화사업단) 후 `practical`·`verify` 를 채우는 단계가 남아 있습니다.
