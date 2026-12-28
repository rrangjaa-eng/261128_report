// 실제 서버에 접근하지 않고 브라우저 하나의 두 창과 서버 응답 순서를 재현한다.
import { describe, expect, it } from "vitest";
import { memoryBackend } from "../localstore";
import { importWorklog } from "./importFile";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { makeWorklogStore, mergeWorklog } from "./store";
import { syncNextTodos } from "./todos";

const entry = (id: string): Entry => ({ id, date: "2024-02-29", area: "기타", text: id, qty: [], createdAt: "t2", updatedAt: "t2" });
const log = (...names: string[]): Worklog => ({ ...emptyWorklog(), entries: names.map(entry) });
const ids = (w: Worklog) => w.entries.map((e) => e.id).sort();
const down = async () => { throw Error("통신 끊김"); };
const online = (data = emptyWorklog()): typeof fetch => async (_, o) => {
  if (o?.method) data = JSON.parse(String(o.body));
  return Response.json({ data, generation: "1" });
};

describe("두 창의 미전송 일지", () => {
  for (const connected of [false, true]) it(`첫 창의 미전송 뒤 두 번째 창 저장 ${connected ? "성공" : "실패"} → 재시작해도 둘 다 남는다`, async () => {
    const db = memoryBackend(), server = online();
    const a = makeWorklogStore(db, down), b = makeWorklogStore(db, connected ? server : down);
    await Promise.all([a.load(), b.load()]);
    await a.save(log("a"));
    await b.save(log("b"));
    const retry = await makeWorklogStore(db, server).load();
    expect(ids(retry.wl)).toEqual(["a", "b"]);
    expect(await db.get("worklogUnsent")).toBeUndefined();
  });
  it("두 창에서 동시에 통신이 끊겨도 대기 중인 두 기록을 모두 복구한다", async () => {
    const db = memoryBackend(), a = makeWorklogStore(db, down), b = makeWorklogStore(db, down);
    await Promise.all([a.load(), b.load()]);
    await Promise.all([a.save(log("a")), b.save(log("b"))]);
    expect(ids((await makeWorklogStore(db, online()).load()).wl)).toEqual(["a", "b"]);
  });
  it("전송 중 다른 창이 추가한 미전송 기록은 앞선 성공 응답이 지우지 않는다", async () => {
    const db = memoryBackend(), server = online();
    await makeWorklogStore(db, down).save(log("a"));
    const b = makeWorklogStore(db, down);
    const retry = makeWorklogStore(db, async (u, o) => {
      if (o?.method) await b.save(log("b"));
      return server(u, o);
    });
    await retry.load();
    expect(ids((await makeWorklogStore(db, server).load()).wl)).toEqual(["a", "b"]);
  });
});

describe("옛 일괄 입력 줄을 바꾸다가 다른 기기와 부딪힐 때(2026-12-28)", () => {
  const AT = "2026-12-11T12:00:00.000Z";
  const old = (id: string, o: Partial<Entry> = {}): Entry => ({ ...entry(id), createdAt: AT, updatedAt: AT, ...o });
  const swapped = () => {
    const r = importWorklog({ ...emptyWorklog(), entries: [old("imp26-1"), old("imp26-2")] }, { ...log("new"), replaces: ["imp26-1", "imp26-2"] }, "2026-12-28");
    if (!r.ok) throw Error(r.why);
    return r.wl;
  };
  const live = (w: Worklog) => ids({ ...w, entries: w.entries.filter((e) => !e.deleted) });
  // 다른 기기가 그 사이 한 줄을 고쳤다: 고친 줄은 남고, 손대지 않은 줄만 바뀐다.
  const other = (): Worklog => ({ ...emptyWorklog(), entries: [old("imp26-1", { text: "고친 글", updatedAt: "2026-12-12T00:00:00.000Z" }), old("imp26-2")] });
  it("저장이 부딪혀 합쳐져도 고친 줄은 남고 손대지 않은 줄은 되살아나지 않는다", async () => {
    let n = 0, saved = emptyWorklog();
    const st = makeWorklogStore(memoryBackend(), async (_, o) => {
      if (!o?.method) return Response.json({ data: null, generation: "0" });
      if (!n++) return Response.json({ data: other(), generation: "1" }, { status: 409 });
      saved = JSON.parse(String(o.body));
      return Response.json({ generation: "2" });
    });
    await st.load();
    await st.save(swapped());
    expect(live(saved)).toEqual(["imp26-1", "new"]);
    expect(saved.entries.find((e) => e.id === "imp26-1")?.text).toBe("고친 글");
  });
  it("통신이 끊겨 남겨 둔 것을 다시 보낼 때도 같다", async () => {
    const db = memoryBackend();
    await makeWorklogStore(db, down).save(swapped());
    expect(live((await makeWorklogStore(db, online(other())).load()).wl)).toEqual(["imp26-1", "new"]);
  });
  it("손대지 않은 옛 줄이 담긴 대기본을 늦게 보내도 지운 줄은 되살아나지 않는다", () => {
    const stale = { ...emptyWorklog(), entries: [old("imp26-1"), old("imp26-2")] };
    expect(live(mergeWorklog(swapped(), stale))).toEqual(["new"]);
    expect(live(mergeWorklog(stale, swapped()))).toEqual(["new"]);
  });
  it("그 사이 다른 기기에서 할 일과 이어진 옛 줄은 어느 쪽을 먼저 보내도 남는다", () => {
    const todo = { id: "t1", title: "할 일", createdAt: "t1", updatedAt: "t2", doneOn: "2026-12-28", entryId: "imp26-1" };
    const tied = { ...emptyWorklog(), entries: [old("imp26-1"), old("imp26-2")], todos: [todo] };
    for (const m of [mergeWorklog(tied, swapped()), mergeWorklog(swapped(), tied), mergeWorklog(mergeWorklog(tied, swapped()), swapped())]) expect(live(m)).toEqual(["imp26-1", "new"]);
  });
});

describe("가져오기 뒤 충돌과 재전송", () => {
  const file = () => {
    const raw = log("same", "new");
    raw.entries[0]!.detail = { next: { what: "후속", who: "", due: "2024-03-01" } };
    raw.todos = [{ id: "todo", title: "파일", createdAt: "t2", updatedAt: "t2" }];
    const r = importWorklog(emptyWorklog(), raw, "2024-03-01");
    if (!r.ok) throw Error(r.why);
    return syncNextTodos(r.wl, "t2", () => "auto");
  };
  const serverLog = (): Worklog => ({
    ...log("same"), entries: [{ ...entry("same"), text: "서버", updatedAt: "t1", deleted: true }],
    todos: [{ id: "todo", title: "서버", createdAt: "t1", updatedAt: "t1" }],
  });
  it("같은 번호는 서버 것을 보존하며 건너뛴 일지의 자동 할 일도 넣지 않는다", async () => {
    const db = memoryBackend();
    let saved = emptyWorklog(), n = 0;
    const st = makeWorklogStore(db, async (_, o) => {
      if (!o?.method) return Response.json({ data: null, generation: "0" });
      if (!n++) return Response.json({ data: serverLog(), generation: "1" }, { status: 409 });
      saved = JSON.parse(String(o.body));
      return Response.json({ generation: "2" });
    });
    await st.load();
    await st.save(file());
    expect(saved.entries).toEqual([...serverLog().entries, entry("new")]);
    expect(saved.todos).toEqual(serverLog().todos);
  });
  it("오프라인에서 가져온 기록을 재시작 후 전송할 때도 같은 번호를 보호한다", async () => {
    const db = memoryBackend();
    await makeWorklogStore(db, down).save(file());
    const r = await makeWorklogStore(db, online(serverLog())).load();
    expect(r.wl.entries).toEqual([...serverLog().entries, entry("new")]);
  });
  it("가져온 대기본을 서버와 합친 직후 전송이 다시 끊겨도 이전 파일이 서버 글을 덮지 않는다", async () => {
    const db = memoryBackend();
    await makeWorklogStore(db, down).save(file());
    let fail = true;
    let saved = emptyWorklog();
    const st = makeWorklogStore(db, async (_, o) => {
      if (!o?.method) return Response.json({ data: serverLog(), generation: "1" });
      if (fail) { fail = false; throw Error("재전송 실패"); }
      saved = JSON.parse(String(o.body));
      return Response.json({ generation: "2" });
    });
    const retry = await st.load();
    expect(retry.note).toContain("못 보냈습니다");
    await st.save({ ...retry.wl, entries: [...retry.wl.entries, entry("another")] });
    expect(saved.entries.find(x => x.id === "same")).toEqual(serverLog().entries[0]);
    expect(ids(saved)).toEqual(["another", "new", "same"]);
    expect(saved.todos).toEqual(serverLog().todos);
    expect(await db.get("worklogUnsent")).toBeUndefined();
  });
  it("두 번의 충돌 뒤에도 사본 저장 실패를 병합 결과와 함께 알린다", async () => {
    let n = 0;
    const st = makeWorklogStore(memoryBackend(), async () => ++n < 3
      ? Response.json({ data: log("other"), generation: String(n) }, { status: 409 })
      : Response.json({ generation: "3", warn: "사본을 남기지 못했습니다" }));
    const r = await st.save(log("mine"));
    expect(r.note).toContain("합쳐 저장");
    expect(r.note).toContain("사본을 남기지 못했습니다");
  });
});

it("가져오기 날짜는 윤년을 포함해 달력에 있는 날만 허용한다", () => {
  for (const date of ["2024-02-29", "2026-02-29", "2026-02-30", "2026-04-31"]) {
    const raw = log("a"); raw.entries[0]!.date = date;
    const r = importWorklog(emptyWorklog(), raw, "2026-12-31");
    expect(r.ok && r.added.entries === 1, date).toBe(date === "2024-02-29");
  }
});

it("옛 저장본의 잘못된 날짜 1건이 있어도 다른 일지를 읽을 수 있고, 파일은 잘못된 줄만 뺀다", async () => {
  const raw = log("good", "bad"); raw.entries[1]!.date = "2026-02-30";
  const r = importWorklog(emptyWorklog(), raw, "2026-12-31");
  expect(r.ok && ids(r.wl)).toEqual(["good"]);
  expect(r.ok && r.bad[0]?.id).toBe("bad");
  const current = await makeWorklogStore(memoryBackend(), online(raw)).load();
  expect(ids(current.wl)).toEqual(["bad", "good"]);
});

it("미전송 상태에서 직접 수정한 가져오기 줄은 다음 재시작에도 유지한다", async () => {
  const db = memoryBackend(), st = makeWorklogStore(db, down);
  const file = importWorklog(emptyWorklog(), log("a"), "2026-12-31");
  if (!file.ok) throw Error(file.why);
  const saved = await st.save(file.wl);
  await st.save({ ...saved.wl, entries: [{ ...entry("a"), text: "수정", updatedAt: "t3" }] });
  const r = await makeWorklogStore(db, online()).load();
  expect(r.wl.entries[0]?.text).toBe("수정");
});
