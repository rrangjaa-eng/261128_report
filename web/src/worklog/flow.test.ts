import { describe, expect, it } from "vitest";
import { emptyWorklog, type Worklog } from "./model";
import { ledgerFrom } from "./ledger";
import { dayFlow, flowHtml } from "./flow";

const t = "2099-01-01T00:00:00Z"; // 테스트용 가상 자료
describe("하루 흐름(테스트 자료)", () => {
  const row = (no: string, ins: string, ex = "0") => ({ da_date: "20990305", no_acct: no, dt_insert: ins, nm_yuh: "일반전표", no_exter2: ex });
  const lg = ledgerFrom([row("1", "2099-03-05T09:05:00"), row("2", "2099-03-05T09:40:00", "86"), row("3", "2099-03-05T14:10:00", "88"), row("4", "2099-03-06T09:00:00")] as never);
  const wl: Worklog = { ...emptyWorklog(),
    todos: [{ id: "a", title: "부가세 자료 정리", createdAt: "2099-03-05T01:30:00Z", updatedAt: t, doneOn: "2099-03-05", doneAt: "2099-03-05T06:00:00Z", entryId: "ea" }],
    entries: [{ id: "ea", kind: "정기", date: "2099-03-05", area: "회계·마감", text: "부가세 자료 정리", qty: [], caseId: null, createdAt: "2099-03-05T06:00:00Z", updatedAt: t },
      { id: "eb", kind: "이슈", date: "2099-03-05", area: "자금·출납", text: "중복 지급 확인", qty: [], caseId: null, createdAt: "2099-03-07T01:00:00Z", updatedAt: t }],
    events: [{ id: "x", type: "이체 파일", at: "2099-03-05T02:00:00Z", date: "2099-03-05", label: "대량이체 파일 작성" } as never] };
  it("시간순, 전표는 시간대로 묶음, 완료로 생긴 일지는 한 번만, 나중에 적은 일지는 시각 없음", () => {
    const f = dayFlow(wl, lg, "2099-03-05");
    expect(f.items.map((x) => [x.time, x.kind])).toEqual([["09:05", "전표"], ["10:30", "할 일 등록"], ["11:00", "사이트"], ["14:10", "전표"], ["15:00", "할 일 완료"]]);
    expect(f.items[0]!.text).toContain("장부 전표 2건 입력(09:05~09:40) · 전자세금계산서 1 · 직접 입력 1");
    expect(f.later).toEqual(["중복 지급 확인"]);
    expect([f.vouchers, f.done, f.first, f.last]).toEqual([3, 1, "09:05", "15:00"]);
  });
  it("결재 양식 문서로 인쇄", () => {
    const h = flowHtml(wl, lg, "2099-03-05", "2099-03-07");
    expect(h).toContain("일일 업무 흐름");
    expect(h).toContain("대상 일자");
    expect(h).toContain("2099. 3. 5. (목)");
    expect(h).toContain("통화·회의·확인만 한 일은 들어가지 않습니다");
  });
});
