import { describe, expect, it } from "vitest";
import { emptyWorklog, type Entry, type Todo, type Worklog } from "./model";
import { DUTIES } from "./duty";
import type { Ledger } from "./ledger";
import { addDraft, attachDraft, draftsOf } from "./drafts";
import { asOf } from "./matter";
import { BATCH_HOW } from "./batch";
import { dayRows, rolePage } from "./rolepage";

const t = "2099-01-05T01:00:00Z"; // 테스트용 가상 자료
const en = (id: string, text: string, x: Partial<Entry> = {}): Entry => ({ id, date: "2099-01-05", area: "기타", text, qty: [], caseId: null, createdAt: t, updatedAt: t, ...x });
const td = (id: string, title: string, x: Partial<Todo> = {}): Todo => ({ id, title, createdAt: t, updatedAt: t, ...x });
const S = "2099-01-01", E = "2099-01-31";
const page = (x: Partial<Worklog>, s = S, e = E, picks = {}) => rolePage({ ...emptyWorklog(), ...x }, s, e, { today: "2099-02-01", picks });

describe("대표용 첫 장 계산(사용자 2026-12-25 「업무가 진행됐다는 것만 보여주는 거야」)", () => {
  it("구분 다섯을 모두 싣고, 이어지지 않은 업무는 처리 건수 = 완료 + 진행", () => {
    const p = page({ entries: [en("a", "매출 세금계산서 발행"), en("b", "2월 급여대장 작성"), en("c", "사무실 임대차 계약 검토", { detail: { next: { what: "계약서 회신 확인", who: "", due: "" } } })], todos: [td("t", "계약서 회신 확인", { fromEntry: "c", due: "2099-02-10" })] });
    expect(p.duties.map((d) => d.duty)).toEqual([...DUTIES]);
    for (const d of p.duties) expect(d.acts).toBe(d.done + d.ongoing);
    expect(p.duties.reduce((n, d) => n + d.acts, 0)).toBe(3);
    expect(p.ongoing.map((x) => [x.title, x.due])).toEqual([["사무실 임대차 계약 검토", "2099-02-10"]]);
    expect(p.done.flatMap((x) => x.entries.map((e) => e.id)).sort()).toEqual(["a", "b"]);
  });
  it("같은 업무 종류는 한 줄로 모아 건수와 처음·마지막 날을 적는다", () => {
    const p = page({ entries: [en("a", "갑 거래처 세금계산서 발행"), en("b", "을 거래처 세금계산서 발행", { date: "2099-01-20" })] });
    expect(p.done).toHaveLength(1);
    expect(p.done[0]).toMatchObject({ duty: "회계·세무", type: "매출 세금계산서 발행", n: 2, first: "2099-01-05", last: "2099-01-20" });
  });
  it("처리 내용은 적힌 글·조치·결과만 쓴다", () => {
    const p = page({ entries: [en("a", "중복 매입 계산서 발견", { detail: { action: "발행처에 취소 요청", result: "정정 완료", resultDate: "2099-01-06" } })] });
    expect(p.done[0]!.how).toBe("중복 매입 계산서 발견, 발행처에 취소 요청, 정정 완료");
  });
  it("기간 뒤에 끝난 일은 그 기간에는 진행 중, 기간 뒤에 생긴 일은 없다", () => {
    const x: Partial<Worklog> = { entries: [en("a", "사무실 이전 검토", { caseId: "c" }), en("z", "계약 체결", { date: "2099-02-03", caseId: "c", detail: { result: "체결", resultDate: "2099-02-03" } })],
      cases: [{ id: "c", title: "사무실 이전", area: "총무", endedOn: "2099-02-03", createdAt: t, updatedAt: t } as never], todos: [td("n", "2월에 생긴 할 일", { createdAt: "2099-02-02T01:00:00Z" })] };
    expect(page(x).ongoing.map((o) => o.title)).toEqual(["사무실 이전"]);
    const feb = page(x, "2099-02-01", "2099-02-28");
    expect(feb.ongoing).toEqual([]); expect(feb.duties.reduce((n, d) => n + d.done, 0)).toBe(1);
  });
  it("아직 시작하지 않은 할 일과 반복 업무 할 일은 진행 중에 넣지 않는다", () => {
    expect(page({ todos: [td("a", "비품 구매"), td("b", "월 결산", { fromRoutine: "r|2099-01-31", due: "2099-01-31" })] }).ongoing).toEqual([]);
  });
  it("진행 상황에 대표의 결정을 재촉하는 말이 없다", () => {
    const p = page({ entries: [en("a", "복합기 교체 견적 비교", { kind: "이슈", caseId: "c", detail: { decisionNeeded: "업체 선정" } })], cases: [{ id: "c", title: "복합기 교체", area: "총무", createdAt: t, updatedAt: t } as never] });
    expect(p.ongoing).toHaveLength(1); expect(JSON.stringify(p.ongoing.map((o) => [o.title, o.how]))).not.toMatch(/결정|결재|선정/);
  });
  it("정기 업무 기한 준수를 구분마다 나눈다", () => {
    const p = page({ routines: [{ id: "r", title: "원천세 신고", every: "month", day: 10 } as never], todos: [td("b", "원천세 신고", { fromRoutine: "r|2099-01-12", due: "2099-01-12", doneOn: "2099-01-09" })] });
    expect(p.duties.find((d) => d.duty === "회계·세무")).toMatchObject({ kept: 1, keptAll: 1 });
  });
  it("일지로 옮기지 않은 처리 기록은 완료로 세고, 자료 수집은 넣지 않는다", () => {
    const p = page({ events: [{ id: "이체 파일|1", type: "이체 파일", at: t, date: "2099-01-05", label: "이체" }, { id: "자료 수집|1", type: "자료 수집", at: t, date: "2099-01-05", label: "수집" }] });
    expect(p.done.map((x) => [x.duty, x.type, x.n, x.how])).toEqual([["자금", "지급요청 확인·지급", 1, "대량이체 1회"]]);
  });
  it("직접 고른 일지를 그 업무의 처리 내용으로 먼저 쓴다", () => {
    const es = [en("a", "갑 거래처 세금계산서 발행"), en("b", "을 거래처 세금계산서 발행", { detail: { result: "전송 확인", resultDate: "2099-01-05" } })];
    expect(page({ entries: es }).done.map((x) => [x.title, x.n, x.how])).toEqual([["을 거래처 세금계산서 발행", 1, "전송 확인"], ["매출 세금계산서 발행", 1, "갑 거래처 세금계산서 발행"]]);
    expect(page({ entries: es }, S, E, { "회계·세무": ["a"] }).done[0]).toMatchObject({ title: "갑 거래처 세금계산서 발행", n: 1 });
  });
  it("asOf 는 원본을 바꾸지 않는다", () => {
    const wl: Worklog = { ...emptyWorklog(), todos: [td("a", "x", { doneOn: "2099-02-03" })] }, copy = JSON.stringify(wl);
    expect(asOf(wl, E).todos[0]!.doneOn).toBeUndefined(); expect(JSON.stringify(wl)).toBe(copy);
  });
  it("따로 싣지 않은 같은 종류의 일은 「외 N건」으로 센다", () => {
    const p = page({ entries: ["갑", "을", "병"].map((x, i) => en(`e${i}`, `${x} 거래처 세금계산서 발행`)) });
    expect(p.done).toHaveLength(1); expect(p.done[0]!.how).toMatch(/ 외 2건$/);
  });
  it("장부에서 센 건수는 그 업무 줄에 붙이고, 일지가 없으면 한 건으로 만든다", () => {
    const extra = { 전표: { "2099-01-05": 7 } };
    const a = rolePage(emptyWorklog(), S, E, { today: "2099-02-01", extra });
    expect(a.done.map((x) => [x.duty, x.n, x.how])).toEqual([["회계·세무", 1, "전표 7건 입력"]]);
    const d = en("d", "장부 전표 7건 입력(카드 7)", { drafts: [{ id: "초안|전표|2099-01-05", n: 7, made: "장부 전표 7건 입력(카드 7)" }] });
    expect(rolePage({ ...emptyWorklog(), entries: [d] }, S, E, { today: "2099-02-01", extra }).done.map((x) => [x.n, x.how])).toEqual([[1, "전표 7건 입력"]]);
  });
  it("보고서에서 뺀 줄은 첫 장에서도 빠지고, 고친 문장은 첫 장에도 쓴다", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [en("a", "매출 세금계산서 발행"), en("b", "사무실 청소 점검")] };
    const p = rolePage(wl, S, E, { today: "2099-02-01", said: new Map([["a", null], ["b", { line: "w:e:b", title: "사무실 환경 점검", how: "이상 없음" }]]) });
    expect(p.done.map((x) => [x.title, x.how])).toEqual([["사무실 환경 점검", "이상 없음"]]);
  });
});

describe("일일 업무 보고의 처리 내역(사용자 2026-12-25 「일일은 시간도 다 보이게 해」)", () => {
  const D = "2099-01-05", at = (hm: string) => new Date(`${D}T${hm}:00+09:00`).toISOString();
  const e = (id: string, hm: string, text: string, x: Partial<Entry> = {}) => en(id, text, { createdAt: at(hm), ...x });
  const rows = (es: Entry[], x: Partial<Worklog> = {}, lg: Ledger | null = null) => dayRows({ ...emptyWorklog(), entries: es, ...x }, lg, D, lg ? { extra: { 전표: { [D]: lg.vouchers.length } } } : {});
  const times = (rs: ReturnType<typeof rows>) => rs.map((r) => [r.title, r.from, r.to]);
  const book = (...hm: string[]): Ledger => ({ vouchers: hm.map((time, i) => ({ inserted: D, time, type: "일반전표", src: i % 2 ? "직접 입력" : "카드", key: `20990105-${i}` })), noInsert: 0, excluded: 0, asOf: D }) as never;
  it("기록이 한 번이면 그 시각만 적고, 앞 기록을 시작 시각으로 짐작하지 않는다(사용자 2026-12-25)", () => {
    const r = rows([e("a", "10:00", "매출 세금계산서 발행"), e("b", "11:20", "2월 급여대장 작성", { minutes: 30 })]);
    expect(r.map((x) => [x.duty, x.title, x.from, x.to])).toEqual([["회계·세무", "매출 세금계산서 발행", null, "10:00"], ["인사·급여", "2월 급여대장 작성", null, "11:20"]]);
  });
  it("동시에 한 업무는 첫 기록 ~ 마지막 기록이 겹친 그대로", () => {
    const r = rows([e("b", "10:10", "2월 급여대장 작성")], {}, book("09:40", "10:33", "14:05"));
    expect(times(r)).toEqual([["전표 입력", "09:40", "14:05"], ["2월 급여대장 작성", null, "10:10"]]);
    expect(r[0]!.how).toBe("전표 3건 입력(카드 2 · 직접 입력 1)");
  });
  it("같은 업무를 하루에 여러 번 기록하면 한 줄", () => {
    const x = { entries: [e("a", "10:00", "임대차 계약 검토"), e("b", "15:00", "회신 확인")], todos: [td("t", "회신 확인", { fromEntry: "a", entryId: "b", doneOn: D, doneAt: at("15:00") })] };
    const r = rows(x.entries, { todos: x.todos });
    expect(times(r)).toEqual([["임대차 계약 검토", "10:00", "15:00"]]); expect(r[0]!.how).toBe("회신 확인");
    const ev = (id: string, hm: string) => ({ id: `이체 파일|${id}`, type: "이체 파일" as const, at: at(hm), date: D, label: "이체" });
    expect(rows([], { events: [ev("1", "13:00"), ev("2", "16:30")] })).toMatchObject([{ title: "대량이체", how: "2회 처리", from: "13:00", to: "16:30" }]);
  });
  it("앞서 적은 일의 결과를 오늘 확인하면 오늘 처리 내역에도 나온다", () => {
    expect(rows([en("a", "지원금 신청", { date: "2099-01-02", createdAt: "2099-01-02T01:00:00Z", detail: { result: "승인 확인", resultDate: D } })])).toMatchObject([{ title: "지원금 신청", how: "승인 확인", to: null }]);
  });
  it("전표 입력은 장부의 입력 시각으로 한 줄. 다른 날 적은 일은 시각 없이 뒤에", () => {
    const lg: Ledger = { vouchers: ["09:00", "09:30"].map((time, i) => ({ inserted: D, time, type: "일반전표", src: "카드", key: `20990105-${i}` })), noInsert: 0, excluded: 0, asOf: D } as never;
    const r = rows([en("z", "계약서 보관", { createdAt: "2099-01-06T01:00:00Z" })], {}, lg);
    expect(r.map((x) => [x.title, x.from, x.to])).toEqual([["전표 입력", "09:00", "09:30"], ["계약서 보관", null, null]]);
    expect(r[0]!.how).toBe("전표 2건 입력(카드 2)");
  });
  const vd = (n: number, x: { made?: string; date?: string; at?: [string, string] } = {}) => { const { date = D, ...r } = x; return { id: `초안|전표|${date}`, n, ...r }; };
  const five = book("09:00", "09:30", "09:40", "15:00", "15:10");
  it("처리 기록을 일지로 옮기면 옮긴 시각이 아니라 처리한 시각", () => {
    const events = [{ id: "이체 파일|1", type: "이체 파일" as const, at: at("13:00"), date: D, label: "대량이체 파일 작성" }];
    expect(times(rows([e("a", "18:00", "대량이체 파일 작성", { fromEvent: "이체 파일|1" })], { events }))).toEqual([["대량이체 파일 작성", null, "13:00"]]);
    expect(times(rows([en("a", "대량이체 파일 작성", { fromEvent: "이체 파일|1", createdAt: "2099-01-06T01:00:00Z" })], { events }))).toEqual([["대량이체 파일 작성", null, "13:00"]]);
    expect(times(rows([e("a", "18:00", "대량이체 파일 작성", { fromEvent: "이체 파일|없음" })], { events: [] }))).toEqual([["대량이체 파일 작성", null, null]]);
  });
  it("전표를 나눠 가진 줄은 저마다 제 전표의 입력 시각만", () => {
    expect(times(rows([e("a", "10:00", "카드 전표 정리", { drafts: [vd(3, { at: ["09:00", "09:40"] })] })], {}, five))).toEqual([["카드 전표 정리", "09:00", "10:00"], ["전표 입력", "15:00", "15:10"]]);
    const edited = e(`d-전표-${D}-0`, "18:00", "카드 전표 정리", { drafts: [vd(3, { made: "장부 전표 3건 입력", at: ["09:00", "09:40"] })] });
    expect(times(rows([edited], {}, five))).toEqual([["카드 전표 정리", "09:00", "09:40"], ["전표 입력", "15:00", "15:10"]]);
    // 나중 것(3번째부터)을 고친 일지는 나중 전표의 시각.
    const later = e(`d-전표-${D}-3`, "18:00", "법인카드 전표 마감", { drafts: [vd(2, { made: "장부 전표 2건 추가 입력", at: ["15:00", "15:10"] })] });
    expect(times(rows([later], {}, five))).toEqual([["전표 입력", "09:00", "09:40"], ["법인카드 전표 마감", "15:00", "15:10"]]);
  });
  it("넣고 지우고 다시 넣거나, 늦게 쓴 일지에 먼저 붙여도 제 전표의 시각", () => {
    const pick = (wl: Worklog, n: number) => draftsOf(wl, { ...five, vouchers: five.vouchers.slice(0, n) } as Ledger, null, "2099-01-06")[0]!;
    const w1 = addDraft(emptyWorklog(), pick(emptyWorklog(), 3), at("18:00")), w2 = addDraft(w1, pick(w1, 5), at("18:01"));
    const gone: Worklog = { ...w2, entries: w2.entries.map((x, i) => (i ? x : { ...x, deleted: true as const })) }, again = pick(gone, 5);
    expect(again.vouchers!.map((v) => v.time)).toEqual(["09:00", "09:30", "09:40"]);
    const w3 = addDraft(gone, again, at("18:02")), named = { ...w3, entries: w3.entries.map((x) => (x.id === again.entryId && !x.deleted ? { ...x, text: "카드 전표 정리" } : x)) };
    const run = (wl: Worklog) => times(dayRows(wl, five, D, { extra: { 전표: { [D]: 5 } } }));
    expect(run(named)).toEqual([["카드 전표 정리", "09:00", "09:40"], ["전표 입력", "15:00", "15:10"]]);
    const own: Worklog = { ...emptyWorklog(), entries: [e("b", "08:00", "통장 전표 정리"), e("a", "08:30", "카드 전표 정리")] }, o1 = attachDraft(own, pick(own, 3), "a", at("18:00"));
    expect(run(attachDraft(o1, pick(o1, 5), "b", at("18:01")))).toEqual([["카드 전표 정리", "08:30", "09:40"], ["통장 전표 정리", "08:00", "15:10"]].sort((x, y) => x[1]!.localeCompare(y[1]!)));
  });
  it("시각을 남기지 않은 예전 일지가 일부만 가져갔으면 어느 전표인지 몰라 비운다", () => {
    expect(times(rows([e("a", "10:00", "카드 전표 정리", { drafts: [vd(3)] })], {}, five))).toEqual([["카드 전표 정리", null, "10:00"], ["전표 입력", null, null]]);
    expect(times(rows([e("a", "10:00", "카드 전표 정리", { drafts: [vd(5)] })], {}, five))).toEqual([["카드 전표 정리", "09:00", "15:10"]]);
  });
  it("뺀 줄이 가져간 전표의 시각은 남은 전표 줄에 섞이지 않는다", () => {
    const d = (from: number, n: number, at: [string, string]) => { const text = `장부 전표 ${n}건 입력`; return e(`d-전표-${D}-${from}`, "18:00", text, { drafts: [vd(n, { made: text, at })] }); };
    const es = [d(0, 3, ["09:00", "09:40"]), d(3, 2, ["15:00", "15:10"])], opt = { extra: { 전표: { [D]: 5 } } };
    expect(dayRows({ ...emptyWorklog(), entries: es }, five, D, opt)).toMatchObject([{ title: "전표 입력", from: "09:00", to: "15:10" }]);
    expect(dayRows({ ...emptyWorklog(), entries: es }, five, D, { ...opt, said: new Map([[es[1]!.id, null]]) })).toMatchObject([{ title: "전표 입력", how: "전표 3건 입력", from: "09:00", to: "09:40" }]);
  });
  it("앞 날짜 전표를 붙인 일지의 결과를 오늘 확인해도 오늘 전표로 적지 않는다", () => {
    const old = en("a", "카드 전표 정리", { date: "2099-01-02", createdAt: "2099-01-02T01:00:00Z", drafts: [vd(2, { date: "2099-01-02" })], detail: { result: "대사 확인", resultDate: D } });
    expect(rows([old])).toMatchObject([{ title: "카드 전표 정리", how: "대사 확인", from: null, to: null }]);
    const r = rows([old, e("b", "12:00", "통장 전표 정리", { drafts: [vd(2)] })], {}, book("09:00", "11:00"));
    expect(times(r)).toEqual([["통장 전표 정리", "09:00", "12:00"], ["카드 전표 정리", null, null]]);
    const p = page({ entries: [old] }, D, D);
    expect(p.done.map((x) => x.how).join()).not.toContain("전표 1건"); expect(p.duties.reduce((n, d) => n + d.acts, 0)).toBe(1);
  });
  it("다른 날로 옮긴 전표 초안은 그날 장부 전표 수에 더하지 않는다", () => {
    const text = "장부 전표 2건 입력", moved = e("d-전표-2099-01-04-0", "18:00", text, { drafts: [vd(2, { date: "2099-01-04", made: text })] });
    const r = rows([moved], {}, five);
    expect(r[0]!.how).toBe("전표 5건 입력(카드 3 · 직접 입력 2)"); expect(times(r)).toEqual([["전표 입력", "09:00", "15:10"], [text, null, null]]);
  });
  it("이미 확정한 보고서에 결과까지 실린 일지는 처리 내역에도 다시 싣지 않는다", () => {
    const a = en("a", "지원금 신청", { date: "2099-01-02", createdAt: "2099-01-02T01:00:00Z", detail: { result: "승인", resultDate: D } });
    expect(dayRows({ ...emptyWorklog(), entries: [a] }, null, D, { shown: new Set(["a"]) })).toEqual([]);
  });
  it("자료 수집·할 일 등록·그날 적은 다른 날 일은 싣지 않는다", () => {
    expect(rows([e("a", "10:00", "어제 한 일", { date: "2099-01-04" })], { todos: [td("t", "비품 구매", { createdAt: at("11:00") })], events: [{ id: "자료 수집|1", type: "자료 수집", at: at("12:00"), date: D, label: "수집" }] })).toEqual([]);
  });
});

describe("일일 업무 보고의 처리 내용", () => {
  it("승인·전표로 넣은 일은 주간과 같은 정해진 방법을 적는다", () => {
    const text = "지급요청 관리팀 승인 2건", x: Entry = { id: "p", kind: "정기", date: "2099-01-06", area: "자금·지급", text, drafts: [{ id: "초안|관리팀 승인|2099-01-06", n: 2, made: text }], qty: [], caseId: null, createdAt: "2099-01-06T01:00:00Z", updatedAt: "2099-01-06T01:00:00Z" };
    expect(dayRows({ ...emptyWorklog(), entries: [x] }, null, "2099-01-06").map((r) => r.how)).toEqual([BATCH_HOW["관리팀 승인"]]);
  });
});
