import { describe, expect, it } from "vitest";
import { checkInput } from "./ui";
import { evenParts, renderTransfer, type TransferState } from "./sheet";
import { readAccountBook } from "./accounts";
import { emptyAccounts, importBook } from "./book";
import type { TransferPick } from "./build";

const pk = (id: string, code: string, name: string, amount: number): TransferPick =>
  ({ id, key: id, sig: id, date: "20261204", tradeCode: code, tradeName: name, itemName: "외주비", amount });
const saved = importBook(emptyAccounts(), readAccountBook("거래처코드,거래처,은행,계좌번호,예금주\n101,가상무대,신한,100-000-000001,가상무대"), "2026-10-01T00:00:00.000Z").file;
const base = (o: Partial<TransferState> = {}): TransferState => ({
  payDate: "20261204", picks: [pk("a", "101", "가상무대", 1_000), pk("b", "", "가상없음", 500), pk("c", "202", "가상새곳", 300)], unreadable: 0, planAt: "x",
  unchecked: new Set(), accounts: saved, accError: "", splits: new Map(), open: null, formError: "", confirmDel: "", log: [], now: "2026-12-01T00:00:00.000Z", done: "", ...o,
});

const two = importBook(saved, readAccountBook("거래처코드,거래처,은행,계좌번호,예금주\n202,가상새곳,신한,100-000-000002,가상새곳"), "2026-10-01T00:00:00.000Z").file;
const ok = (...ids: string[]) => new Map(ids.map((id) => [id, { what: "", waiting: false, known: true }] as const));
/** 그 지급의 줄 하나(체크 칸이 든 tr). */
const rowOf = (h: string, id: string) => h.match(/<tr class="csh-x[^>]*>(?:(?!<\/tr>).)*?<\/tr>/gs)!.find((r) => r.includes(`data-pick="${id}"`))!;
/** 그 지급의 줄을 펼친 칸. */
const openOf = (h: string, id: string) => { const r = rowOf(h, id); return h.slice(h.indexOf(r) + r.length).split(/<tr class="csh-x|<tfoot/)[0]!; };

describe("대량이체 화면: 표 한 장(사용자 승인 2026-12-26)", () => {
  it("한 지급이 한 줄: 은행과 끝 4자리, 예금주, 금액. 만들 수 있는 행 수는 단추에", () => {
    const h = renderTransfer(base());
    expect(rowOf(h, "a")).toMatch(/신한 끝 0001.*가상무대.*1,000/s);
    expect(h).not.toContain("100000000001");
    expect(h).toContain("이체 파일 만들기 (1행)");
    expect(h).toContain("12월 4일 이체 1건, 1,000원");
    expect(h).toMatch(/고른 것<small>3건<\/small>/);
  });
  it("못 넣는 것은 그 줄이 노랗고 까닭과 할 일이 붙는다. 표 아래에 건수와 합계", () => {
    const h = renderTransfer(base());
    expect(rowOf(h, "a")).not.toMatch(/class="[^"]*\bnd\b/);
    expect(rowOf(h, "b")).toMatch(/class="[^"]*\bnd\b.*거래처코드가 없습니다/s);
    expect(rowOf(h, "c")).toMatch(/저장된 계좌가 없습니다.*data-act="add" data-key="202"/s);
    expect(h).toMatch(/파일에 못 넣는 것<\/button><\/td><td class="wy">2건, 800원/);
    expect(h).toContain("확인할 것 2가지가 남았습니다");
  });
  it("확인할 줄이 위로 온다", () => {
    const h = renderTransfer(base());
    expect(["b", "c", "a"].map((x) => h.indexOf(`data-pick="${x}"`))).toEqual(["b", "c", "a"].map((x) => h.indexOf(`data-pick="${x}"`)).sort((x, y) => x - y));
  });
  it("체크를 뺀 줄은 노랗지 않고 합계와 파일에서 빠진다(자리는 그대로)", () => {
    const h = renderTransfer(base({ unchecked: new Set(["b", "c"]), pays: ok("a") }));
    expect(rowOf(h, "b")).not.toMatch(/\bnd\b/);
    expect(h.indexOf('data-pick="b"')).toBeLessThan(h.indexOf('data-pick="a"'));
    expect(h).toMatch(/고른 것<small>1건<\/small>/);
    expect(h).toContain("계좌와 승인이 모두 맞습니다");
    expect(renderTransfer(base({ unchecked: new Set(["a", "b", "c"]) }))).toMatch(/id="pay-make" disabled/);
  });
  it("관리팀 승인 전인 지급과 요청서 내용은 대표 보고에서 받아 보인다", () => {
    const h = renderTransfer(base({ pays: new Map([["a", { what: "무대 제작", waiting: true, known: true }]]) }));
    expect(rowOf(h, "a")).toMatch(/무대 제작.*아직 관리팀 승인 전입니다/s);
    expect(rowOf(h, "b")).toContain("외주비");   // 요청서가 없으면 자금항목
  });
  it("요청서로 승인을 확인한 지급만 있을 때만 「승인이 맞다」고 한다", () => {
    const o = { unchecked: new Set(["b", "c"]) };
    for (const pays of [undefined, new Map([["a", { what: "", waiting: false, known: false }]])]) {
      const h = renderTransfer(base({ ...o, ...(pays ? { pays } : {}) }));
      expect(h).not.toContain("승인이 모두 맞습니다");
      expect(h).toContain("계좌는 모두 맞습니다. 승인을 확인하지 못한 지급이 1건 있습니다");
    }
  });
  it("마지막 이체 날은 거래처코드로 찾은 지난 파일의 지급일", () => {
    const log = [{ madeAt: "2026-10-28T01:00:00.000Z", payDate: "20261030", file: "f.xlsx", items: [{ sig: "ref:0000000101-2026102001@700", tradeName: "옛이름", amount: 700 }] }];
    expect(rowOf(renderTransfer(base({ log })), "a")).toContain("10/30");
    expect(rowOf(renderTransfer(base({ log })), "c")).toMatch(/data-l="마지막 이체">—/);
  });
  it("계좌 넣기·나누기 칸은 누른 줄을 펼친 안에만 하나", () => {
    const h = renderTransfer(base({ open: { kind: "add", key: "202", code: "202", name: "가상새곳" } }));
    expect(openOf(h, "c")).toContain('data-form="add"');
    expect(h.match(/<form/g)).toHaveLength(1);
    expect(h).toContain("거래처코드 202 · 계좌 넣기");
    const twice = renderTransfer(base({ picks: [pk("a", "101", "가상무대", 1_000), pk("d", "101", "가상무대", 400)], open: { kind: "split", key: "101", x: "pay-d" } }));
    expect(openOf(twice, "d")).toContain('data-form="split"');
    expect(twice.match(/<form/g)).toHaveLength(1);
  });
  it("같은 거래처 여러 건은 한 번에, 나눈 것은 나눠 보낸다고 적는다", () => {
    const picks = [pk("a", "101", "가상무대", 1_000), pk("d", "101", "가상무대", 400)], id = saved.accounts[0]!.id;
    expect(rowOf(renderTransfer(base({ picks })), "d")).toContain("2건을 합쳐 한 번에 보냅니다");
    expect(rowOf(renderTransfer(base({ picks, splits: new Map([["101", [{ id, amount: 700 }, { id, amount: 700 }]]]) })), "a")).toContain("2번에 나눠 보냅니다");
  });
  it("고치기 칸은 계좌번호 원문을 보이지 않음", () => {
    const id = saved.accounts[0]!.id;
    const h = renderTransfer(base({ open: { kind: "edit", id, was: saved.accounts[0]!, x: `acc-${id}` } }));
    expect(h).toContain("끝 0001 — 바꿀 때만 입력");
    expect(h).not.toContain("100000000001");
  });
  it("넣던 값(draft)은 다시 그려도 칸에 남음(2026-12-23)", () => {
    const add = renderTransfer(base({ open: { kind: "add", key: "202", code: "202", name: "가상새곳", draft: { fields: { bank: "국<민", number: "110-1", holder: "가" } } } }));
    expect(add).toContain('value="국&lt;민"');
    expect(add).toContain('value="110-1"');
    const id = saved.accounts[0]!.id;
    const edit = renderTransfer(base({ open: { kind: "edit", id, was: saved.accounts[0]!, x: `acc-${id}`, draft: { fields: { bank: "", number: "9", holder: "" } } } }));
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
  it("저장된 계좌는 옆 단추로: 거래처마다 은행·예금주·마지막 이체·고치기·지우기, 더하기와 예전 파일 가져오기", () => {
    const h = renderTransfer(base());
    expect(h).toContain("저장된 계좌 1곳");
    expect(h).toContain('data-ft="pay-accounts"');
    expect(h).toMatch(/data-act="new"[^>]*>계좌 더하기/);
    expect(renderTransfer(base({ accounts: emptyAccounts() }))).toContain("예전 거래처계좌.csv 한 번 가져오기");
    const add = renderTransfer(base({ open: { kind: "add", key: "", code: "", name: "", x: "new" }, trades: [["303", "가상셋째"]] }));
    expect(add).toContain('<option value="303">가상셋째</option>');
    expect(add).toMatch(/name="code"[^>]*required/);
  });
  it("45일 안에 만든 파일에 이미 있는 지급은 그 줄에 표시하고 이번 파일에서 뺄 수 있다", () => {
    const log = [{ madeAt: "2026-11-28T01:00:00.000Z", payDate: "20261204", file: "f.xlsx", items: [{ sig: "a", tradeName: "가상무대", amount: 1000 }] }];
    const h = renderTransfer(base({ log }));
    expect(rowOf(h, "a")).toMatch(/\bnd\b.*11\/28에 만든 파일에 이미 있습니다.*data-act="skip-sent" data-keys="a"/s);
    expect(h).toContain("만든 파일에 있는 1건 빼기");
    expect(h).toMatch(/지난 이체 파일<\/button><\/td><td class="wy">11\/28에 1건, 1,000원/);
  });
  it("이번 파일에 넣을 줄만 고르기: 뺀 줄은 만들기 줄 수·합계에서 빠지고 금요일 출금 체크는 그대로", () => {
    const h = renderTransfer(base({ accounts: two, skip: new Set(["c"]) }));
    expect(h).toContain('data-use="c"');
    expect(h).toContain("1행을 넣고 1건은 뺍니다");
    expect(h).toContain("이체 파일 만들기 (1행)");
    expect(rowOf(h, "c")).toMatch(/이번 파일에서 뺐습니다/);
    expect(rowOf(h, "c")).toContain("checked");
    expect(h).toMatch(/고른 것<small>3건<\/small>/);
  });
  it("같은 거래처 두 건 중 이미 보낸 한 건만 뺄 수 있다: 새 지급은 그대로 파일에 남는다", () => {
    const picks = [pk("a", "101", "가상무대", 1_000), pk("d", "101", "가상무대", 400)], h = renderTransfer(base({ picks, skip: new Set(["a"]) }));
    expect(h).toContain("12월 4일 이체 1건, 400원");
    expect(rowOf(h, "a")).toContain("이번 파일에서 뺐습니다");
    expect(rowOf(h, "d")).not.toContain("뺐습니다");
    expect(h).toMatch(/data-use="a" aria/);           // 뺀 줄은 체크가 꺼진 채 남아 되돌릴 수 있다
    expect(h).toMatch(/data-use="d" checked/);
  });
  it("뺀 지급은 나누기 지급액에서도 빠진다", () => {
    const picks = [pk("a", "101", "가상무대", 1_000), pk("d", "101", "가상무대", 400)];
    expect(renderTransfer(base({ picks, skip: new Set(["a"]), open: { kind: "split", key: "101", x: "pay-d" } }))).toContain('data-need="400"');
  });
  it("자료를 새로 받아 줄 번호가 바뀌어도 열린 칸은 같은 지급에 남는다", () => {
    const at = (id: string, key: string) => ({ ...pk(id, "101", "가상무대", 1_000), key, sig: key });
    const open = { kind: "split" as const, key: "101", x: "pay-k2" };
    const a = renderTransfer(base({ picks: [at("0", "k1"), at("1", "k2")], open })), b = renderTransfer(base({ picks: [at("0", "k2"), at("1", "k1")], open }));
    expect(openOf(a, "1")).toContain('data-form="split"');
    expect(openOf(b, "0")).toContain('data-form="split"');
    // 그 지급이 없어졌으면 같은 거래처의 첫 줄로
    expect(openOf(renderTransfer(base({ picks: [at("0", "k1")], open })), "0")).toContain('data-form="split"');
  });
  it("계좌를 못 읽으면 다시 읽기, 읽기 전에는 만들기 단추 없음", () => {
    expect(renderTransfer(base({ accounts: null, accError: "502" }))).toContain('data-act="reload"');
    expect(renderTransfer(base({ accounts: null }))).not.toContain('id="pay-make"');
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
  const twin = importBook(emptyAccounts(), readAccountBook("거래처코드,거래처,은행,계좌번호,예금주\n101,가상무대,신한,100-000-000001,\n202,가상새곳,신한,100-000-000001,"), "2026-12-10T00:00:00.000Z").file;
  const accRow = (h: string, code: string) => h.match(/<tr class="csh-x[^>]*id="r-acc-[^>]*>.*?<\/tr>/gs)!.find((r) => new RegExp(`data-l="거래처코드"[^>]*>${code}<`).test(r))!;
  it("그 줄에 사유를 붙이고, 파일에서는 빼지 않음", () => {
    const h = renderTransfer(base({ accounts: twin, now: "2026-12-16T00:00:00.000Z" }));
    expect(h).toContain("이체 파일 만들기 (2행)");
    expect(rowOf(h, "a")).toMatch(/\bnd\b.*계좌를 확인해 주세요.*12\.10 바뀐 계좌 · 다른 거래처와 같은 계좌: 가상새곳\(202\)/s);
    expect(h).not.toContain("100000000001");
  });
  it("저장된 계좌의 그 행에도 같은 표시, 30일 지나면 바뀐 계좌 표시는 사라짐", () => {
    const h = renderTransfer(base({ accounts: twin, now: "2027-02-01T00:00:00.000Z" }));
    expect(accRow(h, "202")).toContain("다른 거래처와 같은 계좌: 가상무대(101)");
    expect(h).not.toContain("바뀐 계좌");
  });
});

describe("나누기 줄의 계좌가 없어졌을 때(다른 기기에서 지움, 2026-12-23)", () => {
  it("첫 계좌로 말없이 옮기지 않고 다시 고르게 함", async () => {
    const { splitRow } = await import("./sheet");
    const accs = [{ id: "a1", code: "101", name: "가상", bank: "신한", number: "110000000001", holder: "", main: true, updatedAt: "" }] as Parameters<typeof splitRow>[0];
    expect(splitRow(accs, "gone", "400")).toMatch(/<option value="" selected>계좌 다시 선택<\/option>/);
    expect(splitRow(accs, "a1", "400")).not.toContain("계좌 다시 선택");
  });
});
