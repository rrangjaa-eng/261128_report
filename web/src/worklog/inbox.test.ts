// 메일·드라이브 초안(업무일지 2단계). 테스트용 가상 자료.
import { describe, expect, it } from "vitest";
import { askHtml, askRows } from "./dayPart";
import { fillFromInbox, inboxOf, mergeBrief, mergeInbox, parseInbox, readInbox, takeInbox, type InboxItem } from "./inbox";
import { emptyWorklog, setEvOff, type Worklog } from "./model";
import { mergeWorklog } from "./store";
import { dayTimes } from "./worktime";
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
    expect(await readInbox(f(200, { status: 200, data: null }))).toEqual({ items: [], briefs: [], projSeen: {} });
    expect(await readInbox(f(200, { status: 200, data: box(mail()) }))).toMatchObject({ items: [{ id: mail().id }] });
    expect((await readInbox(f(200, { status: 200, data: { ...box(mail()), projSeen: { "7": "2099-01-05", "8": "모름", "9": "2099-02-31", "x y": "2099-01-05", "10": 3 } } })))!.projSeen).toEqual({ "7": "2099-01-05" });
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
    expect(JSON.stringify(e.detail ?? {})).not.toContain("메일");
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

describe("초안 칸에 더하기(예약 작업이 쓰는 저장 도구)", () => {
  const add = (prev: unknown, items: unknown[], now = NOW, readAt = NOW) => mergeInbox(prev, items, { now, readAt });
  it("정해진 칸만 저장하고 본문은 버린다", () => {
    const r = add(box(), [mail({ body: "비밀 본문" })]);
    expect(r.file).toEqual({ version: 1, readAt: NOW, items: [{ id: "m1", from: "메일", kind: "한 일", at: "2099-01-07T01:20:00.000Z", text: "4대보험 정산 자료 회신", url: "https://mail.google.com/mail/u/0/#all/abc" }] });
    expect(r.added).toBe(1);
  });
  it("이미 있는 번호는 종류도 글도 바꾸지 않는다", () => {
    const r = add(box(mail()), [mail({ kind: "할 일", text: "다른 글" }), mail({ id: "m2" })]);
    expect(r.file.items.map((x) => [x.id, x.kind, x.text])).toEqual([["m1", "한 일", "4대보험 정산 자료 회신"], ["m2", "한 일", "4대보험 정산 자료 회신"]]);
    expect([r.added, r.same]).toEqual([1, 1]);
  });
  it("모양이 어긋나거나 링크가 없거나 앞날 시각인 줄은 빼고 몇 번째인지 알린다", () => {
    const r = add(box(), [mail({ at: "2099-01-07" }), mail({ id: "ok" }), mail({ id: "n", url: "https://evil.example/" }), mail({ id: "f", at: "2099-01-07T09:00:01Z" })]);
    expect(r.file.items.map((x) => x.id)).toEqual(["ok"]);
    expect(r.rejected).toEqual([1, 3, 4]);
  });
  it("화면에 안 보이는 30일 지난 줄은 지운다", () => {
    const r = add(box(mail({ id: "old", at: "2098-12-08T14:59:00Z" }), mail({ id: "edge", at: "2098-12-08T15:00:00Z" })), []);
    expect(r.file.items.map((x) => x.id)).toEqual(["edge"]);
    expect(r.expired).toBe(1);
  });
  it("읽은 때는 뒤로 가지 않고, 새 줄이 없어도 남는다", () => {
    expect(add({ ...box(), readAt: "2099-01-07T08:00:00.000Z" }, [], NOW, "2099-01-07T07:00:00Z").file.readAt).toBe("2099-01-07T08:00:00.000Z");
    expect(add(box(), [], NOW, "2099-01-07T07:00:00Z").file.readAt).toBe("2099-01-07T07:00:00.000Z");
  });
  it("앞날이거나 시각이 아닌 읽은 때는 거절한다", () => {
    for (const x of ["2099-01-07T09:00:01Z", "오늘", "2099-01-07"]) expect(() => add(box(), [], NOW, x)).toThrow();
  });
  it("적어 둔 칸이 읽을 수 없는 모양이면 덮어쓰지 않는다", () => {
    for (const x of [null, [], { version: 2, items: [] }, { version: 1 }, box(mail({ at: "?" }))]) expect(() => add(x, [mail()])).toThrow();
  });
  it("적어 둔 줄이 저장하면서 바뀌게 되거나 읽은 때가 이상하면 덮어쓰지 않는다", () => {
    for (const x of [box(mail({ url: "https://evil.example/" })), box(mail({ due: "12/30" })), box(mail({ text: "가".repeat(121) })), box(mail({ memo: "모르는 칸" })), { ...box(), readAt: "어제" }, { ...box(), readAt: "2099-01-07T09:00:01Z" }])
      expect(() => add(x, [])).toThrow();
  });
  it("기한 모양이 틀린 새 줄은 기한만 버리지 않고 알린다", () => {
    const r = add(box(), [mail({ due: "12/30" }), mail({ id: "m2", kind: "할 일", due: "2099-01-09" })]);
    expect(r.rejected).toEqual([1]); expect(r.file.items.map((x) => x.due)).toEqual(["2099-01-09"]);
  });
  it("메일 주소·금액·계좌·카드·주민번호가 적힌 새 줄은 넣지 않는다", () => {
    const bad = ["a@b.co.kr 회신", "대금 1,200,000 확인", "대금 300만원 송금", "대금 5000 원 송금", "₩5000 송금", "123-456-789012 이체", "1234-5678-9012-3456 결제", "990101-1234567 확인", "12345678901 이체"];
    expect(add(box(), bad.map((text, n) => mail({ id: `b${n}`, text }))).rejected).toEqual(bad.map((_, n) => n + 1));
    const ok = ["[10001] 가상 부스 세금계산서 발행", "12/24 결제 3건 확인", "2026-12-24 회의 자료", "2026년 4분기 원천세 신고", "B#26200 원가 확인", "매출 세금계산서 발행(PO 1234567890)"];
    expect(add(box(), ok.map((text, n) => mail({ id: `g${n}`, text }))).added).toBe(ok.length);
  });
});

describe("프로젝트 승인을 확인한 날(지난 백업에서 찾은 것)", () => {
  const now = "2099-01-10T00:00:00.000Z", add = (prev: unknown) => mergeInbox(prev, [], { now, readAt: now }).file;
  it("예약 작업이 새 줄을 더해도 그대로 남고, 없으면 칸을 만들지 않는다", () => {
    expect(add({ ...box(), projSeen: { "7": "2099-01-05" } }).projSeen).toEqual({ "7": "2099-01-05" });
    expect(add(box())).not.toHaveProperty("projSeen");
  });
  it("모양이 어긋나면 지우지 않고 던진다", () => { for (const bad of [{ "7": "모름" }, [], "x"]) expect(() => add({ ...box(), projSeen: bad })).toThrow("덮어쓰지"); });
});

describe("까닭과 방법(사용자 2026-12-26 「왜 어떻게의 내용이 다 비어있는데?」)", () => {
  const WHY = "공단 정산 자료 제출 요청", HOW = "가입자별 정산 내역을 대조해 회신", full = { why: WHY, how: HOW };
  const add = (prev: unknown, ...items: unknown[]) => mergeInbox(prev, items, { now: NOW, readAt: NOW });
  it("한 일에만 한 줄씩 읽고, 글이 아니거나 비었으면 칸을 두지 않는다", () => {
    expect(one(full)).toMatchObject(full);
    expect(one({ why: "가\n나" }).why).toBe("가 나");
    for (const x of [one({ why: " ", how: 3 }), one({ kind: "할 일", ...full })]) { expect(x).not.toHaveProperty("why"); expect(x).not.toHaveProperty("how"); }
  });
  it("넣으면 시작한 까닭과 처리 내용이 되고 업무 구분은 바뀌지 않는다", () => {
    const e = take(emptyWorklog(), one(full)).entries[0]!, plain = take(emptyWorklog(), one()).entries[0]!;
    expect(e.detail).toMatchObject({ cause: WHY, action: HOW }); expect(e.kind).toBe(plain.kind);
  });
  it("넣기 전에 확인할 줄에서 까닭과 방법을 볼 수 있다", () => {
    const show = (o: Record<string, unknown>) => askHtml(askRows(emptyWorklog(), [], inboxOf(emptyWorklog(), [one(o)], T)), null);
    expect(show(full)).toContain(`왜: ${WHY} · 어떻게: ${HOW}`);
    expect(show({ why: "<b>" })).toContain("왜: &lt;b&gt;"); expect(show({})).not.toContain("왜:");
  });
  it("이미 있는 줄은 빈 까닭·방법만 채우고 글과 적힌 까닭은 그대로 둔다", () => {
    const r = add(box(mail({ why: "먼저 적은 까닭" })), mail({ text: "다른 글", ...full }));
    expect(r.file.items[0]).toMatchObject({ text: "4대보험 정산 자료 회신", why: "먼저 적은 까닭", how: HOW });
    expect([r.added, r.same, r.filled]).toEqual([0, 0, 1]);
    expect(add(r.file, mail(full))).toMatchObject({ same: 1, filled: 0 });
  });
  it("까닭·방법에도 메일 주소·금액은 넣지 않는다", () => {
    expect(add(box(), mail({ why: "a@b.co.kr 요청" }), mail({ id: "m2", how: "300만원 송금" })).rejected).toEqual([1, 2]);
    expect(add(box(mail()), mail({ why: "대금 5,000 확인" })).file.items[0]).not.toHaveProperty("why");
  });
  it("이미 넣은 일지의 빈 칸을 한 번만 채운다", () => {
    const wl = take(emptyWorklog(), one()), done = fillFromInbox(wl, [one(full)]), e = done.entries[0]!;
    expect(e).toMatchObject({ text: wl.entries[0]!.text, createdAt: wl.entries[0]!.createdAt, detail: { cause: WHY, action: HOW }, updatedAt: wl.entries[0]!.updatedAt });
    expect(fillFromInbox(done, [one(full)])).toBe(done);
    const cleared = { ...done, entries: [{ ...e, detail: {} }] };   // 본인이 지운 칸은 다시 채우지 않는다
    expect(fillFromInbox(cleared, [one(full)])).toBe(cleared);
    const taken = take(emptyWorklog(), one(full));
    expect(fillFromInbox(taken, [one(full)])).toBe(taken);
  });
  it("저절로 채운 것은 고친 때를 바꾸지 않아, 다른 기기에서 고치거나 지운 것이 이긴다", () => {
    const wl = take(emptyWorklog(), one()), e = wl.entries[0]!, here = fillFromInbox(wl, [one(full)]), at = "2099-01-07T10:00:00.000Z";
    for (const there of [{ ...e, text: "다른 기기에서 고친 글", updatedAt: at }, { ...e, deleted: true as const, updatedAt: at }]) {
      const other: Worklog = { ...wl, entries: [there] };
      expect(mergeWorklog(other, here).entries).toEqual([there]);
      expect(mergeWorklog(here, other).entries).toEqual([there]);
    }
  });
  it("직접 적은 처리 내용은 덮지 않고, 지운 일지와 까닭 없는 초안은 그대로", () => {
    const wl = take(emptyWorklog(), one()), mine = { ...wl, entries: [{ ...wl.entries[0]!, detail: { action: "직접 적음" } }] };
    expect(fillFromInbox(mine, [one(full)]).entries[0]!.detail).toEqual({ action: "직접 적음", cause: WHY });
    expect(fillFromInbox(wl, [one()])).toBe(wl);
    const gone: Worklog = { ...wl, entries: [{ ...wl.entries[0]!, deleted: true }] };
    expect(fillFromInbox(gone, [one(full)])).toBe(gone);
  });
});

describe("업무 보고 초안(briefs)", () => {
  const base = { version: 1, readAt: "2031-02-01T00:00:00.000Z", projSeen: { "12": "2031-01-02" }, items: [] };
  const brief = (start: string, sum: string) => ({ kind: "month", start, at: "2031-02-01T00:00:00Z", sum: [sum], topics: [{ name: "가", ids: ["a"] }], areas: {}, steps: [], open: [] });
  const now = "2031-02-02T00:00:00.000Z", src = (start: string, src = "1-a-b") => ({ kind: "month", start, src, entries: [{ id: "a", date: "2031-01-12", area: "회계·증빙", text: "매입세금계산서 프로젝트 번호 필수 기재 전 직원 안내" }, { id: "b", date: "2031-01-30", area: "구매·조달", text: "사무실 비품 구매", cause: "담당 팀의 물품 구매 요청", action: "장바구니에 담긴 물품을 결제 후 회신" }] });
  it("같은 보고의 초안은 바꾸고 다른 보고의 초안·줄·읽은 때는 남긴다", () => {
    const a = mergeBrief(mergeBrief(base, brief("2031-01-01", "옛것입니다."), src("2031-01-01"), now), brief("2030-12-01", "다른 달입니다."), src("2030-12-01"), now), b = mergeBrief(a, brief("2031-01-01", "새것입니다."), src("2031-01-01"), now);
    expect(b.briefs!.map((x) => [x.start, x.sum[0]]).sort()).toEqual([["2030-12-01", "다른 달입니다."], ["2031-01-01", "새것입니다."]]);
    expect(b).toMatchObject({ readAt: base.readAt, projSeen: base.projSeen, items: [] });
  });
  it("쓸 때 본 일지의 지문을 함께 적고, 다른 보고의 자료나 지문 없는 자료로는 쓰지 않는다", () => {
    const b = brief("2031-01-01", "글입니다."); expect(mergeBrief(base, b, src("2031-01-01", "3-x-y"), now).briefs![0]!.src).toBe("3-x-y");
    for (const bad of [src("2030-12-01"), { ...src("2031-01-01"), kind: "year" }, src("2031-01-01", ""), undefined]) expect(() => mergeBrief(base, b, bad, now)).toThrow("받은 자료");
  });
  it("절차·미완료 업무가 엉뚱한 일지에 이어졌거나 없는 일지를 가리키면 쓰지 않고, 그 일지가 무엇인지 알린다(2026-12-28 날짜가 틀리게 실림)", () => {
    const step = (id: string) => ({ ...brief("2031-01-01", "글입니다."), steps: [{ id, text: "매입 세금계산서 프로젝트 번호 필수 기재 시행" }] }), open = (id: string) => ({ ...brief("2031-01-01", "글입니다."), open: [{ id, what: "사무실 비품 구매", left: "영수증 미수령" }] });
    const put = (b: unknown) => mergeBrief(base, b, src("2031-01-01"), now);
    expect(put(step("a")).briefs![0]!.steps).toHaveLength(1); expect(put(open("b")).briefs![0]!.open).toHaveLength(1);
    expect(() => put(step("b"))).toThrow("절차 1(2031-01-30 「사무실 비품 구매」보다 2031-01-12 「매입세금계산서"); expect(() => put(open("a"))).toThrow("미완료 업무 1(2031-01-12"); expect(() => put({ ...step("a"), steps: [{ id: "a", text: "주차 등록" }] })).toThrow("와 다른 내용)");
    expect(() => put(step("없음"))).toThrow("절차 1(받은 자료에 없는 일지)");
    expect(() => put({ ...brief("2031-01-01", "글입니다."), topics: [{ name: "가", ids: ["a", "없음"] }] })).toThrow("과제 1(받은 자료에 없는 일지)");
  });
  it("절차 글은 받은 일지 모두와 견준다: 더 맞는 일지가 따로 있을 때만 거절하고, 말만 바꿔 쓴 글은 받는다", () => {
    const logs = [["a", "지급요청은 매주 수요일까지 올리도록 전 직원 공지"], ["b", "견적 양식 하나로 맞춤"], ["c", "법인카드 사용 내역 확인 안내"], ["d", "법인카드 사용기준 제정해 전 직원 안내"], ["e", "퇴직연금 가입자 명부 제출"], ["f", "퇴직연금 도입 규약신고 절차 정리"], ["g", "카드 증빙은 말일까지 내도록 안내"]].map(([id, text], i) => ({ id, text, date: `2031-01-${10 + i}` }));
    const put = (id: string, text: string, entries: unknown = logs) => () => mergeBrief(base, { ...brief("2031-01-01", "글입니다."), steps: [{ id, text }] }, { ...src("2031-01-01"), entries }, now);
    for (const [id, text] of [["a", "지급 요청 마감일 신설"], ["b", "견적서 양식 통일"], ["d", "법인카드 사용 기준 안내"], ["f", "퇴직연금 규약 신고"], ["g", "카드 영수증 제출 기한 신설"]] as const) expect(put(id, text), text).not.toThrow();
    expect(put("c", "법인카드 사용 기준 안내")).toThrow("절차 1(2031-01-12 「법인카드 사용 내역 확인 안내」보다 2031-01-13 「법인카드 사용기준 제정해 전 직원 안내」에 가까움: d)");
    expect(put("e", "퇴직연금 규약 신고")).toThrow("에 가까움: f)"); expect(put("e", "퇴직연금 규약 신고")).toThrow("번호가 맞으면");
    expect(put("b", "견적서 양식 개정", logs.map((x) => ({ ...x, text: x.text!.normalize("NFD") })))).not.toThrow();   // 파일 이름에서 온 글은 자모가 풀려 있다
  });
  it("줄을 더할 때 보고 초안을 지우지 않는다", () => {
    const a = mergeBrief(base, brief("2031-01-01", "글입니다."), src("2031-01-01"), now);
    expect(mergeInbox(a, [], { now, readAt: now }).file.briefs).toEqual(a.briefs);
  });
  it("앞 규칙으로 적은 보고 초안이 있어도 메일 줄 저장이 막히지 않고 그대로 옮긴다", () => {
    const odd = { ...brief("2031-01-01", "글입니다. "), 새칸: 1 };
    expect(mergeInbox({ ...base, briefs: [odd] }, [], { now, readAt: now }).file.briefs).toEqual([odd]);
  });
  it("금액이 든 초안과 모르는 모양의 칸은 쓰지 않는다", () => {
    expect(() => mergeBrief(base, brief("2031-01-01", "1,000,000원 받음"), src("2031-01-01"), now)).toThrow("요약");
    expect(() => mergeInbox({ ...base, briefs: [{ 몰라: 1 }] }, [], { now, readAt: now })).toThrow();
  });
  it("사이트는 모양이 맞는 초안만 읽는다", async () => {
    const f = (async () => new Response(JSON.stringify({ data: { ...base, briefs: [brief("2031-01-01", "글입니다."), { 몰라: 1 }] } }))) as unknown as typeof fetch;
    expect((await readInbox(f))!.briefs.map((x) => x.sum)).toEqual([["글입니다."]]);
  });
});
