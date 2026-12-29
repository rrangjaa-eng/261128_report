// 화면 표를 읽어 종이와 엑셀에 옮기는 셈(2026-12-29, 9-5·9-6). 화면에서 실제로 읽는 일은 e2e/run.mjs 가 본다.
import { describe, expect, it } from "vitest";
import { spread, type PaperTable } from "./readTable";
import { sheetHtml } from "./printpick";
import { numOf, tableRows, sheetXlsx } from "./sheetXlsx";

describe("합친 칸 펴기", () => {
  it("묶음 줄처럼 합친 칸은 첫 칸에 글을 두고 나머지를 비워 칸 수를 맞춘다(예전에는 칸 수가 다른 줄이 통째로 빠졌다)", () => {
    expect(spread([{ text: "이번 주", span: 1 }, { text: "", span: 4 }], 5)).toEqual(["이번 주", "", "", "", ""]);
    expect(spread([{ text: "가", span: 1 }, { text: "나", span: 2 }, { text: "다", span: 1 }], 4)).toEqual(["가", "나", "", "다"]);
  });
  it("칸이 모자라면 채우고 넘치면 자른다", () => {
    expect(spread([{ text: "가", span: 1 }], 3)).toEqual(["가", "", ""]);
    expect(spread([{ text: "가", span: 9 }], 2)).toEqual(["가", ""]);
  });
});

const t: PaperTable = { title: "입금 예정", unit: true, first: "거래처", cols: [{ name: "들어올 날", x: true }, { name: "금액", x: false }], rows: [{ name: "가나 <주>", kind: "", cells: ["1/5", "1,200,000"] }, { name: "모두", kind: "t", cells: ["", "−300"] }] };

describe("엑셀 칸", () => {
  it("쉼표·빼기 기호·더하기는 숫자로, 비율은 소수로, 숫자가 아닌 것은 글 그대로", () => {
    expect(numOf("1,200,000")).toEqual({ v: 1200000, pct: false });
    expect(numOf("−8,410")).toEqual({ v: -8410, pct: false });
    expect(numOf("+30")).toEqual({ v: 30, pct: false });
    expect(numOf("12.5%")).toEqual({ v: 0.125, pct: true });
    for (const x of ["모름", "3건", "—", "", "1,000 (예상 200)", "12/29"]) expect(numOf(x)).toBeNull();
  });
  it("첫 줄은 표 이름과 기준, 둘째 줄은 칸 이름, 그 아래가 화면의 줄이고 「—」는 빈 칸", () => {
    const r = tableRows({ name: "입금 예정", est: false, note: "2027년", tables: [{ ...t, rows: [...t.rows, { name: "다", kind: "", cells: ["—", "—"] }] }] }, "2026-12-29").map((x) => x.map((c) => c.v));
    expect(r[0]).toEqual(["입금 예정 · 2026-12-29 기준 · 2027년 · 단위: 원"]);
    expect(r[1]).toEqual(["거래처", "들어올 날", "금액"]);
    expect(r[2]).toEqual(["가나 <주>", "1/5", 1200000]);
    expect(r[3]).toEqual(["모두", null, -300]);
    expect(r[4]).toEqual(["다", null, null]);
  });
  it("글 칸의 숫자 모양은 글로 둔다(프로젝트 코드·날짜가 숫자로 바뀌지 않게)", () => {
    const r = tableRows({ name: "가", est: false, tables: [{ ...t, rows: [{ name: "26047", kind: "", cells: ["26047", "1"] }] }] }, "2026-12-29");
    expect(r[2]!.map((c) => c.v)).toEqual(["26047", "26047", 1]);
  });
  it("「모름 N건」이 붙은 합계도 숫자 칸이고, 모름은 표 아래에 적는다", () => {
    const r = tableRows({ name: "가", est: false, tables: [{ ...t, rows: [{ name: "모두", kind: "f", cells: ["", "3,000 · 모름 1건"] }] }] }, "2026-12-29").map((x) => x.map((c) => c.v));
    expect(r[2]).toEqual(["모두", null, 3000]);
    expect(r[3]).toEqual(["모두의 금액: 모름 1건은 더하지 않음"]);
  });
  it("엑셀 파일(zip)로 만들고 글은 막는다", () => {
    const s = new TextDecoder().decode(sheetXlsx({ name: "입금 예정", est: false, tables: [t] }, "2026-12-29"));
    expect(s.slice(0, 2)).toBe("PK");
    expect(s).toContain("가나 &lt;주&gt;");
    expect(s).toContain("<v>1200000</v>");
  });
});

it("글 칸이 셋 이상인 표는 가로 종이(세로에서는 이름과 까닭이 몇 글자씩 쪼개진다)", () => {
  const cols = ["프로젝트", "내용", "확인할 것"].map((name) => ({ name, x: true }));
  expect(sheetHtml({ name: "지급 요청", est: false, tables: [{ ...t, cols }] }, "2026-12-29")).toContain("paper-wide");
  expect(sheetHtml({ name: "지급 요청", est: false, tables: [t] }, "2026-12-29")).not.toContain("paper-wide");
  // 4주 자금(숫자 여섯과 까닭)·거래처(숫자 다섯과 글 둘)는 세로에서 까닭 칸이 종이 밖으로 잘렸다
  expect(sheetHtml({ name: "자금", est: false, tables: [{ ...t, cols: [...["1", "2", "3", "4", "5"].map((name) => ({ name, x: false })), { name: "까닭", x: true }] }] }, "2026-12-29")).toContain("paper-wide");
});
it("목록의 빈 칸은 비워 둔다(묶음 줄의 합친 칸이 「—」로 줄줄이 찍히지 않게)", () => {
  const row = { ...t, rows: [{ name: "이번 주", kind: "t" as const, cells: ["", ""] }] };
  expect(sheetHtml({ name: "가", est: false, tables: [{ ...row, blank: true }] }, "2026-12-29")).not.toContain("—");
  expect(sheetHtml({ name: "가", est: false, tables: [row] }, "2026-12-29")).toContain("—");
});
