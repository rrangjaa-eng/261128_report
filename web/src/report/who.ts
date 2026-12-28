// 보고서의 작성·수신 이름 한 곳: 업무 보고와 대표 보고(주간·월간·연간·팀장), 경영관리 보고, 배당 판단이 같은 값을 쓴다(사용자 카드 2026-12-28 「같은 값 함께 쓰기」).
// 값은 worklog.paper 하나에 저장하고, 고치는 창도 worklog/ui.ts 하나다. 문서에 넣을 때는 esc 한다.
import { escapeHtmlValue as esc } from "../escape";
import type { PaperWho, Worklog } from "../worklog/model";

export type Who = Worklog["paper"];
export const WHO_DEFAULT = { from: "재무 담당", to: "대표이사" } as const;
export const whoText = (w: PaperWho | undefined, k: "from" | "to") => [w?.dept, w?.name, w?.title].map((x) => x?.trim()).filter(Boolean).join(" ") || WHO_DEFAULT[k];
/** 「작성 / 수신」 칸 글. */
export const whoLine = (w: Who) => `${whoText(w?.from, "from")} / ${whoText(w?.to, "to")}`;

/** 결재란(대표 보고·경영관리 보고·배당 판단·팀장 보고가 함께 씀): 칸 이름은 적어 둔 직함만, 없으면 「담당」·「대표이사」(사용자 2026-12-28 「직함만 넣어」). 날짜 칸은 두지 않는다(사용자 2026-12-28).
 *  to 는 받는 사람이 정해진 문서(팀장 보고)만. */
export function signBox(w: Who, to = w?.to?.title?.trim() || "대표이사") {
  return `<table class="approve" aria-label="결재"><tr><th rowspan="2" class="approve-side">결<br>재</th><th>${esc(w?.from?.title?.trim() || "담당")}</th><th>${esc(to)}</th></tr><tr><td></td><td></td></tr></table>`;
}
