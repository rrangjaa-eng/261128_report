// 현황 「그 밖의 할 일」 표 한 장(승인 목업 2026-12-27 KST): 이번 주 안에(노란 줄) · 천천히 해도 되는 것.
import { describe, expect, it } from "vitest";
import type { TodayItem } from "./today";
import { cellActs, renderTodo, soon, sortTodo, todoKind } from "./todoSheet";
import { groupOpen, openOnly } from "./report/filterTable";
import { TODO_LABEL } from "./report/checkActs";

const t = "2026-12-01";   // 화요일
const it1 = (o: Partial<TodayItem>): TodayItem => ({ id: "a", kind: "점검", title: "가", acts: [], ...o });
const draw = (items: TodayItem[], done = 0, notes = {}) => renderTodo({ items, today: t, done, notes });
const trOf = (h: string, id: string) => h.match(new RegExp(`<tr class="csh-x[^"]*" data-x="td-${id}"[\\s\\S]*?</tr>`))![0];
const bodyOf = (h: string, id: string) => h.match(new RegExp(`<tr class="xr" id="x-td-${id}"[\\s\\S]*?</div></td></tr>`))![0];

describe("그 밖의 할 일", () => {
  it("이번 주 안에 = 기한이 이번 주 일요일까지이거나, 기한 없이 「주의」인 것", () => {
    expect(soon({ due: "2026-11-30" }, t)).toBe(true);
    expect(soon({ due: "2026-12-06" }, t)).toBe(true);
    expect(soon({ due: "2026-12-07", level: "주의" }, t)).toBe(false);
    expect(soon({ level: "주의" }, t)).toBe(true);
    expect(soon({ level: "확인" }, t)).toBe(false);
    expect(soon({}, t)).toBe(false);
  });
  it("노란 줄이 먼저, 그 안은 기한 빠른 순, 기한 없는 것은 급한 순 다음 금액 큰 순", () => {
    const xs = [it1({ id: "p1", kind: "손익·프로젝트", grp: "프로젝트 차이", level: "확인", amt: 1 }), it1({ id: "p2", kind: "손익·프로젝트", grp: "프로젝트 차이", level: "확인", amt: 9 }),
      it1({ id: "ref", level: "참고" }), it1({ id: "later", due: "2026-12-20" }), it1({ id: "warn", level: "주의" }), it1({ id: "due", due: "2026-12-04" })];
    expect(sortTodo(xs, t).map((x) => x.id)).toEqual(["due", "warn", "later", "p2", "p1", "ref"]);
  });
  it("제목에 남은 가지 수, 한 줄에 이번 주 안에 할 일 수와 오늘 끝낸 일", () => {
    const h = draw([it1({ id: "a", due: "2026-11-28" }), it1({ id: "b", level: "확인" })], 2);
    expect(h).toContain("<h2>그 밖에 남은 일 2가지</h2>");
    expect(h).toContain("이번 주 안에 할 일 1가지가 노란 줄입니다. 오늘 끝낸 일은 2건입니다.");
    expect(draw([it1({ level: "확인" })])).toContain("이번 주 안에 꼭 할 일은 없습니다.");
    expect(draw([])).toContain("지금 확인할 것이 없습니다.");
  });
  it("줄: 할 일과 종류 · 언제까지 · 걸린 금액(원) · 왜 남아 있나, 급한 줄만 노랑", () => {
    const h = draw([it1({ id: "a", kind: "일지", title: "증빙 받기", due: "2026-11-28", sub: "일지의 다음 할 일" }), it1({ id: "b", kind: "세금", title: "원천세 납부", due: "2026-12-10", amt: 1234567 })]);
    const a = trOf(h, "a"), b = trOf(h, "b");
    expect(a).toContain('class="csh-x nd"'); expect(b).not.toContain(" nd");
    expect(a).toContain("11/28(토) 지남"); expect(a).toContain("is-low"); expect(a).toContain("<small>내 할 일</small>");
    expect(a).toContain("일지의 다음 할 일"); expect(b).toContain("12/10(목)"); expect(b).toContain("1,234,567");
    expect(trOf(draw([it1({ due: t })]), "a")).toContain("오늘");
  });
  it("기한이 없는 줄은 빈칸 대신 「기한 없음」, 급한 묶음에 든 까닭도 적는다. 종류는 이름보다 먼저 보인다", () => {
    const h = draw([it1({ id: "w", level: "주의", title: "아주 긴 이름" }), it1({ id: "c", level: "확인" })]);
    expect(trOf(h, "w")).toMatch(/data-l="언제까지"[^>]*>기한 없음<small>먼저 볼 것<\/small>/);
    expect(trOf(h, "c")).toMatch(/data-l="언제까지"[^>]*>기한 없음</);
    expect(trOf(h, "w").indexOf("<small>점검</small>")).toBeLessThan(trOf(h, "w").indexOf(">아주 긴 이름") + 1 || Infinity);
    expect(h).toContain("기한은 없지만 먼저 볼 것 1가지");
  });
  it("언제까지로 묶고, 종류로도 묶어 볼 수 있다(예전 묶음 순서 그대로)", () => {
    const h = draw([it1({ level: "주의" }), it1({ id: "b", kind: "손익·프로젝트", grp: "프로젝트 차이", level: "확인" })]);
    expect(h).toContain('data-by-when="0|이번 주 안에"'); expect(h).toContain('data-by-when="1|천천히 해도 되는 것"');
    expect(h).toContain('data-by-kind="0|프로젝트 차이"'); expect(h).toContain('data-by-kind="3|점검"');
    expect(h).toContain('data-ftby="kind"');
  });
  it("단추: 바로 처리하는 것 두 개까지 줄에, 나머지는 펼친 칸에. 하나도 빠지지 않는다", () => {
    const acts = [{ label: "근거 보기", hash: "#own/inv-1" }, { label: "더 끊을 것", own: { act: "invoice" as const, key: "P1", sig: "s", todo: "more" } }, { label: "이 금액으로 끝났음", own: { act: "invoice" as const, key: "P1", sig: "s", todo: "done" } },
      { label: TODO_LABEL, own: { act: "todo" as const, key: "k", todo: "t" } }];
    expect(cellActs(acts).map((a) => a.label)).toEqual(["더 끊을 것", "이 금액으로 끝났음"]);
    expect(cellActs([{ label: "파일 업로드", hash: "#own/chk", now: true }, { label: "확인함", own: { act: "seen", key: "k" } }]).map((a) => a.label)).toEqual(["파일 업로드", "확인함"]);
    expect(cellActs([acts[0]!, { label: "표 보기", hash: "#x" }]).map((a) => a.label)).toEqual(["근거 보기"]);
    const h = draw([it1({ acts })]);
    for (const l of ["더 끊을 것", "이 금액으로 끝났음"]) expect(trOf(h, "a")).toContain(`>${l}</button>`);
    expect(bodyOf(h, "a")).toContain(">일지 할 일로</button>"); expect(bodyOf(h, "a")).toContain('href="#own/inv-1"');
    for (const { label } of acts) expect(h.split(`>${label}<`)).toHaveLength(2);
    expect(draw([it1({ acts: [{ label: "잇기", fix: "trades|x" }] })])).toContain('data-todo-fix="trades|x"');
    expect(draw([it1({ acts: [{ label: "일부 처리", todo: "a", todoHow: "part" }] })])).toContain('data-todo-done="a" data-how="part"');
    expect(draw([it1({ acts: [{ label: "일지 할 일에 있음", own: { act: "todo", key: "k" }, off: true }] })])).toContain(" disabled>일지 할 일에 있음");
  });
  it("펼치면 근거를 이름과 값으로, 근거 값이 없으면 까닭 글 전체", () => {
    expect(bodyOf(draw([it1({ facts: [["장부 이익", "100원"]] })]), "a")).toContain("<td>장부 이익</td><td>100원</td>");
    expect(bodyOf(draw([it1({ sub: "까닭 글" })]), "a")).toContain("까닭 글");
  });
  it("종류의 합계 설명은 그 종류 줄이 있을 때만 표 아래 한 줄", () => {
    const n = { "프로젝트 차이": '합계 <a href="#own/gap-rows">차이 표 전부</a>' };
    expect(draw([it1({ kind: "손익·프로젝트", grp: "프로젝트 차이" })], 0, n)).toContain('<h4>프로젝트 차이</h4>합계 <a href="#own/gap-rows">차이 표 전부</a>');
    expect(draw([it1({})], 0, n)).not.toContain("차이 표 전부");
  });
  it("특수 글자는 막는다", () => {
    const h = draw([it1({ id: 'fix-trades|"<x>', title: "<b>" })]);
    expect(h).not.toContain("<x>"); expect(h).toContain("&lt;b&gt;");
  });
});

it("종류를 정해 온 주소(#today/todo/invoice)는 종류로 묶고 그 묶음만 편다(문제 분석 7-2)", () => {
  expect(todoKind("#today/todo/invoice")).toBe("1|계산서 미발행");
  for (const h of ["#today/todo", "#today/todo/x", "#today", "#own/invoice"]) expect(todoKind(h)).toBeNull();
  const s = { k: "all", q: "가", g: "", sort: "", dir: 1 as const, more: 15 }, names = ["0|프로젝트 차이", "1|계산서 미발행"];
  openOnly(s, "kind", names[1]!);
  expect(s).toMatchObject({ by: "kind", q: "" });
  expect(names.map((n) => groupOpen(s, { k: "all" }, names, n))).toEqual([false, true]);
});
