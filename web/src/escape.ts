// 기존 출력 형식을 유지한다. 큰따옴표로 감싼 속성과 본문에는 작은따옴표를 그대로 쓰는 화면도 있다.
const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const plain = Object.fromEntries(Object.entries(entities).map(([c, e]) => [e, c]));
const entity = (c: string) => entities[c];
export const escapeText = (s: string) => s.replace(/[&<>"]/g, entity);
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, entity);
/** escapeText·escapeHtml 로 바꾼 글을 원래 글자로. */
export const unescapeHtml = (s: string) => s.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => plain[e]!);
export type Plain = string | number | boolean | null | undefined;
export const escapeValue = (v: Plain) => escapeText(String(v ?? ""));
export const escapeHtmlValue = (v: Plain) => escapeHtml(String(v ?? ""));
