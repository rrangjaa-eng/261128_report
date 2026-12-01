import { describe, expect, it } from "vitest";
import { renderTransfer, type TransferState } from "./ui";
import { readAccountBook } from "./accounts";
import type { TransferPick } from "./build";

const pk = (id: string, code: string, name: string, amount: number): TransferPick =>
  ({ id, key: id, sig: id, date: "20261204", tradeCode: code, tradeName: name, itemName: "외주비", amount });
const base = (o: Partial<TransferState> = {}): TransferState => ({
  payDate: "20261204", picks: [pk("a", "101", "가상무대", 1_000), pk("b", "", "가상없음", 500)], unreadable: 0, planAt: "x",
  unchecked: new Set(), book: null, bookError: "", log: [], now: "2026-12-01T00:00:00.000Z", done: "", ...o,
});

describe("지급 화면", () => {
  it("계좌 파일 전에는 목록·합계·고르기 버튼만", () => {
    const h = renderTransfer(base());
    expect(h).toContain("체크한 2건");
    expect(h).toContain("1,500");
    expect(h).toContain("거래처계좌.csv 고르기");
    expect(h).not.toContain("pay-make");
  });
  it("체크를 풀면 빠지고, 계좌 파일을 고르면 넣을 줄(끝 4자리만)·못 넣은 이유·내려받기", () => {
    const book = readAccountBook("거래처코드,거래처,은행,계좌번호,예금주\n101,가상무대,신한,100-000-000001,가상무대");
    const h = renderTransfer(base({ book: { name: "a.csv", book } }));
    expect(h).toContain("…0001");
    expect(h).not.toContain("100000000001");
    expect(h).toContain("자금계획 줄에 거래처코드가 없음");
    expect(h).toContain('id="pay-make"');
    expect(renderTransfer(base({ unchecked: new Set(["a", "b"]), book: { name: "a.csv", book } }))).not.toContain("pay-make");
  });
  it("그날 줄이 없으면 알림", () => {
    expect(renderTransfer(base({ picks: [], planAt: null }))).toContain("자금계획을 아직 모으지 않았습니다");
  });
});
