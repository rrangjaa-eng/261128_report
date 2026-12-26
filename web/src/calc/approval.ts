// 인트라넷 승인 칸 읽기는 이 파일 한 곳(땜빵 조사 묶음 4, 2026-12-17). 글자 → 뜻 표 하나로 결재 단계와 「처음 보는 승인 글자」 점검이 함께 쓴다.
//   예전엔 결재 단계(projects.ts)와 점검의 알려진 글자 목록(fromCalc.ts)이 따로라, 관리팀 「미승인」은 단계가 「모름」인데 점검엔 안 나왔다.

const s = (v: unknown) => String(v ?? "").trim();

/** 프로젝트 목록 승인 칸(팀장·관리팀·대표이사). 늘 글자가 있다(실제 2026-12-17: 승인완료·미승인). '승인…'만 승인. */
export const isProjectApproved = (v: unknown): boolean => s(v).startsWith("승인");

/** 지급요청 대표(사장님승인) 칸 글자 → 뜻. 표에 없는 글자는 모름. */
const CEO: Record<string, "paid" | "rejected" | "before"> = { 수락완료: "paid", 반려: "rejected", 미승인: "before", "": "before" };
/** 지급요청 관리팀 칸은 대표 승인 전에는 관리팀이 누를 단추 글자를 보인다(사용자 2026-12-04):
 *  「승인」 = 관리팀이 아직 승인 안 함, 「반려」 = 관리팀이 승인함(이제 누를 수 있는 것이 반려). 반려된 요청이 아니다. */
const MGMT: Record<string, "done" | "before"> = { 수락완료: "done", 반려: "done", 승인: "before", "": "before" };

/** 대표 승인이 끝났는지. 끝난 건은 이미 출금된 건이다(사용자 규칙 2026-11-30). */
export const isPaidApproval = (pay: Record<string, unknown>) => CEO[s(pay.사장님승인)] === "paid";
/** 대표가 반려한 요청. 나갈 돈이 아니라 예상 출금에 넣지 않는다(사용자 2026-12-04). */
export const isCeoRejected = (pay: Record<string, unknown>) => CEO[s(pay.사장님승인)] === "rejected";

export type PayStage = "승인 끝남" | "관리팀 승인함" | "관리팀 승인 전" | "모름";
/** 결재 단계를 화면에 적는 말. 인트라넷 칸 글자(단추 글자)를 그대로 보이지 않는다(「반려」 단추가 반려로 읽힘, 2026-12-04). */
export const APPROVAL_TEXT: Record<PayStage, string> = { "승인 끝남": "", "관리팀 승인함": "관리팀 승인함 · 대표 승인 전", "관리팀 승인 전": "관리팀 승인 전", "모름": "승인 항목 글자 미확인" };
/** 지급 요청서 결재 단계. 모르는 글자는 "모름"(oddPayApproval 이 같은 표로 알린다). */
export function payStage(pay: Record<string, unknown>): PayStage {
  if (isPaidApproval(pay)) return "승인 끝남";
  const m = MGMT[s(pay.관리팀승인)];
  return m === "done" ? "관리팀 승인함" : m === "before" ? "관리팀 승인 전" : "모름";
}

/** 대표·관리팀 칸에서 표에 없는 글자들(없으면 빈 배열). 인트라넷이 글자를 바꾸면 모든 요청이 승인 전으로 보이므로 점검이 알린다. */
export function oddPayApproval(pay: Record<string, unknown>): string[] {
  const out: string[] = [];
  if (!(s(pay.사장님승인) in CEO)) out.push(s(pay.사장님승인));
  if (!(s(pay.관리팀승인) in MGMT)) out.push(s(pay.관리팀승인));
  return out;
}
