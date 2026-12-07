#!/usr/bin/env python3
"""기도일 달력용 음력 표 생성기 — js/data-lunar.js 를 만든다.

사용법: pip install korean-lunar-calendar && python3 tools/gen-lunar.py
- korean-lunar-calendar(한국천문연구원 KASI 음양력 기준 표를 담은 라이브러리)로
  음력 각 달 초하루의 양력 날짜와 그 달의 길이(29/30일), 윤달 여부를 뽑는다.
- 재일·기념일 날짜는 앱(js/app/content.js)이 이 표에서 '초하루 + (n-1)일'로 계산한다.
- 동지는 절기(태양 황경 270°)라 음력 표로 구할 수 없다 — 아래 DONGJI 는 KASI 달력자료 값을 옮긴 것.
"""
import datetime, json, os
from korean_lunar_calendar import KoreanLunarCalendar as K

START, END = '2025-12-01', '2029-01-31'   # 2026-01 ~ 2028-12 양력 범위를 덮는다
DONGJI = {'2026': '2026-12-22', '2027': '2027-12-22', '2028': '2028-12-21'}

def months():
    out = []
    for y in range(2025, 2030):
        for m in range(1, 13):
            for leap in (False, True):
                c = K()
                if not c.setLunarDate(y, m, 1, leap):
                    continue
                s = c.SolarIsoFormat()
                back = K(); back.setSolarDate(*map(int, s.split('-')))
                if back.isIntercalation != leap or back.lunarMonth != m:
                    continue
                out.append([y, m, 1 if leap else 0, s])
    out.sort(key=lambda r: r[3])
    rows = []
    for i, r in enumerate(out[:-1]):
        n = (datetime.date.fromisoformat(out[i + 1][3]) - datetime.date.fromisoformat(r[3])).days
        if START <= r[3] <= END:
            rows.append(r + [n])
    return rows

rows = months()
body = ',\n    '.join(json.dumps(r, ensure_ascii=False) for r in rows)
js = f"""/* 절로가 기도일 달력 — 음력 표 (자동 생성: python3 tools/gen-lunar.py, 손으로 고치지 않는다)
 * 각 행: [음력 연, 음력 월, 윤달(1/0), 그 달 초하루의 양력 날짜, 그 달 길이(일)]
 * 출처: korean-lunar-calendar (한국천문연구원 음양력 기준). 동지: 한국천문연구원 달력자료.
 */
(function (root) {{
  'use strict';
  root.MJ_LUNAR = {{
    range: ['2026-01-01', '2028-12-31'],
    months: [
    {body}
    ],
    dongji: {json.dumps(DONGJI)}
  }};
}})(typeof window !== 'undefined' ? window : globalThis);
"""
open(os.path.join(os.path.dirname(__file__), '..', 'js', 'data-lunar.js'), 'w').write(js)
print(len(rows), 'months')
