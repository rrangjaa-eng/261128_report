// 찾기 규칙 한 곳: 띄어 쓴 낱말이 모두 들어 있으면 찾는다(순서·대소문자는 가리지 않음). 찾기 칸은 모두 이것을 쓴다(oneSource.standard.test).
export const findWords = (q: string): string[] => q.toLowerCase().split(/\s+/).filter(Boolean);
/** text 에 찾는 말의 낱말이 모두 있나. 빈 말이면 true. 줄이 많으면 낱말을 한 번만 나눠 넘긴다. */
export const hasWords = (text: string, q: string | readonly string[]): boolean => {
  const low = text.toLowerCase();
  let first = "";
  return (typeof q === "string" ? findWords(q) : q).every((w) => low.includes(w) || (FIRST_ONLY.test(w) && (first ||= firstSounds(low)).includes(w)));
};
/** 첫소리로만 친 말(「ㅈㄱ」)은 글자마다의 첫소리와 견준다(2026-12-29). */
const FIRST_ONLY = /^[ㄱ-ㅎ]+$/, FIRST = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
export const firstSounds = (t: string): string => t.replace(/[가-힣]/g, (c) => FIRST[Math.floor((c.charCodeAt(0) - 0xac00) / 588)]!);
