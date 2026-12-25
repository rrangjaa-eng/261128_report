import { describe, expect, it } from "vitest";
import { checkInput, evenParts, payTab, renderTransfer, type TransferState } from "./ui";
import { readAccountBook } from "./accounts";
import { emptyAccounts, importBook } from "./book";
import type { TransferPick } from "./build";

const pk = (id: string, code: string, name: string, amount: number): TransferPick =>
  ({ id, key: id, sig: id, date: "20261204", tradeCode: code, tradeName: name, itemName: "외주비", amount });
const saved = importBook(emptyAccounts(), readAccountBook("거래처코드,거래처,은행,계좌번호,예금주\n101,가상무대,신한,100-000-000001,가상무대"), "2026-12-01T00:00:00.000Z").file;
const base = (o: Partial<TransferState> = {}): TransferState => ({
  payDate: "20261204", picks: [pk("a", "101", "가상무대", 1_000), pk("b", "", "가상없음", 500), pk("c", "202", "가상새곳", 300)], unreadable: 0, planAt: "x",
  unchecked: new Set(), accounts: saved, accError: "", splits: new Map(), open: null, formError: "", confirmDel: "", log: [], now: "2026-12-01T00:00:00.000Z", done: "", ...o,
});

describe("지급 화면", () => {
  it("저장된 계좌로 바로 넣을 줄(끝 4자리만)·못 넣은 이유·만들기 버튼", () => {
    const h = renderTransfer(base());
    expect(h).toContain("체크한 3건");
    expect(h).toContain("…0001");
    expect(h).not.toContain("100000000001");
    expect(h).toContain('id="pay-make"');
    expect(h).toContain("이체 파일 만들기 (1행)");
    expect(renderTransfer(base({ tab: "no" }))).toContain("자금계획 행에 거래처코드가 없음");
    expect(h).not.toContain("거래처계좌.csv 고르기");
  });
  it("고를 줄(왼쪽)과 파일에 넣을 줄(오른쪽)을 두 칸으로 나눔", () => {
    const h = renderTransfer(base());
    expect(h).toMatch(/<div class="pay-cols md-cols"><div class="pay-col"><div class="pay-lhead"><label class="pay-date">.*<\/div><table class="pay-list">/);
    expect(h.indexOf('class="pay-result"')).toBeGreaterThan(h.indexOf('</table></div>'));
  });
  it("계좌 없는 거래처는 그 줄에 「계좌 넣기」, 누르면 바로 아래 입력 칸", () => {
    expect(renderTransfer(base({ tab: "no" }))).toContain('data-act="add" data-key="202"');
    const h = renderTransfer(base({ open: { kind: "add", key: "202", code: "202", name: "가상새곳" } }));
    expect(h).toContain('data-form="add"');
    expect(h).toContain("거래처코드 202 · 계좌 넣기");
  });
  it("고치기 칸은 계좌번호 원문을 보이지 않음", () => {
    const id = saved.accounts[0]!.id;
    const h = renderTransfer(base({ open: { kind: "edit", id, was: saved.accounts[0]!, where: "list" } }));
    expect(h).toContain("…0001 — 바꿀 때만 입력");
    expect(h).not.toContain("100000000001");
  });
  it("넣던 값(draft)은 다시 그려도 칸에 남음(2026-12-23)", () => {
    const add = renderTransfer(base({ open: { kind: "add", key: "202", code: "202", name: "가상새곳", draft: { fields: { bank: "국<민", number: "110-1", holder: "가" } } } }));
    expect(add).toContain('value="국&lt;민"');
    expect(add).toContain('value="110-1"');
    const id = saved.accounts[0]!.id;
    const edit = renderTransfer(base({ open: { kind: "edit", id, was: saved.accounts[0]!, where: "list", draft: { fields: { bank: "", number: "9", holder: "" } } } }));
    expect(edit).toMatch(/name="bank"[^>]*value=""/);   // 지운 칸을 저장된 값으로 되돌리지 않음
    expect(edit).toMatch(/name="number"[^>]*value="9"/);
    const split = renderTransfer(base({ open: { kind: "split", key: "101", draft: { fields: { times: "3" }, rows: [{ id, amount: "4백" }, { id, amount: "300" }, { id, amount: "" }] } } }));
    expect(split.match(/data-split-acc/g)).toHaveLength(3);
    expect(split).toContain('value="4백"');
    expect(split).toContain("남은 금액 <b>700원</b>");
    expect(split).toMatch(/name="times"[^>]*value="3"/);
  });
  it("나누기 칸: 지급액과 남은 금액", () => {
    const h = renderTransfer(base({ open: { kind: "split", key: "101" } }));
    expect(h).toContain('data-need="1000"');
    expect(h).toContain("남은 금액 <b>1,000원</b>");
    expect(h).toContain('data-act="addrow"');
    expect(h).toContain('data-act="even"');
  });
  it("같은 금액 n번: 원 단위, 남는 원은 첫 줄", () => {
    expect(evenParts(1000, 3)).toEqual([334, 333, 333]);
    expect(evenParts(900, 2)).toEqual([450, 450]);
  });
  it("저장된 계좌가 없으면 CSV 한 번 가져오기를 보임, 체크를 다 풀면 만들기 없음", () => {
    expect(renderTransfer(base({ accounts: emptyAccounts() }))).toContain("예전 거래처계좌.csv 한 번 가져오기");
    expect(renderTransfer(base({ unchecked: new Set(["a", "b", "c"]) }))).toMatch(/id="pay-make" disabled/);
  });
  it("오른쪽은 탭 하나의 표만: 넣을 줄 · 못 넣은 건 · 저장된 계좌, 만들기 단추는 탭 줄에", () => {
    const h = renderTransfer(base());
    expect(h).toContain("파일 반영 1행 · 1,000원");
    expect(h).toContain("미반영 2건 · 800원");
    expect(h).toContain("저장된 계좌 1곳");
    expect(h).not.toContain("자금계획 행에 거래처코드가 없음");   // 다른 탭 표는 그리지 않음
    expect(h).not.toContain('class="tool-hint"');
    expect(h.indexOf('id="pay-make"')).toBeLessThan(h.indexOf('<table class="pay-out'));
    expect(renderTransfer(base({ tab: "saved" }))).toContain('data-ft="pay-accounts"');
  });
  it("열린 입력 칸이 있는 탭을 보이고, 넣을 줄이 없으면 못 넣은 건", () => {
    expect(payTab(base({ open: { kind: "add", key: "202", code: "202", name: "x" } }), [], [{ key: "202" } as never])).toBe("no");
    expect(payTab(base({ open: { kind: "edit", id: "x", was: saved.accounts[0]!, where: "list" } }), [], [])).toBe("saved");
    expect(payTab(base(), [], [{ key: "1" } as never])).toBe("no");
  });
  it("45일 안에 만든 파일에 이미 있는 지급은 그 줄에 표시(따로 목록 없음)", () => {
    const h = renderTransfer(base({ log: [{ madeAt: "2026-11-28T01:00:00.000Z", payDate: "20261204", file: "f.xlsx", items: [{ sig: "a", tradeName: "가상무대", amount: 1000 }] }] }));
    expect(h).toContain("11.28 만든 파일에 있음");
    expect(h).not.toContain("두 번 보내지 않게");
    expect(h).toContain('data-act="skip-sent" data-keys="101"');   // 나눠 만들 때: 만든 파일에 있는 줄 한 번에 빼기
    expect(h).toContain("만든 파일에 있는 1행 제외");
  });
  it("이번 파일에 넣을 줄만 고르기: 뺀 줄은 만들기 줄 수·합계에서 빠지고 금요일 출금 체크(왼쪽)는 그대로", () => {
    const two = importBook(saved, readAccountBook("거래처코드,거래처,은행,계좌번호,예금주\n202,가상새곳,신한,100-000-000002,가상새곳"), "2026-12-01T00:00:00.000Z").file;
    const h = renderTransfer(base({ accounts: two, skip: new Set(["202"]) }));
    expect(h).toContain('data-use="202"');
    expect(h).toContain("파일 반영 1/2행 · 1,000원");
    expect(h).toContain("이체 파일 만들기 (1행)");
    expect(h).toContain('class="pay-off"');
    expect(h).toContain("체크한 3건");
  });
  it("계좌를 못 읽으면 다시 읽기", () => {
    expect(renderTransfer(base({ accounts: null, accError: "502" }))).toContain('data-act="reload"');
  });
  it("그날 줄이 없으면 알림", () => {
    expect(renderTransfer(base({ picks: [], planAt: null }))).toContain("자금계획을 아직 수집하지 않았습니다");
  });
  it("입력 검사: 모르는 은행·숫자 아닌 계좌·긴 예금주", () => {
    expect(checkInput("신한", "110-123", "가상", true)).toBe("");
    expect(checkInput("모름", "1", "가", true)).toContain("코드를 모릅니다");
    expect(checkInput("신한", "12a", "가", true)).toContain("숫자");
    expect(checkInput("신한", "", "가", false)).toBe("");
    expect(checkInput("신한", "1", "가나다라마바사아자차카", true)).toContain("10자");
    expect(checkInput("신한", "1", "", true)).toBe("");   // 예금주는 안 넣어도 됨
  });
});

describe("계좌 확인 필요 표시(2026-12-16)", () => {
  const two = importBook(emptyAccounts(), readAccountBook("거래처코드,거래처,은행,계좌번호,예금주\n101,가상무대,신한,100-000-000001,\n202,가상새곳,신한,100-000-000001,"), "2026-12-10T00:00:00.000Z").file;
  it("파일에 넣을 줄에 사유를 붙이고, 파일에서는 빼지 않음", () => {
    const h = renderTransfer(base({ accounts: two, now: "2026-12-16T00:00:00.000Z" }));
    expect(h).toContain("이체 파일 만들기 (2행)");
    expect(h).toContain("확인 필요: 12.10 바뀐 계좌 · 다른 거래처와 같은 계좌: 가상새곳(202)");
    expect(h).not.toContain("100000000001");
  });
  it("저장된 계좌 탭의 그 행에도 같은 표시, 30일 지나면 바뀐 계좌 표시는 사라짐", () => {
    const h = renderTransfer(base({ accounts: two, now: "2027-02-01T00:00:00.000Z", tab: "saved" }));
    expect(h).toContain("확인 필요: 다른 거래처와 같은 계좌: 가상무대(101)");
    expect(h).not.toContain("바뀐 계좌");
  });
});

describe("나누기 줄의 계좌가 없어졌을 때(다른 기기에서 지움, 2026-12-23)", () => {
  it("첫 계좌로 말없이 옮기지 않고 다시 고르게 함", async () => {
    const { splitRow } = await import("./ui");
    const accs = [{ id: "a1", code: "101", name: "가상", bank: "신한", number: "110000000001", holder: "", main: true, updatedAt: "" }] as Parameters<typeof splitRow>[0];
    expect(splitRow(accs, "gone", "400")).toMatch(/<option value="" selected>계좌 다시 선택<\/option>/);
    expect(splitRow(accs, "a1", "400")).not.toContain("계좌 다시 선택");
  });
});
