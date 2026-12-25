// 메일·드라이브 초안(업무일지 2단계). 테스트용 가상 자료.
import { describe, expect, it } from "vitest";
import { askHtml, askRows } from "./dayPart";
import { inboxOf, parseInbox, readInbox, takeInbox, type InboxItem } from "./inbox";
import { emptyWorklog, setEvOff, type Worklog } from "./model";
import { mergeWorklog } from "./store";
import { dayTimes } from "./worktime";
import { entryDetailSegs } from "./draft";
import { srcLink, todoRowHtml } from "./uiParts";
import { boardCards, finishTodo, linesToLog, logLine, moveCard } from "./board";

const T = "2099-01-07", NOW = "2099-01-07T09:00:00.000Z";
const mail = (o: Record<string, unknown> = {}) => ({ id: "m1", from: "메일", kind: "한 일", at: "2099-01-07T01:20:00Z", text: "4대보험 정산 자료 회신", url: "https://mail.google.com/mail/u/0/#all/abc", ...o });
const box = (...items: unknown[]) => ({ version: 1, items });
const one = (o: Record<string, unknown> = {}): InboxItem => parseInbox(box(mail(o)))[0]!;
const take = (wl: Worklog, x: InboxItem, now = NOW) => takeInbox(wl, x, { now, projects: [{ id: "P1", name: "가을 행사", client: "", team: "" }] });

describe("초안 칸 읽기", () => {
  it("정해진 칸만 꺼내고 다른 칸(본문 등)은 버린다", () => {
    expect(parseInbox(box(mail({ body: "비밀 본문" })))).toEqual([{ id: "m1", from: "메일", kind: "한 일", at: "2099-01-07T01:20:00.000Z", date: T, text: "4대보험 정산 자료 회신", url: "https://mail.google.com/mail/u/0/#all/abc" }]);
  });
  it("날짜는 서울 기준", () => expect(one({ at: "2099-01-06T16:00:00Z" }).date).toBe(T));
  it("시각은 한 꼴(UTC)로 바꿔 둔다: 저장된 시각끼리 글자로 견주므로", () => expect(one({ at: "2099-01-07T10:20:00+09:00" }).at).toBe("2099-01-07T01:20:00.000Z"));
  it("달력에 없는 날짜의 시각은 밀어 읽지 않고 뺀다", () => expect(parseInbox(box(mail({ at: "2099-02-30T01:00:00Z" })))).toEqual([]));
  it("모양이 어긋난 줄만 빼고 나머지는 읽는다", () => {
    const bad = [null, 3, mail({ id: "" }), mail({ id: "a|b" }), mail({ from: "문자" }), mail({ kind: "기타" }), mail({ at: "어제" }), mail({ at: T }), mail({ text: "  " }), mail({ text: 3 })];
    expect(parseInbox(box(...bad, mail({ id: "ok" }))).map((x) => x.id)).toEqual(["ok"]);
  });
  it("구글 메일·드라이브 https 주소만 링크로 쓴다", () => {
    for (const url of ["javascript:alert(1)", "http://mail.google.com/x", "https://mail.google.com.evil.example/x", "https://evil.example/", undefined]) expect(one({ url }).url).toBe("");
    expect(one({ url: "https://docs.google.com/document/d/x" }).url).toBe("https://docs.google.com/document/d/x");
  });
  it("글은 한 줄, 120자까지", () => {
    expect(one({ text: "가\n나" }).text).toBe("가 나");
    expect(one({ text: "가".repeat(300) }).text).toHaveLength(120);
  });
  it("같은 번호는 하나만, 기한은 있는 날짜만", () => {
    expect(parseInbox(box(mail(), mail({ text: "다른 글" })))).toHaveLength(1);
    expect(one({ due: "2099-01-09" }).due).toBe("2099-01-09");
    expect(one({ due: "2099-02-31" }).due).toBeUndefined();
  });
  it("칸이 비었거나 모양이 다르면 빈 목록", () => { for (const v of [null, undefined, [], {}, { version: 2, items: [mail()] }, { version: 1, items: {} }]) expect(parseInbox(v)).toEqual([]); });
});

describe("서버에서 읽기", () => {
  const f = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  it("칸이 아직 없으면 빈 목록, 못 읽은 것과 구분한다", async () => {
    expect(await readInbox(f(200, { status: 200, data: null }))).toEqual([]);
    expect(await readInbox(f(200, { status: 200, data: box(mail()) }))).toHaveLength(1);
    expect(await readInbox(f(502, { error: "x" }))).toBeNull();
    expect(await readInbox((async () => { throw new Error("끊김"); }) as unknown as typeof fetch)).toBeNull();
  });
});

describe("확인할 줄", () => {
  it("한 일과 할 일 후보를 다른 단추로, 링크와 함께", () => {
    const wl = emptyWorklog(), xs = inboxOf(wl, [one(), one({ id: "t1", from: "드라이브", kind: "할 일", text: "계약서 확인", url: "https://drive.google.com/file/d/x" })], T);
    const h = askHtml(askRows(wl, [], xs), null);
    expect(h).toContain("확인할 줄 2건");
    expect(h).toContain(">넣기</button>");
    expect(h).toContain(">할 일에 넣기</button>");
    expect(h).toContain('href="https://mail.google.com/mail/u/0/#all/abc"');
    expect(h).toContain("10:20");
  });
  it("글과 주소를 안전하게 적는다", () => {
    const wl = emptyWorklog(), h = askHtml(askRows(wl, [], inboxOf(wl, [one({ text: "<img src=x>", url: 'https://mail.google.com/"onclick="x' })], T)), null);
    expect(h).not.toContain("<img");
    expect(h).not.toContain('"onclick="');
  });
  it("최근 30일만, 오늘 뒤는 빼고 최근 것 먼저", () => {
    const xs = [one({ id: "old", at: "2098-12-08T01:00:00Z" }), one({ id: "edge", at: "2098-12-09T01:00:00Z" }), one({ id: "new" }), one({ id: "next", at: "2099-01-08T01:00:00Z" })];
    expect(inboxOf(emptyWorklog(), xs, T).map((x) => x.item.id)).toEqual(["new", "edge"]);
  });
  it("뺀 줄은 남고 되돌릴 수 있다", () => {
    const r = inboxOf(emptyWorklog(), [one()], T)[0]!, off = setEvOff(emptyWorklog(), [r.id], true, NOW);
    expect(r.id.startsWith("초안|")).toBe(true);
    expect(inboxOf(off, [one()], T)[0]!.off).toBe(true);
    expect(inboxOf(setEvOff(off, [r.id], false, NOW), [one()], T)[0]!.off).toBe(false);
  });
});

describe("넣기", () => {
  it("한 일은 보낸 시각의 일지가 되고 다시 올라오지 않는다", () => {
    const wl = take(emptyWorklog(), one({ text: "가을 행사 정산서 회신" })), e = wl.entries[0]!;
    expect(e).toMatchObject({ date: T, text: "가을 행사 정산서 회신", project: "P1", createdAt: "2099-01-07T01:20:00.000Z", updatedAt: NOW, src: { from: "메일", id: "m1" } });
    expect(inboxOf(wl, [one()], T)).toEqual([]);
  });
  it("보고에 실리는 글에는 메일에서 왔다는 말이 없다", () => {
    const e = take(emptyWorklog(), one()).entries[0]!;
    expect(entryDetailSegs(e)).toEqual([]);
    expect(e.drafts).toBeUndefined();
  });
  it("업무 시간은 보낸 시각으로 센다", () => {
    const wl = [one({ id: "a", at: "2099-01-07T01:00:00Z" }), one({ id: "b", at: "2099-01-07T01:30:00Z" })].reduce((w, x) => take(w, x), emptyWorklog());
    expect([...dayTimes(wl, null, T).byEntry.values()]).toEqual([30]);
  });
  it("할 일 후보는 할 일이 되고, 일지는 생기지 않는다", () => {
    const wl = take(emptyWorklog(), one({ kind: "할 일", text: "견적서 보내기", due: "2099-01-09" }));
    expect(wl.entries).toEqual([]);
    expect(wl.todos[0]).toMatchObject({ title: "견적서 보내기", due: "2099-01-09", src: { from: "메일", id: "m1" } });
    expect(todoRowHtml(wl, wl.todos[0]!, T, { overdue: [], soon: [] })).toContain('href="https://mail.google.com/mail/u/0/#all/abc"');
    expect(inboxOf(wl, [one({ kind: "할 일" })], T)).toEqual([]);
  });
  it("기한 칸이 없으면 글의 「금요일까지」를 메일 날짜로 읽는다", () =>
    expect(take(emptyWorklog(), one({ kind: "할 일", text: "금요일까지 견적서 보내기" }), "2099-01-20T00:00:00Z").todos[0]).toMatchObject({ title: "견적서 보내기", due: "2099-01-09" }));
  it("두 창에서 넣어도 한 건, 지웠다 다시 넣어도 한 건", () => {
    for (const kind of ["한 일", "할 일"]) {
      const x = one({ kind }), a = take(emptyWorklog(), x), b = take(emptyWorklog(), x, "2099-01-07T09:05:00.000Z"), m = mergeWorklog(a, b);
      expect(m.entries.length + m.todos.length).toBe(1);
      const gone: Worklog = { ...m, entries: m.entries.map((e) => ({ ...e, deleted: true as const })), todos: m.todos.map((t) => ({ ...t, deleted: true as const })) };
      expect(inboxOf(gone, [x], T)).toHaveLength(1);
      const again = take(gone, x, "2099-01-07T10:00:00.000Z"), rows = [...again.entries, ...again.todos];
      expect(rows).toHaveLength(1);
      expect(rows[0]!.deleted).toBeUndefined();
    }
  });
  it("다른 창이 같은 줄을 늦게 넣어도 고친 일지·끝낸 할 일을 덮지 않는다", () => {
    const x = one(), a = take(emptyWorklog(), x), late = take(emptyWorklog(), x, "2099-01-07T11:00:00.000Z");
    const fixed = { ...a, entries: a.entries.map((e) => ({ ...e, text: "고친 글", updatedAt: "2099-01-07T10:00:00.000Z" })) };
    for (const m of [mergeWorklog(fixed, late), mergeWorklog(late, fixed)]) expect(m.entries.map((e) => e.text)).toEqual(["고친 글"]);
    const y = one({ kind: "할 일" }), b = finishTodo(take(emptyWorklog(), y), "t-in-m-m1", T, "2099-01-07T10:00:00.000Z"), lateB = take(emptyWorklog(), y, "2099-01-07T11:00:00.000Z");
    for (const m of [mergeWorklog(b, lateB), mergeWorklog(lateB, b)]) expect(m.todos.map((t) => t.doneOn)).toEqual([T]);
  });
  it("둘 다 넣기만 했으면 먼저 넣은 것이 남는다(그 뒤 이어진 일지를 잃지 않게)", () => {
    const x = one({ kind: "할 일" }), a = take(emptyWorklog(), x), b = moveCard(a, boardCards(a, T)[0]!, "하는 중", { today: T, now: "2099-01-07T09:30:00.000Z" });
    const c = logLine(b, linesToLog(b)[0]!, "2099-01-07T09:40:00.000Z"), late = take(emptyWorklog(), x, "2099-01-07T11:00:00.000Z");
    for (const m of [mergeWorklog(c, late), mergeWorklog(late, c)]) expect(m.todos[0]!.parts).toHaveLength(1);
  });
});

describe("출처 링크", () => {
  it("저장된 출처도 구글 주소가 아니면 링크로 만들지 않고, 글은 안전하게 적는다", () => {
    expect(srcLink({ from: "<b>" as "메일", id: "m", url: "javascript:alert(1)" })).toBe("&lt;b&gt;");
    expect(srcLink({ from: "메일", id: "m", url: "https://mail.google.com/x" })).toContain('href="https://mail.google.com/x"');
  });
});
