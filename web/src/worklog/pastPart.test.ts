// 「지난 일지」: 달력에서 날짜 고르기(사용자 카드 2026-12-28 B안). 테스트용 가상 자료.
import { linked } from "./testkit";
import { describe, expect, it } from "vitest";
import type { RowCtx } from "./dayPart";
import { emptyWorklog, mailLabel, type Entry, type Todo, type Worklog } from "./model";
import { calHtml, continueOf, listHtml, pastAt, pastFind, pastHtml, PAST0, type PastState } from "./pastPart";

const T = "2099-01-07", at = (d: string, h = "01") => `${d}T${h}:00:00Z`;
const E = (o: Partial<Entry> & { id: string }): Entry => ({ date: T, area: "자금·지급", text: o.id, qty: [], createdAt: at(o.date ?? T), updatedAt: at(T), ...o });
const W = (o: Partial<Worklog>): Worklog => ({ ...emptyWorklog(), ...o });
const C = (wl: Worklog, o: Partial<RowCtx> = {}): RowCtx => ({ wl, today: T, openId: null, projects: [{ id: "9001", name: "가을 견본 축제", client: "견본상사", team: "" }], warn: () => "", proof: () => "", ...o });
const S = (o: Partial<PastState> = {}): PastState => ({ ...PAST0, ...o });
const wl0 = W({ entries: [
  E({ id: "a", date: "2098-12-02", text: "견본상사 계산서 확인", detail: { action: "공급가액이 달라 다시 받기로 함" } }),
  E({ id: "b", date: "2098-12-02", text: "월세 이체", createdAt: at("2098-12-02", "03") }),
  E({ id: "c", date: "2098-12-23", text: "행사 정산 회의", project: "9001", detail: { result: "합의함", evidence: [{ label: "PO-1234", url: "" }] } }),
  E({ id: "d", date: "2098-11-05", text: "잔금 계산서 발행" }),
  E({ id: "x", date: "2098-12-02", text: "지운 일지", deleted: true }),
] });
const ids = (h: string) => [...h.matchAll(/data-row="([^"]+)"/g)].map((m) => m[1]);
const list = (wl: Worklog, s: PastState, o: Partial<RowCtx> = {}) => { const c = C(wl, o); return listHtml(c, s, pastFind(c, s)); };
const cal = (wl: Worklog, s: PastState) => { const c = C(wl); return calHtml(c, s, pastFind(c, s)); };

describe("지난 일지 달력", () => {
  it("처음에는 가장 늦은 일지가 든 달을 모두 보인다(새해 첫날에도 비지 않게)", () => {
    const h = list(wl0, S());
    expect(h).toContain("2098년 12월 전체");
    expect(ids(h)).toEqual(["c", "b", "a"]);
  });
  it("달마다·날마다 건수를 보이고, 일지 없는 날은 누를 수 없다", () => {
    const h = cal(wl0, S());
    expect(h).toMatch(/data-pmon="2098-12" aria-pressed="true"[^>]*>12월 <small>3<\/small>/);
    expect(h).toMatch(/data-pmon="2098-11" aria-pressed="false"[^>]*>11월 <small>1<\/small>/);
    expect(h).toMatch(/data-pday="2098-12-02" aria-pressed="false" aria-label="12월 2일 2건"/);
    expect(h).toMatch(/aria-label="12월 3일 0건" disabled/);
    expect(h.match(/data-pday=/g)).toHaveLength(31);
    expect(h.match(/<i><\/i>/g)).toHaveLength(1);   // 2098-12-01 은 월요일
  });
  it("날을 고르면 그날만, 다시 달 전체로 돌아가는 단추가 있다", () => {
    const h = list(wl0, S({ month: "2098-12", day: "2098-12-02" }));
    expect(ids(h)).toEqual(["b", "a"]);
    expect(h).toContain("고른 날만 보는 중");
    expect(h).toMatch(/data-pday=""[^>]*>12월 전체 보기/);
    expect(cal(wl0, S({ month: "2098-12", day: "2098-12-02" }))).toMatch(/data-pday="2098-12-02" aria-pressed="true"/);
  });
  it("날짜마다 머리줄(요일·건수)을 달고, 머리줄은 휴대폰 「더 보기」 건수에 세지 않게 표시한다", () => {
    const h = list(wl0, S());
    expect(h).toMatch(/<li class="wl-dayh" data-lead="">[^]*?12\. 23\. 화요일[^]*?1건/);
    expect(h).toContain("12. 2. 화요일");
    expect(h.match(/<ul/g)).toHaveLength(1);
  });
  it("해가 둘 이상이면 해를 고르고, 한 해뿐이면 해 단추가 없다", () => {
    const two = W({ entries: [...wl0.entries, E({ id: "n", date: T })] });
    expect(cal(wl0, S())).not.toContain("data-pyear");
    const h = cal(two, S());
    expect(h).toMatch(/data-pyear="2098" aria-pressed="false"[^>]*>2098년 <small>4<\/small>/);
    expect(h).toMatch(/data-pyear="2099" aria-pressed="true"/);
    // 해를 고르면 그 해에서 일지가 있는 가장 늦은 달
    expect(pastAt(C(two), S(), { year: "2098" })).toMatchObject({ month: "2098-12", day: "" });
  });
  it("같은 날을 다시 누르면 풀리고, 달을 바꾸면 날도 풀린다", () => {
    const c = C(wl0), s = pastAt(c, S(), { day: "2098-12-02" });
    expect(s).toMatchObject({ month: "2098-12", day: "2098-12-02" });
    expect(pastAt(c, s, { day: "2098-12-02" }).day).toBe("");
    expect(pastAt(c, s, { month: "2098-11" })).toMatchObject({ month: "2098-11", day: "" });
  });
});

describe("지난 일지 찾기", () => {
  it("맞는 것만으로 달·날짜 건수와 목록이 줄고, 고른 날은 풀린다", () => {
    const s = pastAt(C(wl0), S({ month: "2098-12", day: "2098-12-23" }), { q: "계산서" });
    expect(s).toMatchObject({ q: "계산서", month: "2098-12", day: "" });
    expect(ids(list(wl0, s))).toEqual(["a"]);
    expect(cal(wl0, s)).toMatch(/data-pmon="2098-12"[^>]*>12월 <small>1<\/small>/);
    expect(cal(wl0, s)).toMatch(/aria-label="12월 23일 0건" disabled/);
  });
  it("처리 내용·근거·결과·프로젝트 이름·업무 종류에서도 낱말 차례와 상관없이 찾는다", () => {
    for (const [q, id] of [["공급가액 견본상사", "a"], ["po-1234", "c"], ["합의함", "c"], ["견본 축제", "c"], ["9001", "c"], ["회의", "c"]]) expect(ids(list(wl0, S({ month: "2098-12", q }))), q).toEqual([id]);
  });
  it("접은 줄에 안 보이는 곳에서 찾았으면 찾은 곳을 한 줄로 보인다", () => {
    expect(list(wl0, S({ month: "2098-12", q: "공급가액" }))).toContain("처리 내용: 공급가액이 달라 다시 받기로 함");
    expect(list(wl0, S({ month: "2098-12", q: "PO-1234" }))).toContain("근거: PO-1234");
    expect(list(wl0, S({ month: "2098-12", q: "월세" }))).not.toContain("처리 내용:");
    expect(list(wl0, S())).not.toContain("처리 내용:");
  });
  it("이 달에 없으면 다른 달에 있는지 알려 주고, 아예 없으면 말을 줄여 보라고 한다", () => {
    expect(list(wl0, S({ month: "2098-12", q: "잔금" }))).toMatch(/12월에는 맞는 일지가 없습니다[^]*건수가 적힌 달/);
    expect(list(wl0, S({ month: "2098-12", q: "없는말" }))).toMatch(/맞는 일지가 없습니다\. 낱말을 줄이거나/);
    expect(list(W({}), S())).toContain("아직 적은 일지가 없습니다");
  });
  it("일지 없는 날로 왔으면 달이 아니라 그 날이 비었다고 한다", () => {
    const h = list(wl0, S({ month: "2098-12", day: "2098-12-03" }));
    expect(h).toContain("12월 3일에 적은 일지가 없습니다");
    expect(h).not.toContain("12월에 적은 일지가 없습니다");
  });
  it("줄을 펼치면 보던 달이 굳어, 더 늦은 달 일지가 생겨도 옮겨 가지 않는다", () => {
    const s = pastAt(C(wl0), S(), { see: "c" });
    expect(s).toMatchObject({ month: "2098-12", seeId: "c" });
    expect(pastAt(C(wl0), s, { see: null }).seeId).toBeNull();
  });
  it("프로젝트 번호로 찾으면 접은 줄에 번호를 보인다(이름만 보이므로)", () => {
    expect(list(wl0, S({ month: "2098-12", q: "9001" }))).toContain("프로젝트 번호: 9001");
  });
  it("메일 근거는 이름을 한 번만 적고, 펼치면 요지까지 보인다", () => {
    const mail = { date: "2098-12-01", dir: "받음" as const, who: "견본상사", subject: "단가 문의", gist: "단가를 낮춤" };
    const wl = W({ entries: [E({ id: "a", text: "단가 확인", detail: { evidence: [{ label: mailLabel(mail), url: "", mail }] } })] });
    expect(list(wl, S({ q: "낮춤" })).match(/견본상사/g)).toHaveLength(1);
    expect(list(wl, S({ seeId: "a" }))).toContain("단가를 낮춤");
  });
  it("찾기 칸에 찾는 말을 그대로 되돌려 놓는다(글자는 안전하게)", () => {
    expect(pastHtml(C(wl0), S({ q: '<b>"' }))).toContain('value="&lt;b&gt;&quot;"');
  });
});

describe("지난 일지 한 줄", () => {
  const one = (e: Partial<Entry>, s: Partial<PastState> = {}, o: Partial<RowCtx> = {}, more: Partial<Worklog> = {}) => list(W({ entries: [E({ id: "a", text: "세금계산서 발행", ...e })], ...more }), S(s), o);
  it("접은 줄은 한 일·결과·업무 종류·프로젝트", () => {
    const h = one({ project: "9001", detail: { result: "보냄 <끝>", action: "메일로 전달" } });
    expect(h).toMatch(/data-see="a" aria-expanded="false"/);
    for (const x of ["세금계산서 발행", "보냄 &lt;끝&gt;", "매출 세금계산서 발행", "가을 견본 축제"]) expect(h).toContain(x);
    expect(h).not.toContain("메일로 전달");
  });
  it("결과가 한 일과 같은 말이면 접은 줄에 두 번 적지 않는다", () => {
    expect(one({ detail: { result: "세금계산서 발행" } })).not.toContain("· 세금계산서 발행</span>");
    expect(one({ detail: { result: "발행 끝" } })).toContain("· 발행 끝");
  });
  it("누르면 처리 내용·결과·근거와 「고치기」「이어서 적기」", () => {
    const h = one({ detail: { action: "메일로 전달", evidence: [{ label: "발행 화면", url: "https://example.com/a" }] } }, { seeId: "a" });
    expect(h).toMatch(/data-see="" aria-expanded="true"/);
    for (const x of ["메일로 전달", 'href="https://example.com/a"', 'data-open="a"', 'data-cont="a"', "적은 결과 없음"]) expect(h).toContain(x);
  });
  it("「고치기」를 누르면 다른 화면과 같은 고치는 칸이 열린다", () => {
    const h = one({}, { seeId: "a" }, { openId: "a" });
    expect(h).toContain('id="wl-line-form"');
    expect(h).toMatch(/data-see="" aria-expanded="true"/);   // 줄 머리를 누르면 접힌다
  });
  it("분야 확인 필요·장부 경고·남은 다음 할 일은 접은 줄에서도 보인다", () => {
    const todo: Todo = { id: "t", title: "입금 확인", fromEntry: "a", createdAt: at(T), updatedAt: at(T) };
    const h = one({ areaCheck: true }, {}, { warn: () => "<b>장부 바뀜</b>" }, { todos: [todo] });
    expect(h).toContain("분야 확인 필요 1");
    expect(h.match(/분야 확인 필요/g)!.length).toBeGreaterThan(1);
    expect(h).toContain("<b>장부 바뀜</b>");
    expect(h).toContain('data-done="t"');
  });
  it("이어진 일지는 같은 날 안에서 원래 건 아래에, 원래 건이 다른 날이면 머리줄로", () => {
    const wl = linked(W({ entries: [E({ id: "r", text: "원래 일", date: "2099-01-05" }), E({ id: "n", text: "이은 일" })] }), "r", "n");
    const h = list(wl, S({ month: "2099-01", day: T }));
    expect(h).toMatch(/wl-root[^]*원래 일[^]*이은 일/);
    expect(h).toContain("wl-child");
  });
});

describe("이어서 적기", () => {
  it("안 끝난 다음 할 일이 있으면 그 할 일로, 없으면 한 일·프로젝트를 채운 새 일지로", () => {
    const todo: Todo = { id: "t", title: "입금 확인", fromEntry: "c", createdAt: at(T), updatedAt: at(T) };
    expect(continueOf({ ...wl0, todos: [todo] }, "c")).toEqual({ todo });
    expect(continueOf({ ...wl0, todos: [{ ...todo, doneOn: T }] }, "c")).toEqual({ pre: { text: "행사 정산 회의", project: "9001" } });
    expect(continueOf(wl0, "a")).toEqual({ pre: { text: "견본상사 계산서 확인" } });
  });
});
