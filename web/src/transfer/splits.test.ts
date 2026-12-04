import { describe, expect, it } from "vitest";
import { readSavedSplits, splitsOn, withSplits } from "./splits";
import { buildTransfer, type TransferPick } from "./build";
import { readAccountBook } from "./accounts";
import { bookOf, emptyAccounts, importBook } from "./book";

describe("지급 나누기 남기기", () => {
  it("지급일마다 저장·읽기, 다른 지급일에는 이어 쓰지 않음", () => {
    const all = withSplits({}, "20261204", new Map([["101", [{ id: "a", amount: 600 }, { id: "a", amount: 400 }]]]), "20261204");
    expect(splitsOn(all, "20261204").get("101")).toEqual([{ id: "a", amount: 600 }, { id: "a", amount: 400 }]);
    expect(splitsOn(all, "20261211").size).toBe(0);
  });
  it("나누지 않기로 비우면 그 지급일을 지우고, 90일 넘게 지난 지급일은 뺌", () => {
    let all = withSplits({}, "20260801", new Map([["1", [{ id: "a", amount: 1 }, { id: "b", amount: 1 }]]]), "20260801");
    all = withSplits(all, "20261204", new Map([["101", [{ id: "a", amount: 1 }, { id: "b", amount: 2 }]]]), "20261204");
    expect(Object.keys(all)).toEqual(["20261204"]);
    expect(withSplits(all, "20261204", new Map(), "20261204")).toEqual({});
  });
  it("모양이 틀린 값은 버림(계좌번호 같은 다른 칸도 버림)", () => {
    expect(readSavedSplits({ "20261204": { "101": [{ id: "a", amount: 5, number: "110-1" }, { id: 3 }] }, bad: {}, "20261211": { "1": "x" } }))
      .toEqual({ "20261204": { "101": [{ id: "a", amount: 5 }] } });
    expect(readSavedSplits(null)).toEqual({});
  });
  it("되살린 나누기로 파일 줄이 나눠지고, 지급액이 바뀌면 막음", () => {
    const file = importBook(emptyAccounts(), readAccountBook("거래처코드,거래처,은행,계좌번호,예금주\n101,가상무대,신한,100-000-000001,가상무대"), "2026-12-01T00:00:00.000Z").file;
    const id = file.accounts[0]!.id;
    const all = withSplits({}, "20261204", new Map([["101", [{ id, amount: 600 }, { id, amount: 400 }]]]), "20261204");
    const pk = (amount: number): TransferPick => ({ id: "x", key: "x", sig: "x", date: "20261204", tradeCode: "101", tradeName: "가상무대", itemName: "외주비", amount });
    const back = readSavedSplits(JSON.parse(JSON.stringify(all)));
    expect(buildTransfer([pk(1000)], bookOf(file), splitsOn(back, "20261204")).lines.map((l) => l.amount)).toEqual([600, 400]);
    const r = buildTransfer([pk(1200)], bookOf(file), splitsOn(back, "20261204"));
    expect(r.lines).toEqual([]);
    expect(r.blocked[0]!.kind).toBe("split");
  });
});
