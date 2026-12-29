export { str } from "../../../server/str.mjs";
/** 이름 뒤 조사: 받침이 있으면 a(이·을·과), 없으면 b(가·를·와). 한글이 아니면 a. */
export const josa = (s: string, a: string, b: string): string => { const c = s.trim().charCodeAt(s.trim().length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 === 0 ? b : a; };
/** 이름 뒤 「으로·로」: ㄹ 받침과 받침 없는 글자 뒤에는 「로」. */
export const josaRo = (s: string): string => { const c = s.trim().charCodeAt(s.trim().length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 === 8 ? "로" : josa(s, "으로", "로"); };
