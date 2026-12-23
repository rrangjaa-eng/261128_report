import { describe, it, expect } from "vitest";
import { acctDigits, acctNumberOk, bankCode, holderOk } from "./bank";
import { accountProblem } from "./build";
import { checkInput } from "./ui";

describe("계좌 칸 꼴(한 곳: bank.ts)", () => {
  it("숫자만 남김·16자리 이하·예금주 글자", () => {
    expect(acctDigits(" 123-45 67 ")).toBe("1234567");
    expect(acctNumberOk("1234567890123456")).toBe(true);
    expect(acctNumberOk("12345678901234567")).toBe(false);
    expect(acctNumberOk("12a4")).toBe(false);
    expect(holderOk("가나다")).toBe(true);
    expect(holderOk("가나다라마바사아자차카")).toBe(false);
    expect(holderOk("가★")).toBe(false);
  });
  it("파일 만들 때 검사와 입력 칸 검사가 같은 판단", () => {
    for (const [num, holder] of [["123-456", "가나"], ["12345678901234567", "가나"], ["123", "가★"], ["123", ""]] as const) {
      expect(!!accountProblem({ bank: "국민은행", number: num, holder } as never, 1000)).toBe(!!checkInput("국민은행", num, holder, true));
    }
  });
});

describe("은행 이름을 흔히 쓰는 꼴로 알아들음(2026-12-23)", () => {
  it("앞에 붙는 상표·줄임말·예전 이름·기호", () => {
    for (const [name, code] of [
      ["BNK부산은행", "032"], ["BNK경남은행", "039"], ["JB전북은행", "037"], ["KJB광주은행", "034"], ["SH수협은행", "007"],
      ["지역농협", "012"], ["지역농축협", "012"], ["지역농ㆍ축협", "012"], ["농축협", "012"], ["농협(단위)", "012"],
      ["KB", "004"], ["IBK", "003"], ["MG", "045"], ["카뱅", "090"], ["외환은행", "081"], ["iM뱅크(대구)", "031"],
      ["우체국예금", "071"], ["신협중앙회", "048"], ["새마을금고중앙회", "045"], ["산림조합중앙회", "064"],
      ["OK저축은행", "050"], ["상호저축은행", "050"], ["신한,", "088"], ["\u200b신한", "088"], ["ＫＢ국민", "004"], ["농협".normalize("NFD"), "011"],
    ] as const) expect(bankCode(name), name).toBe(code);
  });
  it("짐작해야 하는 이름은 계속 모름, 비슷한 이름을 알려 줌", () => {
    for (const name of ["수협중앙회", "신한 110", "88", "한국", "은행", "저축은행 110", "", "국민/저축은행", "국민,저축은행", "국민·저축은행", "신한?", "신한/국민"]) expect(bankCode(name), name).toBeNull();
    expect(checkInput("수협중앙회", "1", "", true)).toContain("수협 또는 회원수협");
    const near = (t: string) => checkInput(t, "1", "", true);
    expect(near("NH")).toMatch(/「NH」.*[ .]농협 또는/); expect(near("BNK")).toMatch(/부산.*경남/);   // 증권사만 권하지 않음
    expect(checkInput("모름", "1", "", true)).toContain("목록에서 골라");
  });
  it("이름표의 이름과 별칭은 모두 한 은행으로 풀림(기호를 빼도 겹치지 않음)", async () => {
    const { BANK_CODES } = await import("./bank");
    for (const [name, code] of Object.entries(BANK_CODES)) expect(bankCode(name), name).toBe(code);
  });
});

describe("붙여넣은 계좌번호(2026-12-23)", () => {
  it("구분 기호·전각 숫자·보이지 않는 글자는 걸러 냄", () => {
    for (const t of ["110-123-456789", "110 123 456789", "110.123.456789", "110–123–456789", "110−123−456789", "110‑123‑456789", "１１０１２３４５６７８９", "110123456789\u200b", "\u202a110123456789\u202c", "110\u00a0123\u00a0456789"])
      expect(acctDigits(t), JSON.stringify(t)).toBe("110123456789");
  });
  it("뜻이 갈리는 것은 숫자만 골라 읽지 않음(엑셀 소수점·두 계좌·이름·지수)", () => {
    for (const t of ["110123456789.0", "110123/456789", "110-123-456789 (홍)", "신한 110-123", "1.10123E+11", "110,123",
      "① 110-123-456789", "110-123-456789¹", "1. 110.123.456789", "1.110.123.456789", "110.123456789.0", "110.123.456789.", "110..123456789"]) expect(acctNumberOk(acctDigits(t)), t).toBe(false);
  });
  it("무엇이 문제인지 알려 줌", () => {
    expect(checkInput("신한", "신한 110-123", "", true)).toContain("숫자가 아닌 「신한」");
    expect(checkInput("신한", "110123.0", "", true)).toContain("숫자가 아닌 「.」");
    expect(checkInput("신한", "12345678901234567", "", true)).toContain("17자리");
    expect(checkInput("신한", " - ", "", true)).toContain("계좌번호를 입력");
    expect(checkInput("신한", "-", "", false)).toContain("계좌번호를 입력");   // 수정: 기호만 넣으면 말없이 옛 번호로 저장하지 않음
  });
});

describe("이체 기록 보관 기간은 한 곳(중복 계산 묶음 12-나)", () => {
  it("저장(addLog)과 합치기(mergeLogs)가 같은 logCut 으로 자른다", async () => {
    const { logCut, mergeLogs, addLog, readLog } = await import("./history");
    const last = "2026-12-17T00:00:00.000Z";
    const cut = logCut(last);
    const old = { madeAt: "2025-11-01T00:00:00.000Z", payDate: "20251101", file: "o.xlsx", items: [] };
    const keep = { madeAt: cut, payDate: "20251113", file: "k.xlsx", items: [] };
    const now = { madeAt: last, payDate: "20261217", file: "n.xlsx", items: [] };
    expect(mergeLogs([old, keep], [now]).merged.map((e) => e.file)).toEqual(["k.xlsx", "n.xlsx"]);
    const store = new Map<string, unknown>();
    const b = { get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => { store.set(k, v); } } as never;
    await addLog(b, old); await addLog(b, keep); await addLog(b, now);
    expect((await readLog(b)).map((e) => e.file)).toEqual(["k.xlsx", "n.xlsx"]);
  });
});
