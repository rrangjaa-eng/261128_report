// 업무일지 자동 초안(사용자 2026-12-25): 위하고 전표 입력·인트라넷 승인 기록 → 날짜별 초안 → 확인한 것만 일지. 테스트용 가상 자료.
import { describe, expect, it } from "vitest";
import type { PlanEntry } from "./planentry";
import { addDraft, attachDraft, DRAFT_FROM, draftsOf, entryFromDraft } from "./drafts";
import { emptyWorklog, setEvOff, type Entry, type Worklog } from "./model";
import type { Ledger } from "./ledger";
import { payReviewsFrom, recordPayApprovals } from "./payreview";
import { aggregate } from "./aggregate";
import { candidates } from "./events";
import { mergeWorklog } from "./store";
import { dayFlow } from "./flow";

const T = "2027-01-06", D = "2027-01-05", NOW = "2027-01-06T01:00:00.000Z";
const vs = (n: number, src: string, h = "09", day = D) => Array.from({ length: n }, (_, i) => ({ inserted: day, time: `${h}:${String(i).padStart(2, "0")}`, type: "일반전표", src, key: `20270105-${h}${String(i).padStart(3, "0")}` }));
const ledger = (vouchers: Ledger["vouchers"]): Ledger => ({ vouchers, noInsert: 0, excluded: 0, asOf: T });
const pay = (no: string, mgmt: string, ceo = "미승인") => ({ 번호: no, quo_num: `9${no}`, 등록일: "2027-01-04 10:00:00", 관리팀승인: mgmt, 사장님승인: ceo, 파트너: `가상거래처${no}`, 행사명: `가상행사${no}`, 금액: "1,000" });
const pays = (...r: ReturnType<typeof pay>[]) => payReviewsFrom(r as never, `${D}T09:00:00Z`);
const entry = (o: Partial<Entry>): Entry => ({ id: "e1", kind: "정기", date: D, area: "기타", text: "직접 쓴 일지", qty: [], createdAt: NOW, updatedAt: NOW, ...o });

describe("날짜별 초안", () => {
  it("전표는 입력한 날 하루 한 줄, 출처별 건수를 함께 적는다", () => {
    const d = draftsOf(emptyWorklog(), ledger([...vs(2, "카드"), ...vs(1, "직접 입력", "10"), ...vs(1, "카드", "11", T)]), null, T);
    expect(d.map((x) => [x.date, x.n, x.text])).toEqual([[T, 1, "장부 전표 1건 입력(카드 1)"], [D, 3, "장부 전표 3건 입력(카드 2 · 직접 입력 1)"]]);
    expect(d[1]!.vouchers).toHaveLength(3);
  });
  it("관리팀 승인·대표 승인은 새로 승인된 것을 확인한 날 한 줄씩", () => {
    let wl = recordPayApprovals(emptyWorklog(), pays(pay("1", "승인"), pay("2", "반려")), "2027-01-04");
    wl = recordPayApprovals(wl, pays(pay("1", "반려"), pay("2", "수락완료", "수락완료")), D);
    const d = draftsOf(wl, null, pays(pay("1", "반려"), pay("2", "수락완료", "수락완료")), T).filter((x) => x.date === D);
    expect(d.map((x) => x.text)).toEqual(["지급요청 관리팀 승인 1건", "지급요청 대표 승인 1건(출금 완료 뒤)"]);
    expect(d[1]!.pays).toEqual([{ no: "2", partner: "가상거래처2", event: "가상행사2", amount: "1,000" }]);
  });
  it("기록을 시작할 때 이미 대표 승인돼 있던 건은 날짜를 모르므로 초안을 만들지 않는다", () => {
    const p = pays(pay("1", "수락완료", "수락완료"));
    const wl = recordPayApprovals({ ...emptyWorklog(), payApproved: { q91: "2026-12-10" } }, p, D);
    expect(wl.paidSeen).toEqual({ q91: "" });
    expect(draftsOf(wl, null, p, T)).toEqual([]);
    expect(recordPayApprovals(wl, p, T)).toBe(wl);
  });
  it("다른 기기와 합칠 때 「전부터 승인」이 나중에 본 날보다 이긴다", () => {
    const a = { ...emptyWorklog(), paidSeen: { q1: "", q2: "2027-01-05" } }, b = { ...emptyWorklog(), paidSeen: { q1: "2027-01-05", q2: "2027-01-04" } };
    expect(mergeWorklog(a, b).paidSeen).toEqual({ q1: "", q2: "2027-01-04" });
    expect(mergeWorklog(b, a).paidSeen).toEqual({ q1: "", q2: "2027-01-04" });
  });
  it("시작한 날보다 앞은 만들지 않는다", () => {
    expect(draftsOf(emptyWorklog(), ledger([...vs(1, "카드", "09", "2026-12-20"), ...vs(1, "카드", "09", DRAFT_FROM)]), null, "2026-12-26").map((x) => x.date)).toEqual([DRAFT_FROM]);
  });
});

describe("확인·안 씀", () => {
  const lg = ledger(vs(3, "카드"));
  it("다른 창이 같은 초안을 늦게 넣어도 그 사이 고치거나 지운 일지를 덮지 않는다", () => {
    const w = emptyWorklog(), d = draftsOf(w, lg, null, T)[0]!, a = addDraft(w, d, NOW), late = addDraft(w, d, "2027-01-06T05:00:00.000Z"), at = "2027-01-06T03:00:00.000Z";
    const fixed = { ...a, entries: a.entries.map((e) => ({ ...e, text: "고친 글", updatedAt: at })) }, gone = { ...a, entries: a.entries.map((e) => ({ ...e, deleted: true as const, updatedAt: at })) };
    for (const m of [mergeWorklog(fixed, late), mergeWorklog(late, fixed)]) expect(m.entries.map((e) => e.text)).toEqual(["고친 글"]);
    for (const m of [mergeWorklog(gone, late), mergeWorklog(late, gone)]) expect(m.entries.map((e) => e.deleted)).toEqual([true]);
    // 지운 것을 보고 다시 넣은 것은 새로 정한 것이므로 이긴다.
    const again = addDraft(gone, d, "2027-01-06T06:00:00.000Z");
    for (const m of [mergeWorklog(gone, again), mergeWorklog(again, gone)]) expect(m.entries.map((e) => e.deleted)).toEqual([undefined]);
  });
  const add = (wl: Worklog, e: Entry): Worklog => ({ ...wl, entries: [...wl.entries, e] });
  it("확인 전에는 업무 보고·사이트에서 한 일에 없고, 확인하면 그날 일지 한 건이 된다. 전표 건수는 처리량에 또 넣지 않는다", () => {
    const wl = emptyWorklog(), d = draftsOf(wl, lg, null, T)[0]!;
    expect(aggregate(wl, "week", "2027-01-04", "2027-01-10")).toMatchObject({ entries: [], qty: [] });
    expect(candidates(wl, T, 30)).toEqual([]);
    const w2 = add(wl, entryFromDraft(d, NOW));
    expect(aggregate(w2, "week", "2027-01-04", "2027-01-10").entries.map((e) => [e.date, e.text, e.area])).toEqual([[D, "장부 전표 3건 입력(카드 3)", "회계·증빙"]]);
    expect(aggregate(w2, "week", "2027-01-04", "2027-01-10").qty).toEqual([]);
    expect(draftsOf(w2, lg, null, T)).toEqual([]);
  });
  it("확인한 뒤 그날 전표가 늘면 늘어난 건수만 새 초안으로, 확인한 일지는 그대로", () => {
    const w = add(emptyWorklog(), entryFromDraft(draftsOf(emptyWorklog(), lg, null, T)[0]!, NOW));
    const d = draftsOf(w, ledger([...vs(3, "카드"), ...vs(2, "직접 입력", "15")]), null, T);
    expect(d.map((x) => [x.n, x.text])).toEqual([[2, "장부 전표 2건 추가 입력(직접 입력 2)"]]);
    expect(w.entries[0]!.text).toBe("장부 전표 3건 입력(카드 3)");
  });
  it("안 쓴 줄은 표시만 붙고, 건수가 늘어도 다시 묻지 않는다. 되돌릴 수 있다", () => {
    const id = draftsOf(emptyWorklog(), lg, null, T)[0]!.id, off = setEvOff(emptyWorklog(), [id], true, NOW);
    expect(draftsOf(off, ledger(vs(9, "카드")), null, T).map((x) => x.off)).toEqual([true]);
    expect(draftsOf(setEvOff(off, [id], false, NOW), lg, null, T).map((x) => x.off)).toEqual([false]);
  });
  it("확인한 일지를 지우면 초안이 돌아온다", () => {
    const w = add(emptyWorklog(), { ...entryFromDraft(draftsOf(emptyWorklog(), lg, null, T)[0]!, NOW), deleted: true });
    expect(draftsOf(w, lg, null, T)).toHaveLength(1);
  });
});

describe("두 창·근거 칸(검토 2026-12-25)", () => {
  const lg = ledger(vs(3, "카드")), first = (w: Worklog, l = lg) => draftsOf(w, l, null, T)[0]!;
  it("두 창에서 같은 초안을 넣어도 한 건, 지운 뒤 다시 넣으면 되살아난다. 늘어난 몫은 따로 한 건", () => {
    const w = emptyWorklog(), a = addDraft(w, first(w), NOW), b = addDraft(w, first(w), "2027-01-06T01:00:05.000Z");
    expect(mergeWorklog(a, b).entries).toHaveLength(1);
    const gone = { ...a, entries: a.entries.map((e) => ({ ...e, deleted: true as const })) }, again = addDraft(gone, first(gone), NOW);
    expect(again.entries).toHaveLength(1); expect(again.entries[0]!.deleted).toBeUndefined();
    expect(addDraft(a, first(a, ledger([...vs(3, "카드"), ...vs(2, "직접 입력", "15")])), NOW).entries).toHaveLength(2);
  });
  it("앞 일지를 지워 시작 건수가 겹쳐도 살아 있는 일지를 덮지 않는다", () => {
    const l4 = ledger(vs(4, "카드")), w1 = addDraft(emptyWorklog(), first(emptyWorklog(), ledger(vs(2, "카드"))), NOW), w2 = addDraft(w1, first(w1, l4), NOW);
    const cut = { ...w2, entries: w2.entries.map((e, i) => (i ? e : { ...e, deleted: true as const })) }, w3 = addDraft(cut, first(cut, l4), NOW);
    expect(w3.entries.filter((e) => !e.deleted)).toHaveLength(2);
  });
  it("넣은 일지에는 자료 출처를 적지 않는다(대표용에 수집 과정이 보이지 않게)", () => {
    expect(entryFromDraft(first(emptyWorklog()), NOW).detail).toBeUndefined();
  });
});

describe("직접 쓴 일지와 겹칠 때", () => {
  const lg = ledger(vs(3, "카드")), own = entry({ text: "카드 전표 정리", detail: { evidence: [{ label: "기존 근거", url: "" }] } });
  it("같은 날 같은 일로 보이는 일지를 알려 주고, 붙이면 근거만 더하고 글은 그대로 둔다", () => {
    const wl = { ...emptyWorklog(), entries: [own, entry({ id: "e2", text: "회의" }), entry({ id: "e3", date: T, text: "전표 입력" })] };
    const d = draftsOf(wl, lg, null, T)[0]!;
    expect(d.same.map((e) => e.id)).toEqual(["e1"]);
    const w2 = attachDraft(wl, d, "e1", T);
    expect(w2.entries).toHaveLength(3);
    expect(w2.entries[0]).toMatchObject({ text: "카드 전표 정리", drafts: [{ id: d.id, n: 3 }] });
    expect(w2.entries[0]!.detail!.evidence!.map((x) => x.label)).toEqual(["기존 근거", "장부 전표 3건 입력(카드 3)"]);
    expect(draftsOf(w2, lg, null, T)).toEqual([]);
  });
});

describe("하루 기록(한 일은 한 번만)", () => {
  const lg = ledger(vs(3, "카드")), base = entryFromDraft(draftsOf(emptyWorklog(), lg, null, T)[0]!, NOW);
  const texts = (e: Entry, day: string) => { const f = dayFlow({ ...emptyWorklog(), entries: [e] }, lg, day); return f.map((x) => x.kind); };
  it("전표 초안을 그대로 확인한 일지는 전표 입력 줄이 이미 있으므로 또 적지 않는다", () => {
    expect(texts(base, D)).toEqual(["전표", "전표", "전표"]);
    expect(texts(base, T)).toEqual([]);
  });
  it("글을 고쳐서 확인했으면 적은 내용이 보인다", () => {
    expect(texts({ ...base, text: "카드 전표 정리, 증빙 누락 2건 확인" }, T)).toEqual(["일지"]);
  });
});

describe("초안을 만들기 시작하는 날", () => {
  const plan = (day: string): PlanEntry => ({ key: `입금|${day}`, day, partner: "가상상사", io: "입금", due: "20270110", amount: 100 });
  it("자금계획 등록은 등록 기록이 남아 있는 12월 1일부터, 전표는 기능을 넣은 12월 21일부터", () => {
    const ds = draftsOf(emptyWorklog(), ledger([...vs(1, "카드", "09", "2026-12-18"), ...vs(1, "카드", "09", "2026-12-21")]), null, "2026-12-28", null, ["2026-11-30", "2026-12-01", "2026-12-18", "2026-12-24"].map(plan));
    expect(ds.map((d) => `${d.kind} ${d.date}`)).toEqual(["자금계획 등록 2026-12-24", "전표 2026-12-21", "자금계획 등록 2026-12-18", "자금계획 등록 2026-12-01"]);
  });
});
