import { describe, it, expect } from "vitest";
import { gzipSync } from "node:zlib";
import { isObj, listNames, jsonHistoryName, worklogHistoryName } from "../worklog.mjs";
import { accountsHistoryName } from "../accounts.mjs";
import { HISTORY_NAME, SNAPSHOT_NAME, historyName, editsName, unzipJson } from "../cloudsave.mjs";

// 버킷 도우미는 서버 한 곳(중복 계산 묶음 12-다): 목록 쪽 넘기기·압축 풀기·기록 이름.
describe("버킷 도우미 한 곳", () => {
  it("목록은 쪽을 넘기며 모두 모은다(fields 그대로)", async () => {
    const urls = [];
    const fetchFn = async (u) => { urls.push(u); return { ok: true, json: async () => (u.includes("pageToken=p2") ? { items: [{ name: "history/b" }] } : { items: [{ name: "history/a" }], nextPageToken: "p2" }) }; };
    const items = await listNames({ fetchFn, bucket: "bk", auth: "Bearer x", prefix: "history/", fields: "items(name%2Cupdated)", what: "기록 목록" });
    expect(items.map((i) => i.name)).toEqual(["history/a", "history/b"]);
    expect(urls[0]).toContain("/storage/v1/b/bk/o?prefix=history%2F&fields=items(name%2Cupdated),nextPageToken");
    await expect(listNames({ fetchFn: async () => ({ ok: false, status: 500 }), bucket: "bk", auth: "", prefix: "history/", what: "목록" })).rejects.toThrow("목록 실패(500)");
  });
  it("압축이든 아니든 JSON 으로 읽는다", async () => {
    expect(await unzipJson(gzipSync(Buffer.from('{"a":1}')))).toEqual({ a: 1 });
    expect(await unzipJson(Buffer.from('{"a":2}'))).toEqual({ a: 2 });
  });
  it("기록 이름 규칙: 만드는 함수와 읽는 정규식이 같은 곳", () => {
    const now = new Date("2026-12-17T03:04:05.678Z");
    expect(SNAPSHOT_NAME.test(historyName(now))).toBe(true);
    expect(HISTORY_NAME.test(historyName(now)) && HISTORY_NAME.test(editsName(now))).toBe(true);
    expect(SNAPSHOT_NAME.test(editsName(now))).toBe(false);
    expect(HISTORY_NAME.exec(editsName(now))[1]).toBe("2026-12");
    expect(jsonHistoryName("worklog", now)).toBe(worklogHistoryName(now));
    expect(accountsHistoryName(now)).toBe(jsonHistoryName("accounts", now));
    expect(isObj({}) && !isObj([]) && !isObj(null)).toBe(true);
  });
});
