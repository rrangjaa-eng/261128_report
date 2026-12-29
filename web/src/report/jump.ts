// 긴 보고의 항목 바로 가기(휴대폰·태블릿). 종이를 그대로 길게 펴면 월간이 휴대폰 화면 스무 장이 넘어, 고르는 상자 하나를 위에 붙여 둔다.
// 넓은 화면은 보고 옆 칸과 근거 목차가 있어 CSS 가 숨긴다. 인쇄에는 나오지 않는다.
import { esc } from "./format";

export type Heading = [at: string, name: string];
/** 문서의 항목 이름(h2)을 나온 차례대로. name 은 HTML 안 글자 그대로(&amp; 등). */
export const headingsOf = (html: string): Heading[] =>
  [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((m, i) => [String(i), m[1]!.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()]);

export const jumpHtml = (hs: Heading[]): string => hs.length < 3 ? ""
  : `<label class="rp-jump no-print"><span>바로 가기</span><select data-jump><option value="">항목 고르기</option>${hs.map(([at, name]) => `<option value="${esc(at)}">${name}</option>`).join("")}</select></label>`;

/** 고르면 그 항목으로. 숫자는 문서 안 h2 의 차례, 그 밖은 요소 id. 고른 것은 상자에 남긴다(키보드 화살표로 다음 항목에 가게). 다시 누르면 처음으로 돌려 같은 항목도 또 고를 수 있다. */
export function jumped(root: HTMLElement, e: Event): boolean {
  const s = e.target as HTMLSelectElement;
  if (!s.matches?.("[data-jump]")) return false;
  const doc = root.querySelector(".report-doc"), at = s.value;
  if (!at) return true;   // 「항목 고르기」
  const to = /^\d+$/.test(at) ? doc?.querySelectorAll("h2")[+at] : doc?.querySelector(`#${CSS.escape(at)}`);
  s.addEventListener("pointerdown", () => { s.value = ""; }, { once: true });
  to?.scrollIntoView({ block: "start" });
  return true;
}
