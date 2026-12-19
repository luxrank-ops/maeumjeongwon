# 제미나이 노트북(NotebookLM) 통합 업그레이드 및 운영 파이프라인

이 문서는 「절로가 — 마음 따라 걷는 사찰 순례」 앱에 **1·2·3단계 노트북 기능**을 통합한 구조와, Google NotebookLM · Google Drive/Docs를 활용한 콘텐츠 확충 파이프라인을 정리한 가이드입니다.

---

## 1. 앱 내부 구현 요약 (1~3단계)

### 1단계: 사경첩 멀티턴 + 다중 소스 RAG · 출처 인용
- **공용 엔진**: `server/ai-notebook.js` (Node `server/ai.js`와 Cloudflare Worker `worker/ai.js`가 공유)
- **통합 코퍼스**: `temples`(큐레이션 사찰 65곳) + `stories`(심화 스토리 9편) + `fengshui`(풍수 대백과 18편) + `prayer`(예절·공식 출처) + `traditional`(전국 전통사찰 991곳) + **옵트인 내 수첩 메모**
- **응답 보강**: `citations`(내부 라우트 또는 검증된 외부 출처 URL), `followUps`(이어 묻기 질문), `needsVerification`(`확인 필요` 배지), 멀티턴 대화 이력(`history`, 최근 6턴)
- **사경첩 UI** (`js/features.js` `AICounsel` + `css/sagye.css`): 범위 토글(`전체 도량` / `이 사찰 집중` / `내 수첩 포함(옵트인)`), 인용 배지, 이어 묻기 칩

### 2단계: 2인 대화형 오디오 브리핑 + 옵트인 개인 노트북 리포트
- **2인 대화 오디오 브리핑 (`POST /api/ai/docent`)**:
  - 가상의 두 화자(`해설가 도윤`, `여행자 서연`)가 창건·문화재·전해지는 이야기·방문 팁을 대화로 안내합니다. (실존 스님 음성 복제 금지 원칙 준수)
  - `Docent.openAudioOverview()`에서 화자별 pitch 구분 재생 및 플러스 미리보기(처음 2턴 무료)를 제공합니다.
- **옵트인 개인 순례 노트북 브리핑 (`POST /api/ai/notebook-report`)**:
  - `js/app/report.js`의 `MJ_REPORT.notebookCard()`는 **기본 미체크 동의 칸**을 통과해야만 선택 기록(사경·수첩·방문)에서 전화번호·이메일·식별번호를 마스킹(`sanitizePII`)한 뒤 종합 회고를 생성합니다.

### 3단계: 사찰 마인드맵 · 3분 FAQ 브리핑 + 자연어 플래너 코디네이터
- **사찰 스터디 (`NotebookStudio.openTempleStudy`)**:
  - 사찰 상세(`#/temple/:id`)의 방문 도구에서 **SVG 구조 마인드맵**(창건·연혁 / 문화재 / 전해지는 이야기 / 방문 준비)과 **방문 전 3분 FAQ**를 제공합니다.
- **자연어 플래너 코디네이터 (`POST /api/ai/plan-intent` + `js/app/planner.js`)**:
  - `#/planner/new` 추천 검색에서 자연어 요청을 `{ region, theme, days, transport, companion }`으로 정규화해 결정론적 동선 엔진(`js/planner-reco.js`)에 연결합니다.

---

## 2. Google NotebookLM × Google Drive/Docs 콘텐츠 확충 워크플로

### ① 전통사찰 991곳 실용정보 보강 (`tools/notebook-export.js`)
```bash
npm run notebook:export -- --out .tmp/notebook-pack
```
1. 생성된 `maeumjeongwon-notebook-corpus.md`와 `traditional-temples-todo.json`을 참고해 권역별 NotebookLM 노트북을 만듭니다.
2. 지자체 문화관광 PDF, 사찰 공식 홈페이지 안내문, 한국민족문화대백과 문서를 소스로 올립니다.
3. 아래 추출 프롬프트로 실용정보를 JSON 표로 뽑아 Google Docs에 저장한 뒤 감수합니다.
   - **프롬프트 예시**: *"업로드한 공식 자료에만 근거해 각 사찰의 개방시간(hours), 입장료(fee), 주차(parking), 대중교통(transit)을 JSON으로 정리해. 자료에 없는 값은 절대 추측하지 말고 `확인 필요`로 적어."*

### ② 심화 스토리 · 경전 해설 팩트체크
- `legend: true`(전해지는 이야기)와 역사적 사실(`legend: false`)을 NotebookLM 소스 인용으로 분리 점검합니다.
- 타인 번역문(CBETA/조계종 표준/동국역경원) 원문 전재를 피하고, 앱 자체 요약·해설과 검증 가능한 출처 URL만 남깁니다.

### ③ Audio Overview 대본 제작
- 검증 완료된 사찰 소스를 NotebookLM Audio Overview로 초안 생성한 뒤, 효험 보장 표현과 사실 오류를 제거하고 `/api/ai/docent` 또는 정적 오디오 대본으로 편입합니다.
