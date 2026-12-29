// 가상 거래처·가상 계좌만.
import { describe, expect, it } from "vitest";
import { bankCode, HEADER, SHEET } from "./bank";
import { AccountFileError, readAccountBook } from "./accounts";
import { decodeText } from "../upload/csv";
import { parseCsv } from "../upload/csv";
import { payDayFrom } from "../calc/bizday";
import { buildTransfer, fileRows, maskNumber, payoutsOn, type TransferPick } from "./build";
import { textSheetXlsx, crc32 } from "./xlsx";
import { addLog, lastSent, logItems, readLog, repeats, tradeOfSig } from "./history";
import { tradeKey } from "../calc/keys";
import { addAccount, bookOf, editAccount, emptyAccounts, importBook, live, removeAccount, reviveAccount, setMain } from "./book";
import { memoryBackend } from "../localstore";
import { readWorkbook } from "../upload/xlsx";

const CSV = [
  "거래처코드,거래처,은행,계좌번호,예금주",
  "00101,(주)가상무대,신한은행,100-000-000001,가상무대",
  "102,가상조명,농협중앙회,3010000000002,가상조명",
  "103,가상음향,모름은행,123,가상음향",
  "104,가상인력,국민,111,김가상",
  "104,가상인력,우리,222,이가상",
  "105,가상미리,,,",
  ",가상코드없음,신한,999,코드없음",
].join("\r\n");

const pick = (code: string, name: string, amount: number, n = 1): TransferPick =>
  ({ id: `${code}-${n}`, key: `${code}-${n}`, sig: `20261204|${code}|${amount}|F|${n}`, date: "20261204", tradeCode: code, tradeName: name, itemName: "외주비", amount });

describe("은행 코드", () => {
  it("이름·별칭·코드, 모르면 null", () => {
    expect(bankCode("신한은행")).toBe("088");
    expect(bankCode("KB국민")).toBe("004");
    expect(bankCode("농협중앙회")).toBe("011");
    expect(bankCode("088")).toBe("088");
    expect(bankCode("모름은행")).toBeNull();
    expect(bankCode("999")).toBeNull();
  });
});

describe("계좌 목록 읽기", () => {
  it("거래처코드로 묶고, 코드 없는 줄·계좌 없는 줄은 쓰지 않음", () => {
    const b = readAccountBook(CSV);
    expect(b.byCode.get("101")![0]!.holder).toBe("가상무대");   // 앞 0 은 떼고 잇는다
    expect(b.byCode.get("104")).toHaveLength(2);
    expect(b.byCode.has("105")).toBe(false);
    expect(b.noCode).toBe(1);
    expect(b.rows).toBe(5);
  });
  it("머리글이 모자라면 멈춤", () => {
    expect(() => readAccountBook("거래처,은행,계좌번호,예금주\n가,신한,1,가")).toThrow(AccountFileError);
  });
  it("엑셀이 저장한 CP949 도 읽음, 따옴표 안 쉼표", () => {
    const euc = new Uint8Array([0xb0, 0xa1]);   // '가'
    expect(decodeText(euc.buffer)).toBe("가");
    expect(decodeText(new TextEncoder().encode("﻿가").buffer)).toBe("가");
    expect(parseCsv('a,"b,c"\r\n"d""e",f')).toEqual([["a", "b,c"], ['d"e', "f"]]);
  });
});

describe("이체 줄 만들기", () => {
  const book = readAccountBook(CSV);
  it("코드로만 잇고 같은 거래처는 한 줄, 못 넣는 줄은 이유와 함께", () => {
    const { lines, blocked } = buildTransfer([
      pick("101", "(주)가상무대", 3_000_000), pick("00101", "가상무대", 2_000_000, 2),
      pick("102", "가상조명", 1_500_000), pick("103", "가상음향", 700_000), pick("104", "가상인력", 900_000),
      pick("999", "가상없음", 100), pick("", "코드없는 줄", 50), pick("105", "가상미리", 10),
    ], book);
    expect(fileRows(lines)).toEqual([
      ["088", "100000000001", "가상무대", "5000000", "", "", "", "", ""],
      ["011", "3010000000002", "가상조명", "1500000", "", "", "", "", ""],
    ]);
    expect(blocked.map((b) => b.kind)).toEqual(["noCode", "bad", "choose", "noAccount", "noAccount"]);
    expect(blocked.map((b) => [b.tradeName, b.reason])).toEqual([
      ["코드없는 줄", "자금계획 행에 거래처코드가 없음"],
      ["가상음향", "은행 코드 미확인(모름은행)"],
      ["가상인력", "계좌 2개 — 기본 계좌를 고르거나 나눠 주세요"],
      ["가상없음", "저장된 계좌 없음(거래처코드 999)"],
      ["가상미리", "저장된 계좌 없음(거래처코드 105)"],
    ]);
  });
  it("이름이 같아도 코드가 다르면 쓰지 않음", () => {
    const { lines, blocked } = buildTransfer([pick("777", "가상조명", 10)], book);
    expect(lines).toEqual([]);
    expect(blocked[0]!.reason).toContain("777");
  });
  it("화면에는 계좌 끝 4자리만", () => expect(maskNumber("100000000001")).toBe("끝 0001"));
});

describe("금요일 출금 고르기", () => {
  it("그날 지급 줄만, 조각 열쇠 date 를 계획월로", () => {
    const parts = {
      "date=202612&cd_fitem=F1": { rows: [
        { da_fplan: "04", yn_inout: "지급", cd_fitem: "F1", nm_fitem: "외주비", cd_trade: "101", nm_trade: "가상무대", mn_fplan: "1,000" },
        { da_fplan: "04", yn_inout: "입금", cd_trade: "102", nm_trade: "가상조명", mn_fplan: "5" },
        { da_fplan: "11", yn_inout: "지급", cd_trade: "102", nm_trade: "가상조명", mn_fplan: "7" },
        { da_fplan: "04", yn_inout: "지급", cd_fitem: "F1", cd_trade: "101", nm_trade: "가상무대", mn_fplan: "1,000" },
      ] },
    };
    const { picks } = payoutsOn(parts, "20261204");
    expect(picks.map((p) => [p.tradeCode, p.amount])).toEqual([["101", 1000], ["101", 1000]]);
    expect(new Set(picks.map((p) => p.sig)).size).toBe(2);   // 똑같은 줄 둘도 따로 센다
  });
  it("지급 표(sig)는 원전표 열쇠: 같은 날·같은 금액 두 건의 순서가 바뀌어도 각자 제 표를 가진다(땜빵 조사 묶음 2)", () => {
    const r = (seq: string) => ({ da_fplan: "04", yn_inout: "지급", cd_fitem: "F1", cd_trade: "101", nm_trade: "가상무대", mn_fplan: "1,000", rmk_fplan: `매입 - 0000000101-202611${seq}-[지급예정일:2026.12.04]` });
    const a = payoutsOn({ "date=202612&cd_fitem=F1": { rows: [r("0101"), r("0201")] } }, "20261204").picks;
    const b = payoutsOn({ "date=202612&cd_fitem=F1": { rows: [r("0201"), r("0101")] } }, "20261204").picks;
    expect(a.map((p) => p.sig).sort()).toEqual(["ref:0000000101-2026110101@1000", "ref:0000000101-2026110201@1000"]);
    expect(new Set([...a, ...b].map((p) => p.sig)).size).toBe(2);
  });
  it("같은 원전표를 나눠 내면(금액 다름) 앞서 보낸 몫과 다른 지급, 날짜만 옮긴 같은 금액은 같은 지급", () => {
    const row = (d: string, amt: string) => ({ da_fplan: d, yn_inout: "지급", cd_fitem: "F1", cd_trade: "101", nm_trade: "가상무대", mn_fplan: amt, rmk_fplan: "매입 - 0000000101-2026110101-[지급예정일:2026.12.04]" });
    const sent = payoutsOn({ "date=202612&cd_fitem=F1": { rows: [row("04", "1,000")] } }, "20261204").picks;
    const log = [{ madeAt: "2026-12-03T01:00:00.000Z", payDate: "20261204", file: "a.xlsx", items: sent.map((p) => ({ sig: p.sig, tradeName: p.tradeName, amount: p.amount })) }];
    const at = (amt: string) => { const [p] = payoutsOn({ "date=202612&cd_fitem=F1": { rows: [row("18", amt)] } }, "20261218").picks; return [{ bank: "088", bankName: "신한", number: "x", holder: "x", amount: p!.amount, tradeCode: "101", tradeName: "가상무대", picks: [p!], key: "101" }]; };
    expect(repeats(log, at("2,000"), "2026-12-17T00:00:00.000Z")).toMatchObject([{ amount: 2_000, was: 1_000 }]);   // 같은 전표, 다른 금액: 나눠 낸 몫인지 고친 금액인지 모르므로 앞 금액을 함께 알린다
    expect(repeats(log, at("1,000"), "2026-12-17T00:00:00.000Z")[0]!.was).toBeUndefined();
    expect(repeats(log, at("1,000"), "2026-12-17T00:00:00.000Z")).toHaveLength(1);  // 같은 금액을 날짜만 옮김
  });
  it("예전 꼴 표(날짜|거래처|금액|항목|순번)로 남은 이체 기록도 같은 지급으로 알아본다", () => {
    const row = { da_fplan: "04", yn_inout: "지급", cd_fitem: "F1", cd_trade: "101", nm_trade: "가상무대", mn_fplan: "3,000", rmk_fplan: "매입 - 0000000101-2026110101-[지급예정일:2026.12.04]" };
    const [p] = payoutsOn({ "date=202612&cd_fitem=F1": { rows: [row] } }, "20261204").picks;
    const lines = [{ bank: "088", bankName: "신한", number: "x", holder: "x", amount: 3000, tradeCode: "101", tradeName: "가상무대", picks: [p!], key: "101" }];
    const log = [{ madeAt: "2026-11-27T01:00:00.000Z", payDate: "20261204", file: "a.xlsx", items: [{ sig: "20261204|101|3000|F1|1", tradeName: "가상무대", amount: 3000 }] }];
    expect(repeats(log, lines, "2026-12-01T00:00:00.000Z")).toHaveLength(1);
  });
  it("이번 금요일", () => {
    expect(payDayFrom("20261130")).toBe("20261204");   // 월
    expect(payDayFrom("20261204")).toBe("20261204");   // 금
    expect(payDayFrom("20261205")).toBe("20261211");   // 토
  });
});

describe("파일", () => {
  it("신한 양식: 시트 '입력정보', 머리글 9칸, 앞 0 유지 — 다시 읽어 같음", async () => {
    const rows = [HEADER, ["088", "0100000000001", "가상<무대>", "5000000", "", "", "", "", ""]];
    const bytes = textSheetXlsx(SHEET, rows);
    const sheets = await readWorkbook(bytes.buffer as ArrayBuffer, "t.xlsx");
    expect(sheets[0]![0]).toEqual(HEADER);
    expect(sheets[0]![1]!.slice(0, 4)).toEqual(["088", "0100000000001", "가상<무대>", "5000000"]);
    expect(new TextDecoder().decode(bytes)).toContain(`name="${SHEET}"`);
  });
  it("crc32", () => expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926));
});

describe("이체 기록", () => {
  it("45일 안에 같은 지급을 다시 담으면 알림, 계좌번호는 남기지 않음", async () => {
    const b = memoryBackend();
    const { lines } = buildTransfer([pick("101", "가상무대", 3_000)], readAccountBook(CSV));
    await addLog(b, { madeAt: "2026-11-27T01:00:00.000Z", payDate: "20261127", file: "a.xlsx", items: logItems(lines) });
    expect(JSON.stringify(await readLog(b))).not.toContain("100000000001");
    expect(repeats(await readLog(b), lines, "2026-12-01T00:00:00.000Z")).toMatchObject([{ tradeName: "가상무대", amount: 3_000, madeAt: "2026-11-27T01:00:00.000Z", file: "a.xlsx" }]);
    expect(repeats(await readLog(b), lines, "2027-02-01T00:00:00.000Z")).toEqual([]);
  });
});

describe("저장된 계좌로 이체(클라우드, 2026-12-01)", () => {
  const T = "2026-12-01T00:00:00.000Z", T2 = "2026-12-01T01:00:00.000Z";
  const base = () => importBook(emptyAccounts(), readAccountBook(CSV), T).file;
  it("CSV 한 번 가져오기: 코드별 첫 계좌가 기본, 이미 있는 코드는 건너뜀", () => {
    const f = base();
    expect(live(f).filter((a) => a.main).map((a) => a.code).sort()).toEqual(["00101", "102", "103", "104"]);
    const again = importBook(f, readAccountBook(CSV), T2);
    expect([again.added, again.skipped]).toEqual([0, 4]);
  });
  it("기본 계좌가 있으면 계좌가 여럿이어도 그 계좌로", () => {
    const f = base();
    const lee = live(f).find((a) => a.holder === "이가상")!;
    const { lines } = buildTransfer([pick("104", "가상인력", 900)], bookOf(setMain(f, lee.id, T2)));
    expect(fileRows(lines)).toEqual([["020", "222", "이가상", "900", "", "", "", "", ""]]);
  });
  it("나누기: 합계가 맞으면 계좌마다 한 줄, 다르면 막고 차이를 알림", () => {
    const f = base();
    const [kim, lee] = live(f).filter((a) => a.code === "104");
    const ps = [pick("104", "가상인력", 600), pick("104", "가상인력", 300, 2)];
    const ok = buildTransfer(ps, bookOf(f), new Map([["104", [{ id: kim!.id, amount: 500 }, { id: lee!.id, amount: 400 }]]]));
    expect(fileRows(ok.lines).map((r) => [r[2], r[3]])).toEqual([["김가상", "500"], ["이가상", "400"]]);
    expect(ok.lines.map((l) => l.part)).toEqual([[1, 2], [2, 2]]);
    expect(logItems(ok.lines)).toHaveLength(2);   // 나눈 줄이 같은 지급을 두 번 기록하지 않음
    const bad = buildTransfer(ps, bookOf(f), new Map([["104", [{ id: kim!.id, amount: 500 }, { id: lee!.id, amount: 300 }]]]));
    expect(bad.lines).toEqual([]);
    expect(bad.blocked[0]).toMatchObject({ kind: "split" });
    expect(bad.blocked[0]!.reason).toContain("100원 다릅니다");
  });
  it("같은 계좌에 여러 번 나눠 보내기: 그 계좌로 여러 줄, 45일 기록은 지급마다 한 번", () => {
    const f = base();
    const [kim] = live(f).filter((a) => a.code === "104");
    const ps = [pick("104", "가상인력", 600), pick("104", "가상인력", 300, 2)];
    const r = buildTransfer(ps, bookOf(f), new Map([["104", [{ id: kim!.id, amount: 450 }, { id: kim!.id, amount: 450 }]]]));
    expect(r.blocked).toEqual([]);
    expect(fileRows(r.lines).map((x) => [x[2], x[3]])).toEqual([["김가상", "450"], ["김가상", "450"]]);
    expect(r.lines.map((l) => l.part)).toEqual([[1, 2], [2, 2]]);
    expect(logItems(r.lines)).toHaveLength(2);
    const log = [{ madeAt: "2026-11-20T00:00:00.000Z", payDate: "20261120", file: "a.xlsx", items: logItems(r.lines) }];
    expect(repeats(log, r.lines, "2026-12-01T00:00:00.000Z")).toHaveLength(2);   // 지급 2건, 줄 수(2)와 무관하게 지급마다 한 번
    const bad = buildTransfer(ps, bookOf(f), new Map([["104", [{ id: kim!.id, amount: 450 }, { id: kim!.id, amount: 400 }]]]));
    expect(bad.blocked[0]).toMatchObject({ kind: "split" });
  });
  it("계좌 넣기·고치기(빈 계좌번호는 그대로)·지우기(기본은 다음 계좌로)", () => {
    let f = addAccount(emptyAccounts(), { code: "300", name: "가상새곳", bank: "신한", number: "110-1-2", holder: "가상새곳" }, T).file;
    expect(live(f)[0]).toMatchObject({ number: "11012", main: true });
    const id = live(f)[0]!.id;
    f = editAccount(f, live(f)[0]!, { holder: "가상새", number: "" }, T2);
    expect(live(f)[0]).toMatchObject({ number: "11012", holder: "가상새" });
    const two = addAccount(f, { code: "300", name: "가상새곳", bank: "국민", number: "9", holder: "다른" }, T2);
    f = removeAccount(two.file, id, T2);
    expect(live(f).map((a) => [a.holder, a.main])).toEqual([["다른", true]]);
    expect(f.accounts.find((a) => a.id === id)!.deleted).toBe(true);
  });
  it("지운 직후 되돌리면 기본이던 계좌는 다시 기본이 되고, 다른 거래처 계좌는 그대로다", () => {
    let f = addAccount(emptyAccounts(), { code: "300", name: "가상새곳", bank: "신한", number: "1", holder: "가" }, T).file;
    f = addAccount(f, { code: "300", name: "가상새곳", bank: "국민", number: "2", holder: "나" }, T).file;
    const was = live(f).find((a) => a.main)!, other = live(f).find((a) => !a.main)!;
    const back = reviveAccount(removeAccount(f, was.id, T2), was, T2);
    expect(live(back).map((a) => [a.id, a.main]).sort()).toEqual([[was.id, true], [other.id, false]].sort());
    const minor = reviveAccount(removeAccount(f, other.id, T2), other, T2);
    expect(live(minor).filter((a) => a.main).map((a) => a.id)).toEqual([was.id]);
  });
  it("지운 뒤 다른 기기가 기본 계좌를 정했으면 되돌려도 그 선택을 지킨다", () => {
    let f = addAccount(emptyAccounts(), { code: "300", name: "가상새곳", bank: "신한", number: "1", holder: "가" }, T).file;
    f = addAccount(f, { code: "300", name: "가상새곳", bank: "국민", number: "2", holder: "나" }, T).file;
    f = addAccount(f, { code: "300", name: "가상새곳", bank: "우리", number: "3", holder: "다" }, T).file;
    const was = live(f).find((a) => a.main)!, third = live(f).find((a) => a.holder === "다")!;
    const back = reviveAccount(setMain(removeAccount(f, was.id, T2), third.id, "2026-12-05T00:00:00.000Z"), was, "2026-12-05T00:00:03.000Z");
    expect(live(back)).toHaveLength(3);
    expect(live(back).filter((a) => a.main).map((a) => a.id)).toEqual([third.id]);
  });
  it("지운 뒤 같은 계좌를 다시 넣었으면 되돌려 두 줄로 만들지 않는다", () => {
    const input = { code: "300", name: "가상새곳", bank: "신한", number: "1", holder: "가" };
    const f = addAccount(emptyAccounts(), input, T).file, was = live(f)[0]!, again = addAccount(removeAccount(f, was.id, T2), input, T2).file;
    expect(() => reviveAccount(again, was, T2)).toThrow(/같은 계좌/);
  });
  it("지운 계좌는 고치거나 기본으로 정하지 못한다", () => {
    const f = base(), id = live(f)[0]!.id, gone = removeAccount(f, id, T2);
    expect(() => editAccount(gone, live(f)[0]!, { holder: "x" }, T2)).toThrow(/지워진 계좌/);
    expect(() => setMain(gone, id, T2)).toThrow(/지워진 계좌/);
  });
});

describe("예금주(고객관리성명)는 필수 아님(2026-12-01)", () => {
  it("예금주 없는 계좌도 넣고, 파일의 고객관리성명 칸은 빈칸", () => {
    const f = addAccount(emptyAccounts(), { code: "400", name: "가상무명", bank: "신한", number: "1234", holder: "" }, "2026-12-01T00:00:00.000Z").file;
    const { lines, blocked } = buildTransfer([pick("400", "가상무명", 700)], bookOf(f));
    expect(blocked).toEqual([]);
    expect(fileRows(lines)).toEqual([["088", "1234", "", "700", "", "", "", "", ""]]);
  });
  it("예금주 칸이 없는 CSV 도 가져온다", () => {
    const b = readAccountBook("거래처코드,거래처,은행,계좌번호\n500,가상,신한,999");
    expect(b.byCode.get("500")![0]!.holder).toBe("");
  });
});

describe("CSV 읽기 한 곳(중복 계산 묶음 10, H12)", () => {
  it("계좌 파일도 upload/csv.ts 로 읽는다: BOM·가운데 빈 줄", async () => {
    const book = readAccountBook("\uFEFF거래처코드,거래처,은행,계좌번호\n\n00001,가나,국민,123456789012\n");
    expect(book.rows).toBe(1);
  });
});

it("같은 원전표·금액도 항목이 다르면 순서를 뒤집거나 한 항목만 남겨도 보낸 항목을 찾는다", () => {
  const picks = (...items: string[]) => payoutsOn({ "date=202612": { rows: items.map(cd_fitem => ({
    da_fplan: "04", yn_inout: "지급", cd_fitem, nm_fitem: cd_fitem, cd_trade: "101", nm_trade: "가상무대",
    mn_fplan: "1000", rmk_fplan: "매입 - 0000000101-2026110101-[지급예정일:2026.12.04]",
  })) } }, "20261204").picks;
  const warning = (sig: string, ...items: string[]) => repeats(
    [{ madeAt: "2026-12-03T00:00:00Z", payDate: "20261204", file: "test", items: [{ sig, tradeName: "가상무대", amount: 1000 }] }],
    [{ bank: "088", bankName: "신한", number: "x", holder: "x", amount: 1000, tradeCode: "101", tradeName: "가상무대", picks: picks(...items), key: "101" }],
    "2026-12-04T00:00:00Z");
  const sent = picks("F1", "F2")[1]!;
  expect(sent.sig).toEqual(picks("F2", "F1")[0]!.sig);
  expect(warning(sent.sig, "F2")).toHaveLength(1);
  expect(warning(sent.sig, "F1")).toHaveLength(0);
  expect(warning("ref:0000000101-2026110101@1000#2", "F2")).toHaveLength(1);
  expect(warning("20261204|101|1000|F2|2", "F2")).toHaveLength(1);
});

it("중복 경고는 시간대 표기가 달라도 45일 경계의 실제 시각으로 판단한다", () => {
  const picks = payoutsOn({ "date=202612": { rows: [{ da_fplan:"04", yn_inout:"지급", cd_fitem:"F1", cd_trade:"101", nm_trade:"가상", mn_fplan:"1000" }] } }, "20261204").picks;
  const lines = [{bank:"088",bankName:"신한",number:"x",holder:"x",amount:1000,tradeCode:"101",tradeName:"가상",picks,key:"101"}];
  const warn = (madeAt:string) => repeats([{madeAt,payDate:"20261204",file:"a",items:picks}], lines, "2026-12-04T00:00:00Z");
  expect(warn("2026-10-19T19:00:00-05:00")).toHaveLength(1);
  expect(warn("2026-10-20T00:00:00Z")).toHaveLength(1);
  expect(warn("2026-10-20T08:59:59+09:00")).toHaveLength(0);
});

describe("마지막 이체: 만든 파일 기록에서 거래처코드로", () => {
  const e = (payDate: string, ...sigs: string[]) => ({ madeAt: `${payDate.slice(0, 4)}-${payDate.slice(4, 6)}-${payDate.slice(6)}T00:00:00.000Z`, payDate, file: "f.xlsx", items: sigs.map((sig) => ({ sig, tradeName: "가상", amount: 1 })) });
  it("지급 표의 네 꼴 모두에서 거래처코드를 읽는다", () => {
    for (const sig of ["ref:0000000101-2026110101@1000", "row:20261204:101:1000:F1@1000", "20261204|101|1000|F1|1", `part:${encodeURIComponent("ref:0000000101-2026110101")}:1000:F1:2`])
      expect(tradeOfSig(sig), sig).toBe(tradeKey("101"));
    expect(tradeOfSig("모르는 꼴")).toBe("");
  });
  it("가장 늦은 지급일, 이번 지급일 앞의 것만", () => {
    const log = [e("20261120", "ref:0000000101-1@1"), e("20261204", "ref:0000000101-2@1"), e("20261113", "ref:0000000101-3@1")];
    expect(lastSent(log).get(tradeKey("101"))).toBe("20261204");
    expect(lastSent(log, "20261204").get(tradeKey("101"))).toBe("20261120");
  });
});
