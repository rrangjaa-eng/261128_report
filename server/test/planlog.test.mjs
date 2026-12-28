import { describe, it, expect } from "vitest";
import { gzipSync } from "node:zlib";
import { extractPlan, mergeSnap, emptyLog, lineKey, makePlanLog, PLANLOG } from "../planlog.mjs";

const row = (trade, origin, day, amt, fitem = "102") => ({ cd_trade: trade, nm_trade: "거래처" + trade, cd_fitem: fitem, da_fplan: day, mn_fplan: amt, rmk_fplan: `매입 - ${trade.padStart(10, "0")}-${origin}-[지급예정일:x]` });
const bk = (at, months, det, madeAt = at) => ({
  kind: "report-261128-backup", version: 1, madeAt, uploads: {},
  extension: {
    wehago_plan: { parts: Object.fromEntries(months.map(([ym, items]) => [`gisu=2&date=${ym}`, { at, rows: items.map(([f, io]) => ({ cd_fitem: f, yn_inout: io })) }])) },
    wehago_plan_detail: { parts: Object.fromEntries(Object.entries(det).map(([k, rows]) => [`gisu=2&date=${k.split("/")[0]}&cd_fitem=${k.split("/")[1]}`, { at, rows }])) },
  },
});

describe("자금계획 줄 열쇠", () => {
  it("비고의 원전표(거래처코드-일자+순번), 거래처코드가 줄과 다르면 없음", () => {
    expect(lineKey(row("101", "2026100603", "5", 1))).toBe("101-2026100603");
    expect(lineKey({ ...row("101", "2026100603", "5", 1), cd_trade: "202" })).toBeNull();
    expect(lineKey({ cd_trade: "101", rmk_fplan: "" })).toBeNull();
  });
});

describe("줄 기록 더하기", () => {
  const M = [["202612", [["102", "지급"]]], ["202701", [["102", "지급"]]]];
  it("처음 본 값, 바뀐 때만 한 줄, 받은 달에서 빠지면 없어짐", () => {
    const log = emptyLog();
    const s1 = extractPlan(bk("2026-12-01T00:00:00Z", M, { "202612/102": [row("101", "2026110101", "26", "1,000"), row("202", "2026110201", "26", 500)] }));
    expect(s1.lines["101-2026110101"]).toMatchObject({ d: "20261226", a: 1000, io: "지급" });
    mergeSnap(log, s1, s1.at);
    const s2 = extractPlan(bk("2026-12-02T00:00:00Z", M, { "202612/102": [row("101", "2026110101", "26", 1000)], "202701/102": [row("202", "2026110201", "30", 500)] }));
    mergeSnap(log, s2, s2.at);
    expect(log.lines["101-2026110101"].h).toHaveLength(1);
    expect(log.lines["202-2026110201"].h.map((e) => e[1])).toEqual(["20261226", "20270130"]);
    const s3 = extractPlan(bk("2026-12-03T00:00:00Z", M, { "202612/102": [] }));
    mergeSnap(log, s3, s3.at);
    expect(log.lines["101-2026110101"].x).toBe("2026-12-03T00:00:00Z");
    // 2027년 1월 102 는 목록에 있는데 상세 조각을 못 받음 → 없어졌는지 모름(적지 않음)
    expect(log.lines["202-2026110201"].x).toBeUndefined();
  });
  it("그 달을 받지 않은 수집에서는 없어짐으로 적지 않고, 다시 나타나면 기록을 이어 간다", () => {
    const log = emptyLog();
    const s1 = extractPlan(bk("t1", M, { "202612/102": [row("101", "2026110101", "26", 1000)] }));
    mergeSnap(log, s1, "t1");
    mergeSnap(log, extractPlan(bk("t2", [["202701", []]], {})), "t2");
    expect(log.lines["101-2026110101"].x).toBeUndefined();
    mergeSnap(log, extractPlan(bk("t3", M, { "202612/102": [] })), "t3");
    expect(log.lines["101-2026110101"].x).toBe("t3");
    mergeSnap(log, s1, "t4");
    expect(log.lines["101-2026110101"].x).toBeUndefined();
    expect(log.lines["101-2026110101"].h.map((e) => e[0])).toEqual(["t1", "t4"]);
  });
  it("달마다 자금계획을 처음 다 받은 시각을 남긴다. 자금항목 상세가 빠졌으면 다 받은 때로", () => {
    const log = emptyLog();
    mergeSnap(log, extractPlan(bk("t1", M, { "202612/102": [] })), "t1");
    expect(log.months).toEqual({ "202612": "t1" });
    mergeSnap(log, extractPlan(bk("t2", M, { "202612/102": [], "202701/102": [row("101", "2026110101", "5", 1)] })), "t2");
    expect(log.months).toEqual({ "202612": "t1", "202701": "t2" });
  });
  it("달을 적기 전의 기록은 그 달 줄이 처음 나온 때로 채운다", () => {
    const log = { version: 1, from: "t1", at: "t1", last: "", lines: { "9-2026110101": { t: "9", tn: "", f: "102", io: "지급", h: [["t1", "20261226", 1], ["t3", "20270105", 1]] } } };
    mergeSnap(log, extractPlan(bk("t4", [...M, ["202702", []]], { "202612/102": [], "202701/102": [] })), "t4");
    expect(log.months).toEqual({ "202612": "t1", "202701": "t3", "202702": "t4" });
  });
  it("0원 줄은 넣지 않는다", () => {
    expect(Object.keys(extractPlan(bk("t", M, { "202612/102": [row("101", "2026110101", "26", 0)] })).lines)).toEqual([]);
  });
});

function fakeBucket(objs) {
  let gen = 1;
  const fetchFn = async (url, init = {}) => {
    if (url.includes("/o?prefix=")) return { ok: true, status: 200, json: async () => ({ items: Object.keys(objs).filter((n) => n.startsWith("history/")).map((name) => ({ name })) }) };
    if (url.includes("/upload/")) {
      const q = new URLSearchParams(url.split("?")[1]);
      const cur = objs[q.get("name")];
      if (q.get("ifGenerationMatch") !== String(cur ? cur.gen : 0)) return { ok: false, status: 412 };
      objs[q.get("name")] = { gen: ++gen, text: init.body };
      return { ok: true, status: 200, json: async () => ({}) };
    }
    const name = decodeURIComponent(url.split("/o/")[1].split("?")[0]);
    const o = objs[name];
    if (!o) return { ok: false, status: 404 };
    if (name === PLANLOG) return { ok: true, status: 200, headers: { get: () => String(o.gen) }, text: async () => o.text };
    const body = gzipSync(Buffer.from(JSON.stringify(o)));
    return { ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) };
  };
  return makePlanLog({ bucket: "b", token: async () => "t", fetchFn, max: 1 });
}

describe("버킷 기록으로 채우기", () => {
  const M = [["202612", [["102", "지급"]]]];
  it("시각 기록만 차례로, 예전 자금계획을 가진 저장은 넘기고, 다음에는 새 기록만", async () => {
    const objs = {
      "history/2026-12-01T09-00-00.json.gz": bk("2026-12-01T00:00:00Z", M, { "202612/102": [row("101", "2026110101", "26", 1000)] }),
      "history/2026-12-01-edits.json.gz": bk("2026-12-01T00:00:00Z", M, {}),
      // 늦게 저장했지만 자금계획은 더 예전 것(다른 기기)
      "history/2026-12-01T10-00-00.json.gz": bk("2026-11-30T00:00:00Z", M, { "202612/102": [] }),
    };
    const pl = fakeBucket(objs);
    let r = await pl.get();
    expect(r.more).toBe(true);
    r = await pl.get();
    expect(r.status).toBe(200); expect(r.more).toBe(false);
    expect(r.log.lines["101-2026110101"].x).toBeUndefined();
    expect(r.log.last).toBe("history/2026-12-01T10-00-00.json.gz");
    objs["history/2026-12-02T09-00-00.json.gz"] = bk("2026-12-02T00:00:00Z", M, { "202612/102": [row("101", "2026110101", "26", 900)] });
    r = await pl.get();
    expect(r.log.lines["101-2026110101"].h.map((e) => e[2])).toEqual([1000, 900]);
    expect(JSON.parse(objs[PLANLOG].text).at).toBe("2026-12-02T00:00:00Z");
  });
});

describe("느림 고침(2026-12-04): 나눠 채우기·저장한 백업 바로 넣기", () => {
  const M = [["202612", [["102", "지급"]]]];
  function bucket(objs, opts) {
    let gen = 0;
    const calls = { backups: 0 };
    const fetchFn = async (url, init = {}) => {
      if (url.includes("?prefix=history")) return { ok: true, status: 200, json: async () => ({ items: Object.keys(objs).filter((n) => n.startsWith("history/")).map((name) => ({ name })) }) };
      if (url.includes("/upload/")) {
        const q = new URLSearchParams(url.split("?")[1]);
        const cur = objs[q.get("name")];
        if (q.get("ifGenerationMatch") !== String(cur ? cur.gen : 0)) return { ok: false, status: 412 };
        objs[q.get("name")] = { gen: ++gen, text: init.body };
        return { ok: true, status: 200, json: async () => ({}) };
      }
      const name = decodeURIComponent(url.split("/o/")[1].split("?")[0]);
      const o = objs[name];
      if (!o) return { ok: false, status: 404 };
      if (name === PLANLOG) return { ok: true, status: 200, headers: { get: () => String(o.gen) }, text: async () => o.text };
      if (opts.fail?.(name)) return { ok: false, status: opts.failStatus ?? 503 };
      calls.backups++;
      if (opts.broken?.(name)) return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([0x1f, 0x8b, 1, 2, 3]).buffer };
      const body = gzipSync(Buffer.from(JSON.stringify(o)));
      return { ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) };
    };
    return { pl: makePlanLog({ bucket: "b", token: async () => "t", fetchFn, ...opts }), calls };
  }
  it("한 요청은 정한 시간 안에서만 채우고(적어도 하나) 나머지는 more", async () => {
    const objs = {};
    for (let d = 1; d <= 4; d++) objs[`history/2026-12-0${d}T09-00-00.json.gz`] = bk(`2026-12-0${d}T00:00:00Z`, M, { "202612/102": [row("101", "2026110101", "26", 1000 + d)] });
    let t = 0;
    const { pl } = bucket(objs, { budgetMs: 15, now: () => (t += 10) });
    let r = await pl.get();
    expect(r.more).toBe(true);
    expect(r.log.last).toBe("history/2026-12-02T09-00-00.json.gz");
    while (r.more) r = await pl.get();
    expect(r.log.lines["101-2026110101"].h.map((e) => e[2])).toEqual([1001, 1002, 1003, 1004]);
  });
  it("저장 뒤: 기록이 바로 앞까지 차 있으면 넘겨받은 백업을 버킷에서 다시 받지 않고 넣는다", async () => {
    const objs = { "history/2026-12-01T09-00-00.json.gz": bk("2026-12-01T00:00:00Z", M, { "202612/102": [row("101", "2026110101", "26", 1000)] }) };
    const { pl, calls } = bucket(objs, {});
    await pl.get();
    const n0 = calls.backups;
    const b2 = bk("2026-12-02T00:00:00Z", M, { "202612/102": [row("101", "2026110101", "26", 900)] });
    objs["history/2026-12-02T09-00-00.json.gz"] = b2;
    await pl.after("history/2026-12-02T09-00-00.json.gz", b2);
    expect(calls.backups).toBe(n0);
    const log = JSON.parse(objs[PLANLOG].text);
    expect(log.last).toBe("history/2026-12-02T09-00-00.json.gz");
    expect(log.lines["101-2026110101"].h.map((e) => e[2])).toEqual([1000, 900]);
  });
  it("백업 읽기가 실패하면 그 기록을 건너뛰지 않고 멈춘다(다음 읽기 때 다시 시도)", async () => {
    const objs = {
      "history/2026-12-01T09-00-00.json.gz": bk("2026-12-01T00:00:00Z", M, { "202612/102": [row("101", "2026110101", "26", 1000)] }),
      "history/2026-12-02T09-00-00.json.gz": bk("2026-12-02T00:00:00Z", M, { "202612/102": [row("101", "2026110101", "26", 900)] }),
    };
    let fail = true;
    const { pl } = bucket(objs, { fail: (n) => fail && n.includes("12-02T") });
    let r = await pl.get();
    expect(r.log.last).toBe("history/2026-12-01T09-00-00.json.gz");
    expect(r.more).toBe(true);
    // 사후 검토(2026-12-17): 더 못 채워도 이미 채운 기록은 알림과 함께 돌려준다(502 로 화면이 기록을 못 보던 것).
    r = await pl.get();
    expect([r.status, r.more, r.log.last]).toEqual([200, false, "history/2026-12-01T09-00-00.json.gz"]);
    expect(r.warn).toContain("12-02T");
    fail = false;
    r = await pl.get();
    expect(r.status).toBe(200);
    expect(r.log.lines["101-2026110101"].h.map((e) => e[2])).toEqual([1000, 900]);
  });
  it("깨진 백업(압축·모양이 망가짐)은 다시 읽어도 같으므로 건너뛴 것으로 기록에 남기고 다음 기록으로 간다(사후 검토 2026-12-17)", async () => {
    const objs = {
      "history/2026-12-01T09-00-00.json.gz": bk("2026-12-01T00:00:00Z", M, { "202612/102": [row("101", "2026110101", "26", 1000)] }),
      "history/2026-12-02T09-00-00.json.gz": bk("2026-12-02T00:00:00Z", M, {}),
      "history/2026-12-03T09-00-00.json.gz": bk("2026-12-03T00:00:00Z", M, { "202612/102": [row("101", "2026110101", "26", 900)] }),
    };
    const { pl } = bucket(objs, { broken: (n) => n.includes("12-02T") });
    let r = await pl.get();
    while (r.more) r = await pl.get();
    expect(r.status).toBe(200);
    expect(r.log.last).toBe("history/2026-12-03T09-00-00.json.gz");
    expect(r.log.skipped.map((x) => x.name)).toEqual(["history/2026-12-02T09-00-00.json.gz"]);
    expect(r.log.lines["101-2026110101"].h.map((e) => e[2])).toEqual([1000, 900]);
    // 건너뛴 백업은 화면에 알림으로 보인다(남기기만 하고 안 보이던 것, 검토 2026-12-17).
    expect(r.warn).toContain("건너뛴 백업 1개");
  });
  it("권한 실패(401·403)는 망가진 백업이 아니므로 건너뛰지 않고 멈춘다(권한을 고치면 다시 읽게)", async () => {
    const objs = {
      "history/2026-12-01T09-00-00.json.gz": bk("2026-12-01T00:00:00Z", M, { "202612/102": [row("101", "2026110101", "26", 1000)] }),
      "history/2026-12-02T09-00-00.json.gz": bk("2026-12-02T00:00:00Z", M, { "202612/102": [row("101", "2026110101", "26", 900)] }),
    };
    const { pl } = bucket(objs, { fail: (n) => n.includes("12-02T"), failStatus: 403 });
    let r = await pl.get();
    r = await pl.get();
    expect(r.log.last).toBe("history/2026-12-01T09-00-00.json.gz");
    expect(r.log.skipped).toBeUndefined();
  });
  it("저장 뒤: 기록이 아직 없거나 밀려 있으면 아무것도 안 함(화면이 열 때 차례로 채움)", async () => {
    const objs = { "history/2026-12-01T09-00-00.json.gz": bk("2026-12-01T00:00:00Z", M, {}) };
    const { pl, calls } = bucket(objs, {});
    await pl.after("history/2026-12-01T09-00-00.json.gz", objs["history/2026-12-01T09-00-00.json.gz"]);
    expect(objs[PLANLOG]).toBeUndefined();
    expect(calls.backups).toBe(0);
  });
});

describe("읽은 마지막 기록(기록 정리용)", () => {
  it("planlog.json 의 last, 없으면 빈 글자", async () => {
    const mk = (status, body) => makePlanLog({ bucket: "bk", token: async () => "t", fetchFn: async () => ({ ok: status === 200, status, text: async () => JSON.stringify(body), headers: { get: () => "5" } }) });
    expect(await mk(200, { ...emptyLog(), last: "history/2026-12-01T00-00-00.json.gz" }).last()).toBe("history/2026-12-01T00-00-00.json.gz");
    expect(await mk(404, null).last()).toBe("");
  });
});
