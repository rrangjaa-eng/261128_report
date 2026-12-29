// 결산할 해가 오늘의 해가 아닐 때(1~5월에 보는 작년 결산) 「올해」「작년」을 연도로 바꾸는 한 곳(문제 분석 1-8, 2026-12-29).
// 결산 화면 글은 결산할 해를 「올해」로 부른다. 그대로 두면 2027년 1월에 2026년 결산을 「올해」라고 읽힌다.
const PARTICLE: Record<string, string> = { 로: "으로", 가: "이", 는: "은", 를: "을", 와: "과" };
/** y = 글 속의 「올해」가 뜻하는 해. 조사도 「년」에 맞춘다. */
export const yearWords = (t: string, y: number): string => t
  .replace(new RegExp(`${y} 올해`, "g"), `${y}년`)
  .replace(/올해([로가는를와](?![가-힣]))?/g, (_, p?: string) => `${y}년${p ? PARTICLE[p] : ""}`)
  .replace(/재작년/g, `${y - 2}년`).replace(/작년/g, `${y - 1}년`).replace(/내년/g, `${y + 1}년`);
/** 장부에서 옮긴 이름·적요는 글자 그대로 두어야 한다: 바뀔 말 사이에 보이지 않는 글자(U+2060)를 넣어 yearWords 가 지나치게 한다. HTML·글 어디서나 쓴다. */
// 화면·인쇄 글을 내보내기 직전에 plain 으로 뺀다(찾기·복사에 걸리지 않게).
export const asIs = (t: string): string => t.replace(/(올)(해)|(작|내)(년)/g, (_, a, b, c, d) => `${a ?? c}\u2060${b ?? d}`);
/** asIs 가 넣은 보이지 않는 글자를 뺀다. 다 그린 글에 마지막으로 한 번(그 뒤에 yearWords 를 다시 거치지 않게). */
export const plain = (t: string): string => t.replace(/\u2060/g, "");
/** 결산할 해가 오늘의 해면 그대로, 아니면 연도로 바꾼 완성된 글(화면·인쇄 공용). */
export const finalWords = (m: { st: { year: number }; todayYear: number }, html: string): string => plain(m.st.year === m.todayYear ? html : yearWords(html, m.st.year));
