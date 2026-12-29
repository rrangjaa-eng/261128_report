import { WORKLOG_FORMAT } from "../../../server/worklog-format.mjs";
import { describe, expect, it } from "vitest";
import { memoryBackend } from "../localstore";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { makeWorklogStore, mergeWorklog } from "./store";
import { copyReport, newReport } from "./draft";

const e = (id: string, at: string, text = id): Entry => ({ id, date: "2099-01-01", area: "기타", text, qty: [], createdAt: at, updatedAt: at });
describe("일지 저장(테스트 자료)", () => {
  it("한 번 읽은 뒤 끊기면 이번에는 새로 읽지 못했다고 돌려준다(백업에 옛 일지를 최신처럼 담지 않게)", async () => {
    let down = false;
    const fake = (async () => { if (down) throw new TypeError("끊김"); return new Response(JSON.stringify({ data: { ...emptyWorklog(), entries: [e("s", "t1")] }, generation: "1" }), { status: 200 }); }) as unknown as typeof fetch;
    const st = makeWorklogStore(memoryBackend(), fake);
    expect((await st.load()).fresh).toBe(true);
    down = true;
    expect(await st.load()).toMatchObject({ read: true, fresh: false });
  });
  it("합치기: id 별로 나중에 고친 것", () => {
    const a: Worklog = { ...emptyWorklog(), entries: [e("1", "t1", "옛"), e("2", "t1")] };
    const b: Worklog = { ...emptyWorklog(), entries: [e("1", "t2", "새"), e("3", "t2")] };
    expect(mergeWorklog(a, b).entries.map((x) => x.text).sort()).toEqual(["2", "3", "새"]);
  });
  it("409면 서버본과 합쳐 다시 보낸다", async () => {
    let server: { data: Worklog; gen: number } = { data: { ...emptyWorklog(), entries: [e("s", "t1")] }, gen: 5 };
    const fake = (async (_u: string, o?: RequestInit) => {
      if (!o?.method) return new Response(JSON.stringify({ data: server.data, generation: "4" }), { status: 200 });
      const g = (o.headers as Record<string, string>)["x-worklog-generation"];
      if (g !== String(server.gen)) return new Response(JSON.stringify({ data: server.data, generation: String(server.gen) }), { status: 409 });
      server = { data: JSON.parse(String(o.body)), gen: server.gen + 1 };
      return new Response(JSON.stringify({ generation: String(server.gen) }), { status: 200 });
    }) as typeof fetch;
    const st = makeWorklogStore(memoryBackend(), fake);
    const { wl, read } = await st.load();
    expect(read).toBe(true);
    const r = await st.save({ ...wl, entries: [...wl.entries, e("m", "t2")] });
    expect(r.note).toContain("합쳐");
    expect(server.data.entries.map((x) => x.id).sort()).toEqual(["m", "s"]);
  });
  // 코덱스 검토 화면 틀 H07(2026-12-16): A를 보내는 중 B를 적었고 A가 409를 받아도, 합친 결과에 B가 남는다.
  it.each(["2027-01-04", "2030-12-31"])("저장 충돌 중에 새로 적은 일지를 잃지 않는다(%s)", async (day) => {
    const ed = (id: string, at: string): Entry => ({ ...e(id, at), date: day });
    let server: { data: Worklog; gen: number } = { data: { ...emptyWorklog(), entries: [ed("s", "t1")] }, gen: 5 };
    let firstPut = true, release!: () => void, started!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const putStarted = new Promise<void>((r) => { started = r; });
    const fake = (async (_u: string, o?: RequestInit) => {
      if (!o?.method) return new Response(JSON.stringify({ data: server.data, generation: "4" }), { status: 200 });
      if (firstPut) { firstPut = false; started(); await gate; }
      const g = (o.headers as Record<string, string>)["x-worklog-generation"];
      if (g !== String(server.gen)) return new Response(JSON.stringify({ data: server.data, generation: String(server.gen) }), { status: 409 });
      server = { data: JSON.parse(String(o.body)), gen: server.gen + 1 };
      return new Response(JSON.stringify({ generation: String(server.gen) }), { status: 200 });
    }) as typeof fetch;
    const st = makeWorklogStore(memoryBackend(), fake);
    const { wl } = await st.load();
    const a = { ...wl, entries: [...wl.entries, ed("A", "t2")] };
    const pa = st.save(a);
    await putStarted;
    const pb = st.save({ ...a, entries: [...a.entries, ed("B", "t3")] });   // A 를 보내는 중에 B 를 적음
    release();
    await pa; await pb;
    expect(server.data.entries.map((x) => x.id).sort()).toEqual(["A", "B", "s"]);
    expect(st.current().entries.map((x) => x.id).sort()).toEqual(["A", "B", "s"]);
  });
  // 코드 검토 I-5(2026-12-28): 서버 것을 합쳐 다시 보내는 사이 화면이 또 저장해도, 화면이 아직 못 본 다른 PC 일지가 사라지지 않는다.
  it.each(["합쳐 보내기가 성공", "합쳐 보내기도 실패"])("받아 합친 다른 PC 일지는 화면이 받기 전에 온 저장에도 남는다: %s", async (how) => {
    let server = { data: { ...emptyWorklog(), entries: [e("s", "t1")] } as Worklog, gen: 5 }, puts = 0, release!: () => void, started!: () => void;
    const gate = new Promise<void>((r) => { release = r; }), second = new Promise<void>((r) => { started = r; });
    const fake = (async (_u: string, o?: RequestInit) => {
      if (!o?.method) return Response.json({ data: emptyWorklog(), generation: "4" });
      if (++puts === 2) { started(); await gate; if (how.endsWith("실패")) throw new Error("끊김"); }
      if ((o.headers as Record<string, string>)["x-worklog-generation"] !== String(server.gen)) return Response.json({ data: server.data, generation: String(server.gen) }, { status: 409 });
      server = { data: JSON.parse(String(o.body)), gen: server.gen + 1 }; return Response.json({ generation: String(server.gen) });
    }) as typeof fetch;
    const st = makeWorklogStore(memoryBackend(), fake), { wl } = await st.load(), a = { ...wl, entries: [e("A", "t2")] };
    const pa = st.save(a); await second;   // 서버 것(s)을 합쳐 다시 보내는 중
    const pb = st.save({ ...a, entries: [...a.entries, e("B", "t3")] }); release(); await pa; const r = await pb;
    for (const x of [server.data, r.wl, st.current()]) expect(x.entries.map((y) => y.id).sort()).toEqual(["A", "B", "s"]);
    const less = { ...r.wl, dismissed: ["x"] }; await st.save(less); await st.save({ ...less, dismissed: [] }); expect(server.data.dismissed ?? []).toEqual([]);   // 화면이 받은 뒤에는 화면 것 그대로
  });
  it("읽는 사이 화면이 저장한 것과 읽은 것이 모두 남는다", async () => {
    let server = { data: { ...emptyWorklog(), entries: [e("s", "t1")] } as Worklog, gen: 5 }, release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    const fake = (async (_u: string, o?: RequestInit) => {
      if (!o?.method) { const now = structuredClone(server); await gate; return Response.json({ data: now.data, generation: String(now.gen) }); }
      if ((o.headers as Record<string, string>)["x-worklog-generation"] !== String(server.gen)) return Response.json({ data: server.data, generation: String(server.gen) }, { status: 409 });
      server = { data: JSON.parse(String(o.body)), gen: server.gen + 1 }; return Response.json({ generation: String(server.gen) });
    }) as typeof fetch;
    const st = makeWorklogStore(memoryBackend(), fake), l = st.load(), s = st.save({ ...emptyWorklog(), entries: [e("A", "t2")] }); release();
    expect((await l).wl.entries.map((x) => x.id).sort()).toEqual(["A", "s"]); await s; expect(server.data.entries.map((x) => x.id).sort()).toEqual(["A", "s"]);
  });
  // 코드 검토 C1(2026-12-28): 사이트를 열며 안 보낸 일지를 다시 보내는 사이에 적은 것이, 받은 일지와 안 보낸 일지를 지우던 것.
  it.each(["보내짐", "못 보냄", "못 읽음"])("사이트를 열며 안 보낸 일지를 다시 보내는 사이에 새로 적어도 모두 남는다(%s)", async (how) => {
    const backend = memoryBackend(), old = makeWorklogStore(backend, (async () => new Response("{}", { status: 503 })) as typeof fetch);
    await old.save({ ...emptyWorklog(), entries: [e("안보냄", "t1")] });
    let data: Worklog = { ...emptyWorklog(), entries: [e("서버", "t1")] }, gen = 5, held = false, release!: () => void, started!: () => void;
    const gate = new Promise<void>((r) => { release = r; }), busy = new Promise<void>((r) => { started = r; }), hold = async () => { held = true; started(); await gate; };
    const st = makeWorklogStore(backend, (async (_u: string, o?: RequestInit) => {
      if (!o?.method) { if (how === "못 읽음") { if (!held) await hold(); return new Response("{}", { status: 503 }); } return new Response(JSON.stringify({ data, generation: String(gen) })); }
      if (!held) { await hold(); if (how === "못 보냄") return new Response("{}", { status: 503 }); }
      if ((o.headers as Record<string, string>)["x-worklog-generation"] !== String(gen)) return new Response(JSON.stringify({ data, generation: String(gen) }), { status: 409 });
      data = JSON.parse(String(o.body)); gen++; return new Response(JSON.stringify({ generation: String(gen) }));
    }) as typeof fetch);
    const loading = st.load(); await busy;
    const saving = st.save({ ...emptyWorklog(), entries: [e("새로", "t2")] });   // 화면은 아직 빈 일지다
    release(); await loading; const { wl } = await saving, all = ["새로", "서버", "안보냄"];
    expect(data.entries.map((x) => x.id).sort()).toEqual(all); expect(wl.entries.map((x) => x.id).sort()).toEqual(all);
  });
  it("못 읽었거나 못 보낸 것이 있는지, 지금 보내는 중인지 알려 준다(저절로 다시 보내기·창 닫기 확인)", async () => {
    let up = false, release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    const st = makeWorklogStore(memoryBackend(), (async (_u: string, o?: RequestInit) => {
      if (!up) throw new Error("끊김");
      if (o?.method) await gate;
      return Response.json({ data: null, generation: "1" });
    }) as typeof fetch);
    expect([st.behind(), st.sending()]).toEqual([false, false]);      // 아직 읽어 보기 전
    await st.load(); expect(st.behind()).toBe(true);                   // 못 읽음
    await st.save({ ...emptyWorklog(), entries: [e("x", "t")] }); expect([st.behind(), st.sending()]).toEqual([true, false]);
    up = true; const l = st.load(); await new Promise((r) => { setTimeout(r, 5); });
    expect(st.sending()).toBe(true); release(); await l;
    expect([st.behind(), st.sending()]).toEqual([false, false]);
  });
  it("서버가 안 되면 이 브라우저에 남기고 다음에 보낸다", async () => {
    const b = memoryBackend();
    const down = (async () => { throw new Error("끊김"); }) as typeof fetch;
    const st = makeWorklogStore(b, down);
    await st.load();
    const r = await st.save({ ...emptyWorklog(), entries: [e("x", "t")] });
    expect(r.note).toContain("못 보냈습니다");
    let put: Worklog | null = null;
    const up = (async (_u: string, o?: RequestInit) => {
      if (!o?.method) return new Response(JSON.stringify({ data: null, generation: "0" }), { status: 200 });
      put = JSON.parse(String(o.body)); return new Response(JSON.stringify({ generation: "1" }), { status: 200 });
    }) as typeof fetch;
    const st2 = makeWorklogStore(b, up);
    expect((await st2.load()).note).toContain("안 보낸 일지");
    expect(put!.entries[0]!.id).toBe("x");
  });
  // 3차 검토(2026-12-29): 저절로 다시 읽기가 메모리에만 남은 일지를 서버 것으로 덮던 것.
  it("서버에도 이 브라우저에도 못 남긴 일지는, 연결이 돌아와 다시 읽을 때 서버 것과 합쳐 보낸다", async () => {
    let up = true, server = { data: { ...emptyWorklog(), entries: [e("s", "t1")] } as Worklog, gen: 1 };
    const b = memoryBackend(), full = { ...b, get: b.get, set: async () => { throw new Error("자리 없음"); }, update: async () => { throw new Error("자리 없음"); } } as unknown as typeof b;
    const st = makeWorklogStore(full, (async (_u: string, o?: RequestInit) => {
      if (!up) throw new Error("끊김");
      if (o?.method) server = { data: JSON.parse(String(o.body)), gen: server.gen + 1 };
      return Response.json({ ...(o?.method ? {} : { data: server.data }), generation: String(server.gen) });
    }) as typeof fetch);
    const { wl } = await st.load();
    up = false;
    expect((await st.save({ ...wl, entries: [...wl.entries, e("x", "t2")] })).note).toContain("이 창을 닫기 전에");
    up = true;
    const r = await st.load();
    for (const w of [r.wl, st.current(), server.data]) expect(w.entries.map((x) => x.id).sort()).toEqual(["s", "x"]);
    expect(st.behind()).toBe(false);
  });
  it("못 보낸 일지를 다른 탭이 대신 보냈으면 다시 읽은 뒤 더 되풀이하지 않는다", async () => {
    let up = false, server = { data: emptyWorklog() as Worklog, gen: 1 };
    const b = memoryBackend(), f = (async (_u: string, o?: RequestInit) => {
      if (!up) throw new Error("끊김");
      if (o?.method) server = { data: JSON.parse(String(o.body)), gen: server.gen + 1 };
      return Response.json({ ...(o?.method ? {} : { data: server.data }), generation: String(server.gen) });
    }) as typeof fetch;
    const one = makeWorklogStore(b, f), two = makeWorklogStore(b, f);
    await one.load(); await one.save({ ...emptyWorklog(), entries: [e("x", "t")] });
    up = true;
    await two.load(); expect(two.behind()).toBe(false);
    const r = await one.load();
    expect([one.behind(), r.wl.entries.length, server.data.entries.length]).toEqual([false, 1, 1]);
  });
  // 사후 검토(2026-12-17): 이 브라우저에 남긴 안 보낸 일지를 못 읽었으면 지우지 않고 알린다(저장 성공 뒤 지워 일지를 잃던 것).
  it("안 보낸 일지를 못 읽었으면 저장해도 지우지 않고 알린다", async () => {
    const b = memoryBackend();
    await b.set("worklogUnsent", { wl: { ...emptyWorklog(), entries: [e("x", "t")] } });
    let reads = 0;
    const flaky = { get: async (k: string) => { if (k === "worklogUnsent" && reads++ === 0) throw new Error("읽기 실패"); return b.get(k); }, set: b.set };
    const ok = (async (_u: string, o?: RequestInit) => new Response(JSON.stringify(o?.method ? { generation: "1" } : { data: null, generation: "0" }), { status: 200 })) as typeof fetch;
    const st = makeWorklogStore(flaky, ok);
    expect((await st.load()).note).toContain("안 보낸 일지를 읽지 못했습니다");
    await st.save({ ...emptyWorklog(), entries: [e("y", "t")] });
    expect((await b.get("worklogUnsent") as { wl: Worklog }).wl.entries.map((x) => x.id)).toEqual(["x"]);
  });
  // 검토(2026-12-17): 못 읽은 안 보낸 일지가 있는데 서버 저장이 실패하면, 지금 일지로 그 자리를 덮어써 잃던 것.
  describe("못 읽은 안 보낸 일지가 있는데 서버에도 못 보내면", () => {
    const down = (async () => { throw new Error("끊김"); }) as typeof fetch;
    it("다시 읽히면 합쳐서 남긴다", async () => {
      const b = memoryBackend();
      await b.set("worklogUnsent", { wl: { ...emptyWorklog(), entries: [e("x", "t")] } });
      let reads = 0;
      const flaky = { get: async (k: string) => { if (k === "worklogUnsent" && reads++ === 0) throw new Error("읽기 실패"); return b.get(k); }, set: b.set };
      const st = makeWorklogStore(flaky, down);
      await st.load();
      const r = await st.save({ ...emptyWorklog(), entries: [e("y", "t")] });
      expect(r.note).toContain("이 브라우저에 두었다가");
      expect((await b.get("worklogUnsent") as { wl: Worklog }).wl.entries.map((x) => x.id).sort()).toEqual(["x", "y"]);
    });
    it("여전히 못 읽으면 덮어쓰지 않고 그렇게 알린다", async () => {
      const b = memoryBackend();
      await b.set("worklogUnsent", { wl: { ...emptyWorklog(), entries: [e("x", "t")] } });
      const broken = { get: async (k: string) => { if (k === "worklogUnsent") throw new Error("읽기 실패"); return b.get(k); }, set: b.set };
      const st = makeWorklogStore(broken, down);
      await st.load();
      const r = await st.save({ ...emptyWorklog(), entries: [e("y", "t")] });
      expect(r.note).toContain("이 브라우저에도 남기지 못했습니다");
      expect((await b.get("worklogUnsent") as { wl: Worklog }).wl.entries.map((x) => x.id)).toEqual(["x"]);
    });
    it("모양이 이상한 옛 것은 따로 옮겨 두고 지금 일지를 남긴다", async () => {
      const b = memoryBackend();
      await b.set("worklogUnsent", { wl: { bad: true } });
      const st = makeWorklogStore(b, down);
      await st.load();
      expect((await st.save({ ...emptyWorklog(), entries: [e("y", "t")] })).note).toContain("따로 옮겨 두었습니다");
      expect((await b.get("worklogUnsent") as { wl: Worklog }).wl.entries.map((x) => x.id)).toEqual(["y"]);
      expect(await b.get("worklogUnsentUnreadable")).toEqual([{ wl: { bad: true } }]);
    });
  });
  it("서버에도 못 보내고 이 브라우저에도 못 남기면 그렇게 알린다", async () => {
    const down = (async () => { throw new Error("끊김"); }) as typeof fetch;
    const st = makeWorklogStore({ get: async () => undefined, set: async () => { throw new Error("가득 참"); } }, down);
    await st.load();
    const r = await st.save({ ...emptyWorklog(), entries: [e("x", "t")] });
    expect(r.note).toContain("이 브라우저에도 남기지 못했습니다");
  });
  it("확정본은 다른 기기의 늦은 초안 고침과 합쳐도 확정으로 남는다", () => {
    const base = { id: "r1", kind: "month", start: "2099-01-01", end: "2099-01-31", generatedAt: "t1", items: [], edits: {} } as never as Worklog["reports"][number];
    const conf = { ...base, confirmed: { at: "t2", html: "<p>끝</p>" } } as Worklog["reports"][number];
    const late = { ...base, edits: { x: { text: "고침", at: "t3" } } } as never as Worklog["reports"][number];
    const m = mergeWorklog({ ...emptyWorklog(), reports: [conf] }, { ...emptyWorklog(), reports: [late] });
    expect(m.reports[0]!.confirmed?.at).toBe("t2");
    expect(mergeWorklog({ ...emptyWorklog(), reports: [late] }, { ...emptyWorklog(), reports: [conf] }).reports[0]!.confirmed?.at).toBe("t2");
  });
  it("서버 일지 모양이 이상하면 덮어쓰지 않고 이 브라우저에 남긴다", async () => {
    let puts = 0;
    const bad = (async (_u: string, o?: RequestInit) => {
      if (!o?.method) return new Response(JSON.stringify({ data: { 이상한: 1 }, generation: "7" }), { status: 200 });
      puts++; return new Response(JSON.stringify({ data: { 이상한: 1 }, generation: "7" }), { status: 409 });
    }) as typeof fetch;
    const st = makeWorklogStore(memoryBackend(), bad);
    const r0 = await st.load();
    expect(r0.note).toContain("못 읽었습니다");
    expect(r0.read).toBe(false);   // 경영 살핌이 빈 일지를 0건으로 보이지 않게(ui current() = null)
    const r = await st.save({ ...emptyWorklog(), entries: [e("n", "t")] });
    expect(r.note).toContain("못 보냈습니다");
    expect(puts).toBe(1);
  });
});

describe("저장 꼴이 옛것인 창(배포 전에 열어 둔 창)", () => {
  it("저장할 때 저장 꼴의 판을 보낸다. 서버가 받지 않아도 적은 것은 이 브라우저에 남고, 새로 고친 창이 서버 것과 합쳐 보낸다", async () => {
    let need = WORKLOG_FORMAT + 1, server: { data: Worklog; gen: number } = { data: { ...emptyWorklog(), entries: [e("s", "t1")] }, gen: 5 };
    const fake = (async (_u: string, o?: RequestInit) => {
      if (!o?.method) return Response.json({ data: server.data, generation: String(server.gen) });
      const h = o.headers as Record<string, string>;
      if (!(Number(h["x-worklog-format"]) >= need)) return Response.json({ error: "새로 고쳐 주세요" }, { status: 426 });
      if (h["x-worklog-generation"] !== String(server.gen)) return Response.json({ data: server.data, generation: String(server.gen) }, { status: 409 });
      server = { data: JSON.parse(String(o.body)), gen: server.gen + 1 }; return Response.json({ generation: String(server.gen) });
    }) as typeof fetch;
    const db = memoryBackend(), stale = makeWorklogStore(db, fake), { wl } = await stale.load();
    const r = await stale.save({ ...wl, entries: [...wl.entries, e("a", "t2")] });
    expect(r.note).toContain("새로 고쳐 주세요"); expect(r.wl.entries.map((x) => x.id)).toContain("a"); expect(server.gen).toBe(5);
    server = { data: { ...server.data, entries: [...server.data.entries, e("b", "t3")] }, gen: 6 }; need = WORKLOG_FORMAT;
    expect((await makeWorklogStore(db, fake).load()).wl.entries.map((x) => x.id).sort()).toEqual(["a", "b", "s"]); expect(server.data.entries).toHaveLength(3);
  });
});

describe("처음에 못 읽은 일지", () => {
  it("저장하며 서버 것과 합쳐지면 읽은 것으로 알린다. 못 보냈으면 그대로 못 읽음", async () => {
    let up = false;
    const fake = (async (_u: string, o?: RequestInit) => {
      if (!up) return new Response("{}", { status: 502 });
      const g = (o!.headers as Record<string, string>)["x-worklog-generation"];
      return g === "5" ? new Response(JSON.stringify({ generation: "6" }), { status: 200 }) : new Response(JSON.stringify({ data: { ...emptyWorklog(), entries: [e("s", "t1")] }, generation: "5" }), { status: 409 });
    }) as typeof fetch;
    const st = makeWorklogStore(memoryBackend(), fake);
    expect((await st.load()).read).toBe(false);
    expect((await st.save({ ...emptyWorklog(), entries: [e("a", "t2")] })).read).toBe(false);
    up = true;
    const r = await st.save(st.current());
    expect(r.read).toBe(true); expect(r.wl.entries.map((x) => x.id).sort()).toEqual(["a", "s"]);
  });
});

describe("일괄 입력분 시각(테스트 자료)", () => {
  it("서버에서 읽을 때 imp26- 일지의 일괄 시각을 일한 날로 바로잡는다", async () => {
    const BAD = "2026-12-11T12:00:00.000Z";
    const data = { ...emptyWorklog(), entries: [{ ...e("imp26-1", BAD), date: "2026-04-01" }] };
    const fake = (async () => new Response(JSON.stringify({ data, generation: "1" }), { status: 200 })) as typeof fetch;
    const { wl } = await makeWorklogStore(memoryBackend(), fake).load();
    expect(wl.entries[0]!.createdAt).toBe("2026-04-01T00:00:00.000Z");
  });
});

describe("눈여겨볼 일 고르기도 합칠 때 남는다(검토 2026-12-25)", () => {
  it("나중에 고른 쪽이 이기고, 고친 새 판에도 이어진다", () => {
    const wl = { ...emptyWorklog(), entries: [e("a", "2099-01-01T00:00:00Z")] }, r = newReport(wl, "week", "2099-01-01", "r", "2099-01-02T00:00:00Z");
    const mine = { ...r, dutyPicks: { 총무: ["a"] }, dutyAt: "2099-01-03T00:00:00Z" };
    for (const m of [mergeWorklog({ ...wl, reports: [r] }, { ...wl, reports: [mine] }), mergeWorklog({ ...wl, reports: [mine] }, { ...wl, reports: [r] })]) expect(m.reports[0]!.dutyPicks).toEqual({ 총무: ["a"] });
    expect(copyReport(mine, { ...wl, reports: [mine] }, "r2", "2099-01-04T00:00:00Z").dutyPicks).toEqual({ 총무: ["a"] });
  });
});
