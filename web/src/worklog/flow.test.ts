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
    entries: [{ id: "ea", kind: "정기", date: "2099-03-05", area: "회계·증빙", text: "부가세 자료 정리", qty: [], caseId: null, createdAt: "2099-03-05T06:00:00Z", updatedAt: t },
      { id: "eb", kind: "이슈", date: "2099-03-05", area: "자금·지급", text: "중복 지급 확인", qty: [], caseId: null, createdAt: "2099-03-07T01:00:00Z", updatedAt: t }],
    events: [{ id: "x", type: "이체 파일", at: "2099-03-05T02:00:00Z", date: "2099-03-05", label: "대량이체 파일 작성" } as never] };
  it("시간순, 전표는 시간대로 묶음, 완료로 생긴 일지는 한 번만, 나중에 적은 일지는 시각 없음", () => {
    const f = dayFlow(wl, lg, "2099-03-05");
    expect(f.items.map((x) => [x.time, x.kind])).toEqual([["09:05", "전표"], ["10:30", "할 일 등록"], ["11:00", "처리"], ["14:10", "전표"], ["15:00", "할 일 완료"]]);
    expect(f.items[0]!.text).toContain("장부 전표 2건 입력(09:05~09:40) · 전자세금계산서 1 · 직접 입력 1");
    expect(f.later).toEqual(["중복 지급 확인"]);
    expect([f.vouchers, f.done, f.first, f.last]).toEqual([3, 1, "09:05", "15:00"]);
  });
  it("업무 보고와 같은 문서 머리로 인쇄", () => {
    const h = flowHtml(wl, lg, "2099-03-05", "2099-03-07");
    expect(h).toContain("일일 업무 흐름");
    expect(h).toContain("대상 일자");
    expect(h).toContain("2099. 3. 5.(목)");
    expect(h).toContain("통화·회의·확인만 한 일은 들어가지 않습니다");
  });
});

describe("하루 흐름 전표별 목록(테스트 자료)", () => {
  const ln = (no: string, ins: string, side: "차변" | "대변", acct: string, amt: number, trade = "") =>
    ({ da_date: "20990304", no_acct: no, dt_insert: ins, nm_yuh: "일반전표", no_exter2: "86", nm_gubun_bungae: side, nm_acctit: acct, nm_trade: trade, mn_bungae1: side === "차변" ? amt : 0, mn_bungae2: side === "대변" ? amt : 0 });
  const lg = ledgerFrom([ln("7", "2099-03-05T09:20:00", "차변", "외주비", 1000000, "가나상사"), ln("7", "2099-03-05T09:20:00", "차변", "부가세대급금", 100000, "가나상사"), ln("7", "2099-03-05T09:20:00", "대변", "미지급금", 1100000, "가나상사"),
    ln("3", "2099-03-05T09:05:00", "차변", "소모품비", 50000, "다라마트"), ln("3", "2099-03-05T09:05:00", "대변", "미지급금", 50000)] as never);
  it("시간 줄에 전표별 목록(입력 시각순, 전표일자·번호·계정·거래처·차변 합계)", () => {
    const f = dayFlow(emptyWorklog(), lg, "2099-03-05");
    expect(f.items).toHaveLength(1);
    expect(f.items[0]!.list!.map((v) => [v.time, v.key, v.fact?.account, v.fact?.trade, v.fact?.amount])).toEqual([
      ["09:05", "20990304-00003", "소모품비", "다라마트", 50000], ["09:20", "20990304-00007", "외주비", "가나상사", 1100000]]);
    const h = flowHtml(emptyWorklog(), lg, "2099-03-05", "2099-03-05");
    expect(h).toContain(`<details class="wl-vlist no-print"><summary>전표 2건 보기</summary>`);
    expect(h).toContain("3. 4. 7번");
    expect(h).toContain(">1,100,000</td>");
  });
});
