import { describe, expect, it } from "vitest";
import { emptyWorklog, addLedgerEdit, type Worklog } from "./model";
import { dayFlow } from "./flow";
import { ledgerEditsOf, ledgerFrom } from "./ledger";
import { dayVouchersHtml, dayVouchersSheet, voucherList } from "./voucherPart";

// 테스트용 가상 자료(실제 금액·이름 아님). 사용자 2026-12-28 「하루 흐름은 없애」 → 하루 흐름에만 있던 전표 내역은 일일 업무 보고 아래 본인 화면으로.
const ln = (no: string, ins: string, side: "차변" | "대변", acct: string, amt: number, trade = "") =>
  ({ da_date: "20990304", no_acct: no, dt_insert: ins, nm_yuh: "일반전표", no_exter2: "86", nm_gubun_bungae: side, cd_acctit: acct, nm_acctit: acct, nm_trade: trade, mn_bungae1: side === "차변" ? amt : 0, mn_bungae2: side === "대변" ? amt : 0 });
const rows = [ln("7", "2099-03-05T09:20:00", "차변", "외주비", 1000000, "가나상사"), ln("7", "2099-03-05T09:20:00", "차변", "부가세대급금", 100000, "가나상사"), ln("7", "2099-03-05T09:20:00", "대변", "미지급금", 1100000, "가나상사"),
  ln("3", "2099-03-05T09:05:00", "차변", "소모품비", 50000, "다라마트"), ln("3", "2099-03-05T09:05:00", "대변", "미지급금", 50000),
  ln("9", "2099-03-06T09:05:00", "차변", "여비교통비", 70000), ln("9", "2099-03-06T09:05:00", "대변", "미지급금", 70000)];
const lg = ledgerFrom(rows as never);
const D = "2099-03-05", AT = "2099-03-05T02:07:00Z";   // 서울 11:07
const text = (h: string) => h.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
const edited: Worklog = addLedgerEdit(emptyWorklog(), ledgerEditsOf(rows as never, rows.filter((r) => r.no_acct !== "3").map((r) => (r.no_acct === "7" ? { ...r, cd_trade: "T9", nm_trade: "마바상사" } : r)) as never, AT)!);

describe("일일 업무 보고 아래 전표 내역(본인 화면)", () => {
  it("그날 입력한 전표를 입력 시각 차례로, 다른 날 입력한 것은 뺀다", () => {
    const s = text(dayVouchersHtml(emptyWorklog(), lg, D));
    expect(s).toContain("입력한 전표 2건");
    expect(s).toContain("|09:20|3. 4. 7번|외주비|가나상사|1,100,000|");
    expect(s.indexOf("3. 4. 3번")).toBeLessThan(s.indexOf("3. 4. 7번"));
    expect(s).not.toMatch(/9번|고친·지운/);
  });
  it("고친·지운 전표는 분개장을 받은 날에 받은 시각과 전·지금 값으로", () => {
    const s = text(dayVouchersHtml(edited, null, D));
    expect(s).toContain("고친·지운 전표 2건(고침 1건, 지움 1건)");
    expect(s).toMatch(/\|11:07\|3\. 4\. 7번\|고침\|[^|]*가나상사[^|]*\|[^|]*마바상사/);
    expect(s).toMatch(/\|11:07\|3\. 4\. 3번\|지움\|[^|]*다라마트/);
    expect(s).not.toContain("입력한 전표");
    expect(dayVouchersHtml(edited, null, "2099-03-06")).toBe("");
  });
  it("입력 시각이 없는 전표도 빠지지 않는다(업무 보고 건수와 같게)", () => {
    const l = ledgerFrom([...rows, ln("5", "2099-03-05", "차변", "임차료", 30000), ln("5", "2099-03-05", "대변", "미지급금", 30000)] as never), s = text(dayVouchersHtml(emptyWorklog(), l, D));
    expect(s).toContain("입력한 전표 3건");
    expect(s).toContain("|—|3. 4. 5번|임차료|—|30,000|");
    expect(dayFlow(emptyWorklog(), l, D)).toHaveLength(2);   // 업무 시간은 시각이 있는 것만
  });
  it("둘 다 없으면 아무것도 없다", () => {
    expect(dayVouchersHtml(emptyWorklog(), lg, "2099-03-07")).toBe("");
    expect(dayVouchersHtml(emptyWorklog(), null, D)).toBe("");
  });
  it("확인할 줄의 근거는 같은 표를 펼쳐 본다", () => {
    const h = voucherList(lg.vouchers.filter((v) => v.key === "20990304-00007"), lg);
    expect(h).toContain(`<details class="wl-vlist no-print"><summary>전표 1건 보기</summary>`);
    expect(text(h)).toContain("|09:20|3. 4. 7번|외주비|가나상사|1,100,000|");
  });
  it("전표 내역만 인쇄하는 종이: 제목·날짜와 화면과 같은 줄 전부, 설명 문구는 없음", () => {
    const h = dayVouchersSheet(edited, lg, D), rowsOf = (x: string) => x.match(/<tr>.*?<\/tr>/g);
    expect(text(h)).toContain("|전표 내역|2099. 3. 5.(목) 입력 기준|");
    expect(rowsOf(h.slice(h.indexOf("<h3")))).toEqual(rowsOf(dayVouchersHtml(edited, lg, D)));
    expect(h).not.toMatch(/class="note"|no-print|<button/);
    expect(dayVouchersSheet(emptyWorklog(), lg, "2099-03-07")).toBe("");
  });
});
