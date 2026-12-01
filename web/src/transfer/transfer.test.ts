// 가상 거래처·가상 계좌만.
import { describe, expect, it } from "vitest";
import { bankCode, HEADER, SHEET } from "./bank";
import { AccountFileError, decodeText, parseCsv, readAccountBook } from "./accounts";
import { buildTransfer, comingFriday, fileRows, maskNumber, payoutsOn, type TransferPick } from "./build";
import { textSheetXlsx, crc32 } from "./xlsx";
import { addLog, logItems, readLog, repeats } from "./history";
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
    expect(blocked.map((b) => [b.tradeName, b.reason])).toEqual([
      ["코드없는 줄", "자금계획 줄에 거래처코드가 없음"],
      ["가상음향", "은행 코드를 모름(모름은행)"],
      ["가상인력", "계좌 2개(김가상, 이가상) — 은행 화면에서 나눠 넣으세요"],
      ["가상없음", "계좌 목록에 거래처코드 999 없음"],
      ["가상미리", "계좌 목록에 거래처코드 105 없음"],
    ]);
  });
  it("이름이 같아도 코드가 다르면 쓰지 않음", () => {
    const { lines, blocked } = buildTransfer([pick("777", "가상조명", 10)], book);
    expect(lines).toEqual([]);
    expect(blocked[0]!.reason).toContain("777");
  });
  it("화면에는 계좌 끝 4자리만", () => expect(maskNumber("100000000001")).toBe("…0001"));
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
  it("이번 금요일", () => {
    expect(comingFriday("20261130")).toBe("20261204");   // 월
    expect(comingFriday("20261204")).toBe("20261204");   // 금
    expect(comingFriday("20261205")).toBe("20261211");   // 토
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
    expect(repeats(await readLog(b), lines, "2026-12-01T00:00:00.000Z")).toEqual([{ tradeName: "가상무대", amount: 3_000, madeAt: "2026-11-27T01:00:00.000Z", file: "a.xlsx" }]);
    expect(repeats(await readLog(b), lines, "2027-02-01T00:00:00.000Z")).toEqual([]);
  });
});
