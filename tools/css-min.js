'use strict';

/* 배포용 CSS 다듬기 — 주석과 줄 앞 공백만 걷어 낸다.
 *
 * 왜: css/style.css 는 '왜 이렇게 했는지'를 한국어 주석으로 길게 남겨 두는 파일이다(설계 근거가 코드 옆에 있어야 한다).
 * 그 주석이 gzip 기준 첫 화면 전송량의 약 9KB 를 차지했다. 원본은 그대로 두고, 배포 묶음(dist/)에 복사할 때만 걷어 낸다.
 * tools/payload-budget.js 도 같은 함수를 거친 크기로 잰다 — 예산은 '사용자가 실제로 받는 바이트'다.
 *
 * 안전 원칙: 문자열("…", '…') 안의 '/*' 는 건드리지 않는다. 선택자·값은 한 글자도 바꾸지 않는다
 * (공백을 줄이는 건 줄 앞 들여쓰기와 빈 줄뿐 — 값 안의 공백 의미가 바뀔 일이 없다).
 */
function minifyCss(src) {
  const text = String(src);
  let out = '';
  let i = 0;
  let quote = '';
  while (i < text.length) {
    const ch = text[i];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < text.length) { out += text[i + 1]; i += 2; continue; }
      if (ch === quote) quote = '';
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; out += ch; i++; continue; }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .join('\n') + '\n';
}

module.exports = { minifyCss };
