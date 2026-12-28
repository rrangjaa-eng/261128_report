// 첫 장(총괄·처리 내역·진행 중)과 붙임이 같은 「업무 한 건」을 쓰는지(코드 검토 2026-12-25).
import { afterEach, describe, expect, it } from "vitest";
import { emptyWorklog, type Entry, type Report, type ReportKind, type Todo, type Worklog } from "./model";
import { draftItems, editLine, lines, newReport } from "./draft";
import { buildPage, reportHtml } from "./paper";
import { setLedger } from "./ledger";
import { mergeWorklog } from "./store";
import { dutyPicksHtml, whoOf } from "./uiParts";

const D = "2099-01-05", t = `${D}T01:00:00Z`; // 테스트용 가상 자료
const en = (id: string, text: string, x: Partial<Entry> = {}): Entry => ({ id, date: D, area: "기타", text, qty: [], createdAt: t, updatedAt: t, ...x });
const td = (id: string, title: string, x: Partial<Todo> = {}): Todo => ({ id, title, createdAt: t, updatedAt: t, ...x });
const W = (x: Partial<Worklog>): Worklog => ({ ...emptyWorklog(), ...x });
const rep = (wl: Worklog, k: ReportKind = "week", d = D) => newReport(wl, k, d, "r", t);
const TODAY = "2099-02-20";
const page = (wl: Worklog, r: Report = rep(wl)) => buildPage(r, wl, TODAY).page;
const text = (wl: Worklog, r: Report = rep(wl)) => reportHtml(r, wl, TODAY).replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
const first = (s: string) => s.split("|붙임|")[0]!;
const sum = (wl: Worklog, r?: Report) => { const p = page(wl, r); return [p.duties.reduce((n, d) => n + d.done, 0), p.duties.reduce((n, d) => n + d.ongoing, 0)]; };
const acts = (wl: Worklog, r?: Report) => page(wl, r).duties.reduce((n, d) => n + d.acts, 0);
const key = (r: Report, pre: string, has = "") => r.items.find((x) => x.key.startsWith(pre) && x.text.includes(has))!.key;
const hide = (r: Report, k: string) => editLine(r, k, r.items.find((x) => x.key === k)!.text, t, true);
const ledger = (n = 3, x = {}) => setLedger({ vouchers: Array.from({ length: n }, (_, i) => ({ inserted: D, time: `09:0${i}`, type: "일반전표", src: "카드", key: `20990105-${i}`, ...x })), noInsert: 0, excluded: 0, asOf: "2099-01-06" } as never);
const dv = (id: string, x: Partial<Entry> = {}) => en(id, "장부 전표 3건 입력", { area: "회계·증빙" as never, drafts: [{ id: `초안|전표|${x.date ?? D}`, n: 3, made: "장부 전표 3건 입력" }], ...x });
afterEach(() => setLedger(null as never));

describe("건수는 적은 내용이나 고르기에 따라 바뀌지 않는다", () => {
  it("전표가 있을 때 조치를 적거나 따로 싣기를 골라도 완료 건수가 같다", () => {
    ledger();
    const es = [en("a", "장부 전표 정리"), en("b", "장부 전표 대사")], rich = [es[0]!, { ...es[1]!, detail: { action: "차이 확인" } }];
    const w = W({ entries: es }), r = rep(w);
    expect(sum(w)).toEqual([3, 0]); expect(sum(W({ entries: rich }))).toEqual([3, 0]);
    expect(sum(w, { ...r, dutyPicks: { "회계·세무": ["a", "b"] } } as Report)).toEqual([3, 0]);
  });
  it("전표 입력은 초안을 넣든 안 넣든, 초안에 조치를 적든 한 건", () => {
    ledger();
    for (const es of [[], [dv("a")], [dv("a"), dv("b", { date: "2099-01-06" })], [dv("a", { detail: { action: "카드 전표" } }), dv("b")]]) expect(sum(W({ entries: es }))).toEqual([1, 0]);
  });
});

describe("처리 건수는 실제로 처리한 수(사용자 2026-12-25 「이어진 일도 각각 건수로」)", () => {
  const link = (id: string, from: string, date: string) => [en(id, "회신 확인", { date }), td(`t-${id}`, "회신 확인", { fromEntry: from, doneOn: date, entryId: id })] as const;
  it("이어진 일은 날마다 처리한 기록을 각각 세고, 완료 업무는 하나", () => {
    const [b, tb] = link("b", "a", "2099-01-06"), [c, tc] = link("c", "b", "2099-01-07"), w = W({ entries: [en("a", "임대차 계약 검토"), b, c], todos: [tb, tc] });
    expect(acts(w)).toBe(3); expect(sum(w)).toEqual([1, 0]);
  });
  it("진행 중인 업무도 이 기간에 처리한 만큼 센다", () => {
    const [b, tb] = link("b", "a", "2099-01-06"), w = W({ entries: [en("a", "임대차 계약 검토"), b], todos: [tb, td("n", "계약서 날인", { fromEntry: "b" })] });
    expect(acts(w)).toBe(2); expect(sum(w)).toEqual([0, 1]);
    const next = rep(w, "week", "2099-01-14"); expect(acts(w, next)).toBe(0); expect(sum(w, next)).toEqual([0, 1]);
  });
  it("일지 없이 끝낸 할 일은 한 건, 일지로 끝낸 할 일은 일지 한 건만", () => {
    expect(acts(W({ todos: [td("t", "비품 구매", { doneOn: D })] }))).toBe(1);
    expect(acts(W({ entries: [en("a", "비품 구매")], todos: [td("t", "비품 구매", { doneOn: D, entryId: "a" })] }))).toBe(1);
  });
  it("전표는 입력한 수, 초안을 넣거나 직접 쓴 일지에 붙여도 다시 세지 않는다", () => {
    ledger();
    for (const es of [[], [dv("a")], [dv("a", { detail: { action: "카드 전표" } })], [en("m", "장부 전표 정리", { drafts: [{ id: `초안|전표|${D}`, n: 3 }] })]]) { expect(acts(W({ entries: es }))).toBe(3); expect(sum(W({ entries: es }))).toEqual([1, 0]); }
    expect(acts(W({ entries: [dv("a"), en("b", "거래처 원장 대사")] }))).toBe(4);
  });
  // 두 날치 장부: 5일 3건, 6일 2건
  const two = () => setLedger({ vouchers: [D, D, D, "2099-01-06", "2099-01-06"].map((d, i) => ({ inserted: d, time: `09:0${i}`, type: "일반전표", src: "카드", key: `2099-${i}` })), noInsert: 0, excluded: 0, asOf: "2099-01-07" } as never);
  const link2 = [{ id: `초안|전표|${D}`, n: 3 }];
  const duties = (w: Worklog, r?: Report) => page(w, r).duties.filter((d) => d.acts || d.done || d.ongoing).map((d) => [d.duty, d.acts, d.done, d.ongoing]);
  it("하루치 전표 줄만 빼면 그날 건수만 빠진다", () => {
    two(); const w = W({ entries: [dv("a"), dv("b", { date: "2099-01-06", drafts: [{ id: "초안|전표|2099-01-06", n: 2, made: "장부 전표 3건 입력" }] })] }), r = rep(w);
    expect(duties(w)).toEqual([["회계·세무", 5, 1, 0]]);
    const h = hide(r, key(r, "w:e:a")); expect(duties(w, h)).toEqual([["회계·세무", 2, 1, 0]]); expect(first(text(w, h))).toContain("전표 2건 입력");
  });
  it("전표를 근거로 붙인 일지를 빼면 전표도 빠지고, 이어진 초안도 같다", () => {
    ledger();
    for (const w of [W({ entries: [en("m", "장부 전표 정리", { drafts: link2 })] }), W({ entries: [dv("m")], todos: [td("t", "증빙 확인", { fromEntry: "m" })] })]) {
      const r = rep(w); expect(duties(w, hide(r, key(r, "w:")))).toEqual([]);
    }
  });
  it("전표를 붙인 일지는 종류가 다르거나 진행 중이어도 그 일지 한 업무", () => {
    ledger();
    expect(duties(W({ entries: [en("m", "급여 전표 입력", { drafts: link2 })] }))).toEqual([["인사·급여", 3, 1, 0]]);
    expect(duties(W({ entries: [en("m", "장부 전표 정리", { drafts: link2 })], todos: [td("t", "증빙 확인", { fromEntry: "m" })] }))).toEqual([["회계·세무", 3, 0, 1]]);
    expect(first(text(W({ entries: [en("m", "급여 전표 입력", { drafts: link2 })] })))).toContain("전표 3건 입력");
  });
  it("장부가 없거나 대표 승인이어도 같은 종류 초안은 업무 하나", () => {
    const pay = (id: string, date: string, n: number) => en(id, `지급요청 대표 승인 ${n}건(출금 완료 뒤)`, { date, drafts: [{ id: `초안|대표 승인|${date}`, n, made: "x" }] });
    expect(duties(W({ entries: [pay("a", D, 1), pay("b", "2099-01-06", 2)] }))).toEqual([["자금", 3, 1, 0]]);
    expect(duties(W({ entries: [dv("a"), dv("b", { date: "2099-01-06" })] }))).toEqual([["회계·세무", 6, 1, 0]]);
  });
  it("초안 일지의 날짜를 다른 주로 옮겨도 전표 건수는 입력한 주에서만", () => {
    ledger(); const w = W({ entries: [dv("a", { date: "2099-01-12", drafts: [{ id: `초안|전표|${D}`, n: 3, made: "장부 전표 3건 입력" }] })] });
    expect(acts(w)).toBe(3); expect(acts(w, rep(w, "week", "2099-01-12"))).toBe(1);
  });
  it("일일 처리 내역도 붙인 전표를 두 줄로 적지 않는다", () => {
    ledger(); const w = W({ entries: [en("m", "장부 전표 정리", { drafts: link2 })] }), s = first(text(w, rep(w, "day")));
    expect(s.match(/전표 3건 입력/g)).toHaveLength(1); expect(s).toContain("|장부 전표 정리|전표 3건 입력|"); expect(s).not.toContain("|전표 입력|");
  });
  it("장부 자료가 없으면 초안에 적힌 건수로 센다", () => { expect(acts(W({ entries: [dv("a")] }))).toBe(3); });
  it("뺀 줄은 처리 건수에서도 빠지고, 글만 고친 줄은 그대로", () => {
    ledger();
    const w = W({ entries: [dv("a"), en("b", "거래처 원장 대사")] }), r = rep(w), a = key(r, "w:e:a"), b = key(r, "w:e:b");
    expect(acts(w, hide(r, a))).toBe(1); expect(acts(w, hide(r, b))).toBe(3); expect(acts(w, editLine(r, a, "카드 전표 입력", t))).toBe(4);
  });
  it("총괄 표의 칸 이름에 단위 차이가 보인다", () => { expect(first(text(W({ entries: [en("a", "비품 구매")] })))).toContain("|처리 건수|완료 업무|진행 업무|"); });
});

describe("행 수정에서 뺀 줄·고친 줄은 첫 장도 따른다", () => {
  it("넣은 전표 줄을 모두 빼면 첫 장에서도 빠지고, 하나만 빼면 남는다", () => {
    ledger();
    const w = W({ entries: [dv("a"), dv("b")] }), r = rep(w), one = hide(r, key(r, "w:e:a")), all = hide(one, key(r, "w:e:b"));
    expect(sum(w, one)).toEqual([1, 0]); expect(sum(w, all)).toEqual([0, 0]); expect(first(text(w, all))).not.toContain("전표 3건 입력");
    const day = rep(W({ entries: [dv("a")] }), "day"), dw = W({ entries: [dv("a")] });
    expect(first(text(dw, day))).toContain("전표 3건 입력"); expect(first(text(dw, hide(day, key(day, "w:"))))).not.toContain("전표 3건 입력");
  });
  const open = W({ entries: [en("c", "임대차 계약 검토", { detail: { next: { what: "회신 확인", who: "", due: "2099-01-20" } } })], todos: [td("t", "회신 확인", { fromEntry: "c", due: "2099-01-20" })] });
  it("진행 중인 정기 일지도 빼는 줄이 있고, 어느 줄로 빼도 보고서 전체에서 빠졌다가 함께 돌아온다", () => {
    const r = rep(open); expect(sum(open)).toEqual([0, 1]);
    for (const pre of ["o:", "w:"]) {
      const h = hide(r, key(r, pre)); expect(sum(open, h)).toEqual([0, 0]); expect(text(open, h)).not.toContain("임대차 계약 검토");
      expect(lines(h).filter((l) => /^[ow]:/.test(l.item.key)).every((l) => l.hidden)).toBe(true);
      const other = key(r, pre === "o:" ? "w:" : "o:"), back = editLine(h, other, r.items.find((x) => x.key === other)!.text, t);
      expect(lines(back).some((l) => l.hidden)).toBe(false);
    }
  });
  it("업무 줄에서 고친 제목이 진행 중에도 나온다", () => {
    const r = rep(open), k = key(r, "w:"), e = editLine(r, k, r.items.find((x) => x.key === k)!.text.replace("임대차 계약 검토", "사무실 재계약"), t);
    expect(page(open, e).ongoing.map((x) => x.title)).toEqual(["사무실 재계약"]);
  });
  it("제목만 고치면 처리 내용은 그대로", () => {
    const w = W({ entries: [en("a", "2월 급여대장 작성", { detail: { action: "명세 대사", result: "이상 없음", resultDate: D } }), en("b", "4대보험 신고")] }), r = rep(w), k = key(r, "w:e:a");
    const e = editLine(r, k, r.items.find((x) => x.key === k)!.text.replace("2월 급여대장 작성", "급여 확정"), t), row = page(w, e).done.find((x) => x.title === "급여 확정")!;
    expect(row.how).toContain("명세 대사, 이상 없음");
  });
  it("모아 적은 월간 한 줄을 고치면 첫 장에서도 한 줄이고 건수는 그대로", () => {
    const w = W({ entries: ["2099-01-05", "2099-01-12", "2099-01-19"].map((date, i) => en(`e${i}`, "사무실 청소 점검", { date })) }), r = rep(w, "month"), k = key(r, "w:");
    const e = editLine(r, k, r.items.find((x) => x.key === k)!.text.replace("사무실 청소 점검", "사무실 환경 점검"), t);
    expect(page(w, e).done.filter((x) => x.title === "사무실 환경 점검")).toMatchObject([{ n: 3, first: "2099-01-05", last: "2099-01-19" }]);
  });
});

describe("이 기간에 끝난 일은 일지가 없어도 처리한 업무", () => {
  it("일지 없이 끝낸 할 일은 일일·주간·월간에 한 건, 일지에 안 넣기로 한 것은 빼고, 다음 기간에는 없다", () => {
    const w = W({ todos: [td("a", "비품 발주", { doneOn: D, doneAt: t, log: "ask" }), td("b", "개인 메모", { doneOn: D, doneAt: t, log: "off" })] });
    for (const k of ["day", "week", "month"] as const) { const s = text(w, rep(w, k)); expect(sum(w, rep(w, k))).toEqual([1, 0]); expect(first(s)).toContain("비품 발주"); expect(s).not.toContain("개인 메모"); expect(s).not.toContain("이 기간 기록 없음"); }
    expect(sum(w, rep(w, "week", "2099-01-14"))).toEqual([0, 0]);
    const r = rep(w); expect(sum(w, hide(r, key(r, "w:")))).toEqual([0, 0]);
    const d = rep(w, "day"); expect(first(text(w, hide(d, key(d, "w:"))))).not.toContain("비품 발주");
  });
  it("지난달에 적고 이번 달에 끝낸 업무는 이번 달 완료", () => {
    const w = W({ entries: [en("a", "복합기 견적 비교")], todos: [td("t", "복합기 설치 확인", { fromEntry: "a", doneOn: "2099-02-10" })] });
    expect(sum(w, rep(w, "month"))).toEqual([0, 1]);
    const feb = rep(w, "month", "2099-02-10"); expect(sum(w, feb)).toEqual([1, 0]);
    expect(page(w, feb).done[0]).toMatchObject({ how: expect.stringContaining("복합기"), first: "2099-02-10", last: "2099-02-10" });
    expect(sum(w, rep(w, "month", "2099-03-10"))).toEqual([0, 0]);
  });
});

describe("첫 장과 붙임의 진행 중이 같다", () => {
  it("결과를 비운 이슈 일지, 확인일 없는 결과가 있는 일지", () => {
    const w = W({ entries: [en("a", "프린터 고장 접수", { kind: "이슈" }), en("b", "요금 정산", { detail: { result: "정산 끝" } }), en("d", "창고 정리 계획")], todos: [td("t", "창고 정리", { fromEntry: "d" })] });
    for (const k of ["day", "week", "month", "year"] as const) {
      const r = rep(w, k);
      expect(r.items.filter((x) => x.key.startsWith("o:")).map((x) => x.key.slice(2))).toEqual(page(w, r).ongoing.map((x) => x.key));
      expect(sum(w, r)).toEqual([2, 1]);
    }
  });
  it("순서도 같다: 업무 구분 차례", () => {
    const w = W({ entries: [en("a", "사무실 청소 점검"), en("b", "매출 세금계산서 발행")], todos: [td("x", "확인", { fromEntry: "a" }), td("y", "회신 확인", { fromEntry: "b" })] }), r = rep(w), o = r.items.filter((x) => x.key.startsWith("o:")).map((x) => x.key.slice(2));
    expect(o).toEqual(["e:b", "e:a"]); expect(page(w, r).ongoing.map((x) => x.key)).toEqual(o);
  });
  it("진행 중 줄에 남은 일과 기한을 적는다", () => {
    const w = W({ todos: [td("t", "회신 확인", { fromEntry: "c", due: "2099-01-20" })], entries: [en("c", "계약 검토")] });
    expect(draftItems(w, "week", D, "2099-01-11").find((x) => x.key === "o:e:c")!.text).toBe("[진행 중] 계약 검토 — 다음 조치: 회신 확인 · 1. 20.까지");
  });
});

describe("장부 전표", () => {
  it("전표만 있는 업무의 완료일은 실제 입력한 날", () => {
    ledger();
    expect(page(W({}), rep(W({}), "month")).done[0]).toMatchObject({ first: D, last: D });
  });
  it("입력 시각이 없는 전표도 일일 처리 내역에 나온다", () => {
    ledger(2, { time: "" });
    const s = first(text(W({}), rep(W({}), "day"))); expect(s).toContain("전표 2건 입력"); expect(s).not.toContain("업무 처리 내역|해당 없음");
  });
});

it("따로 싣기 선택지에는 뺀 업무와 전표 초안이 없다", () => {
  ledger();
  const w = W({ entries: [dv("a"), en("b", "거래처 원장 대사"), en("c", "부가세 신고 준비")] }), r = rep(w), h = dutyPicksHtml(w, hide(r, key(r, "w:e:b")), TODAY);
  expect(h).toContain("부가세 신고 준비"); expect(h).not.toMatch(/원장 대사|장부 전표/);
});

it("창을 연 사이 다른 기기에서 온 이름은 손대지 않은 쪽이면 덮지 않는다", () => {
  const f = (from: string, to: string, title = "") => { const d = new FormData(); d.set("from-name", from); d.set("to-name", to); if (title) d.set("to-title", title); return d; };
  const was = whoOf(f("가", "나"), "2099-01-01T00:00:00Z", undefined), now = whoOf(f("가", "라"), "2099-01-02T00:00:00Z", was);
  expect(whoOf(f("다", "나"), "2099-01-03T00:00:00Z", was, now)).toMatchObject({ from: { name: "다" }, to: { name: "라", at: "2099-01-02T00:00:00Z" } });
  expect(whoOf(f("다", "", "대표이사"), "2099-01-03T00:00:00Z", undefined, now).to).toEqual(now.to);
});
it("이름을 처음 적을 때도 손대지 않은 쪽은 다른 기기의 이름을 덮지 않는다", () => {
  const f = (from: string, to: string) => { const d = new FormData(); d.set("from-name", from); d.set("from-title", "재무 담당"); d.set("to-name", to); d.set("to-title", "대표이사"); return d; };
  const b = W({ paper: whoOf(f("가", ""), "2099-01-01T00:00:00Z", undefined) }), a = W({ paper: whoOf(f("", "나"), "2099-01-02T00:00:00Z", undefined) });
  expect(a.paper).not.toHaveProperty("from");
  for (const m of [mergeWorklog(a, b), mergeWorklog(b, a)]) expect([m.paper!.from!.name, m.paper!.to!.name]).toEqual(["가", "나"]);
});
it("작성과 수신을 두 기기에서 따로 고쳐도 둘 다 남는다", () => {
  const f = (from: string, to: string) => { const d = new FormData(); d.set("from-name", from); d.set("to-name", to); return d; };
  const base = W({ paper: whoOf(f("가", "나"), "2099-01-01T00:00:00Z", undefined) });
  const a = { ...base, paper: whoOf(f("다", "나"), "2099-01-02T00:00:00Z", base.paper) }, b = { ...base, paper: whoOf(f("가", "라"), "2099-01-03T00:00:00Z", base.paper) };
  for (const m of [mergeWorklog(a, b), mergeWorklog(b, a)]) expect([m.paper!.from!.name, m.paper!.to!.name]).toEqual(["다", "라"]);
});
