// 현황 「보고 전 확인표」(사용자 승인 2026-12-25): 보고서 항목마다 이번 숫자·지난 보고·확인할 것과 달라진 까닭.
import { describe, expect, it, vi } from "vitest";
import { memoryBackend } from "../localstore";
import { makeSample } from "../mock/sample";
import { projection, renderCeoMonth } from "./docs";
import { ARCH, monthSnap, mountReport, weekSnap, withHistory, type History } from "./reportPage";
import type { OwnData } from "./fromCalc";
import { monthCheck, needCount, payInfo, renderCheck, srcText, taxOf, weekCheck } from "./readiness";
import { basisHtml, renderMgmtMonth, renderMgmtWeek } from "./mgmtDocs";
import type { ProfitGapModel, ReportModel } from "./model";

const st = { added: new Set<string>() };
const row = (c: ReturnType<typeof weekCheck>, id: string) => c.rows.find((r) => r.id === id)!;
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const tax = { payable: 14_552_280, prev: { month: "202610", revenue: 0, payable: 12_918_400 }, lawNeeds: 0 };

describe("주간 보고 확인표", () => {
  it("보고서 항목 순서대로 여섯 줄, 숫자는 대표 주간 보고와 같은 셈", () => {
    const m = makeSample(), c = weekCheck(m, st), pj = projection(m, st);
    expect(c.rows.map((r) => r.id)).toEqual(["pay", "cash", "in4w", "out4w", "low", "overdue"]);
    expect(c.title).toBe("주간 보고, 12월 4일 금요일까지");
    expect(row(c, "pay")).toMatchObject({ label: "12월 4일 출금", note: "6건", now: pj.payTotal, was: 24_500_000 });
    expect(row(c, "cash").now).toBe(m.fourWeeks.opening);
    expect(row(c, "in4w").now).toBe(pj.weeks.reduce((s, w) => s + w.in, 0));
    expect(row(c, "out4w").now).toBe(pj.weeks.reduce((s, w) => s + w.out, 0));
    expect(row(c, "low").now).toBe(pj.low.balance);
    expect(row(c, "overdue")).toMatchObject({ now: 102_300_000, was: 93_500_000 });
  });
  it("확인할 것은 시스템이 이미 내린 판단(조언)에서만: 미수 → 연체 줄, 계획에 없는 요청 → 나갈 금액 줄", () => {
    const c = weekCheck(makeSample(), st);
    expect(row(c, "overdue").need[0]).toContain("별빛자동차");
    expect(row(c, "overdue").href).toBe("#own/ar-r1");
    expect(row(c, "out4w").need).toEqual(["자금계획에 없는 지급 요청이 2건 있습니다. 넣을지 정하세요."]);
    expect(row(c, "out4w").href).toBe("#own/req");
    expect(needCount(c)).toBe(2);
  });
  it("4주 뒤~6개월 안 자금 부족 한 줄은 가장 적은 잔액 줄에(사용자 카드 2026-12-25 「한 줄로 알림」)", () => {
    const m = makeSample(); m.advice.push({ text: "4주 뒤부터 6개월 안에 모자란 달이 1개월 있습니다.", figure: -1, ref: "flow-2027-03", level: "확인" });
    expect(row(weekCheck(m, st), "low")).toMatchObject({ need: ["4주 뒤부터 6개월 안에 모자란 달이 1개월 있습니다."], href: "#own/flow-2027-03" });
    m.minCash = projection(m, st).low.balance + 1;   // 4주 안도 모자라면 그 말이 먼저, 가는 곳도 4주 표
    const r = row(weekCheck(m, st), "low"); expect(r.need).toHaveLength(2); expect(r.need[0]).toContain("낮아집니다"); expect(r.href).toBe("#own/fw-low");
  });
  it("한 줄이 여러 할 일을 말하면 할 일마다 갈 곳을 적는다(7-3)", () => {
    const m = makeSample(); m.advice.push({ text: "자금계획에 없는 거래처 9곳.", figure: 1, ref: "ap", level: "확인" });
    const c = weekCheck(m, st), h = renderCheck(c, { other: 0 });
    expect(row(c, "out4w").go).toEqual([{ label: "지급 요청 고르기", href: "#own/req" }, { label: "미지급금 보기", href: "#own/ap" }]);
    for (const x of [h, renderCheck(c, { other: 0, side: true })]) { expect(x).toContain('<a href="#own/ap">미지급금 보기</a>'); expect(x).toContain('<a href="#own/req">지급 요청 고르기</a>'); }
    expect(row(weekCheck(makeSample(), st), "out4w").go).toBeUndefined();   // 갈 곳이 하나면 줄 이름의 링크로 충분하다
  });
  it("출금 줄: 승인 전인 요청과 금액을 못 읽은 요청은 있는 곳이 다르다", () => {
    const m = makeSample(), p = m.payouts.find((x) => x.checked && x.request)!;
    m.requests = [{ id: p.request!.id, approval: "관리팀 승인 전" } as never]; m.unreadRequests = [{ id: "u" } as never];
    expect(row(weekCheck(m, st), "pay").go).toEqual([{ label: "출금 고르기", href: "#own/pay" }, { label: "못 읽은 요청 보기", href: "#own/unread" }]);
    m.requests = [];
    expect(row(weekCheck(m, st), "pay")).toMatchObject({ href: "#own/unread" });
  });
  it("「참고」 조언은 확인할 것이 아니다", () => {
    const m = makeSample(); m.advice = m.advice.map((a) => ({ ...a, level: "참고" as const }));
    expect(needCount(weekCheck(m, st))).toBe(0);
  });
  it("4주 최저 잔액: 부족 조언은 확인할 것, 평소엔 최소 보유현금과의 차이를 까닭에", () => {
    const m = makeSample();
    expect(row(weekCheck(m, st), "low").why.join(" ")).toMatch(/최소 보유현금보다 .+원 많습니다/);
    const pj = projection(m, st); m.minCash = pj.low.balance + 1;
    expect(row(weekCheck(m, st), "low")).toMatchObject({ need: [expect.stringMatching(/^\d+월 \d+일 잔액이 .+보다 낮아집니다\.$/)], href: "#own/fw-low" });
  });
  it("더 넣기로 고른 계획 밖 요청도 건수·승인 전 확인·잔액 부족에 함께 센다(보고서 표와 같은 목록)", () => {
    const m = makeSample(), q = m.unplannedRequests[0]!, on = { added: new Set([q.id]) };
    m.requests = [{ id: q.id, approval: "관리팀 승인 전" } as never];
    const a = weekCheck(m, st), b = weekCheck(m, on);
    expect(row(b, "pay").note).toBe("7건");
    expect(row(b, "pay").now! - row(a, "pay").now!).toBe(q.amount);
    expect(row(a, "pay").need.join()).not.toContain(q.client);
    expect(row(b, "pay").need.join()).toContain(`${q.client} `);
    // 고르기 전에는 기준과 같고, 넣으면 그만큼 모자란다. 거꾸로 예전 조언이 남아 있어도 지금 숫자로 판단한다.
    m.minCash = row(a, "low").now!;
    expect(row(weekCheck(m, st), "low").need).toEqual([]);
    expect(row(weekCheck(m, on), "low").need).toHaveLength(1);
    m.advice.push({ text: "옛 조언", figure: -1, ref: "fw-low", level: "주의" });
    expect(row(weekCheck(m, st), "low").need).toEqual([]);
  });
  it("통장 잔액을 모르면 0원으로 치지 않는다: 잔액·최저 잔액은 모름, 부족하다고 하지 않음", () => {
    const m = makeSample(); m.fourWeeks = { ...m.fourWeeks, opening: 0, noBalance: true }; m.minCash = 1e12;
    const c = weekCheck(m, st);
    expect([row(c, "cash").now, row(c, "low").now]).toEqual([null, null]);
    expect(row(c, "low").need).toEqual([]);
  });
  it("출금: 내보낼 건 가운데 관리팀 승인 전인 것과 금액을 못 읽은 요청은 확인할 것", () => {
    const m = makeSample();
    m.requests = [{ id: "w1", date: "2026-11-24", client: "한빛음향", project: null, amount: 18_400_000, state: "승인 전", approval: "관리팀 승인 전", due: null, inPlan: true, what: "" },
      { id: "w2", date: "2026-11-25", client: "도담무대", project: null, amount: 32_750_000, state: "승인 전", approval: "관리팀 승인함 · 대표 승인 전", due: null, inPlan: true, what: "" }];
    expect(row(weekCheck(m, st), "pay").need).toEqual(["한빛음향 1,840만원이 아직 관리팀 승인 전입니다."]);
    m.payouts[0]!.checked = false;
    expect(row(weekCheck(m, st), "pay").need).toEqual([]);
    m.unreadRequests = [{ ...m.unplannedRequests[0]!, raw: "?" }];
    expect(row(weekCheck(m, st), "pay").need[0]).toContain("금액을 못 읽은 지급 요청 1건");
  });
  it("출금 까닭: 요청서가 없거나 요청과 금액이 다른 건수", () => {
    const w = row(weekCheck(makeSample(), st), "pay").why.join(" ");
    expect(w).toContain("요청서와 금액이 다른 출금 1건");
    expect(w).toContain("요청서 없는 출금 1건");
  });
  it("들어올·나갈 금액 까닭은 지난 보고보다 바뀐 일정에서(새로 생김·빠짐·늘고 줆·일찍 들어옴)", () => {
    const m = makeSample();
    m.planChanges = [
      { key: "a", kind: "들어옴", label: "나루무역", before: 0, after: 42_900_000, diff: 42_900_000, early: 0 },
      { key: "b", kind: "나감", label: "온빛조명", before: 5_000_000, after: 0, diff: 5_000_000, early: 0 },
      { key: "c", kind: "들어옴", label: "하늘전자", before: 9_000_000, after: 0, diff: 0, early: 9_000_000 }];
    const c = weekCheck(m, st);
    expect(row(c, "in4w").why).toEqual(["나루무역 4,290만원이 새로 잡혔습니다.", "하늘전자 900만원은 일찍 들어왔습니다."]);
    expect(row(c, "out4w").why).toEqual(["온빛조명 500만원이 빠졌습니다."]);
  });
  it("바뀐 일정이 세 건을 넘으면 두 건만 적고 나머지 건수를 적는다", () => {
    const m = makeSample(), ch = (key: string) => ({ key, kind: "들어옴" as const, label: `가${key}`, before: 0, after: 10_000, diff: 10_000, early: 0 });
    m.planChanges = ["1", "2", "3", "4"].map(ch);
    expect(row(weekCheck(m, st), "in4w").why).toEqual(["가1 1만원이 새로 잡혔습니다.", "가2 1만원이 새로 잡혔습니다.", "그 밖에 2건이 더 바뀌었습니다."]);
    m.planChanges = ["1", "2", "3"].map(ch);
    expect(row(weekCheck(m, st), "in4w").why).toHaveLength(3);
  });
  it("바뀐 일정이 세 건을 넘으면 두 건만 적고 나머지 건수를 적는다", () => {
    const m = makeSample(), ch = (key: string) => ({ key, kind: "들어옴" as const, label: `가${key}`, before: 0, after: 10_000, diff: 10_000, early: 0 });
    m.planChanges = ["1", "2", "3", "4"].map(ch);
    expect(row(weekCheck(m, st), "in4w").why).toEqual(["가1 1만원이 새로 잡혔습니다.", "가2 1만원이 새로 잡혔습니다.", "그 밖에 2건이 더 바뀌었습니다."]);
    m.planChanges = ["1", "2", "3"].map(ch);
    expect(row(weekCheck(m, st), "in4w").why).toHaveLength(3);
  });
  it("지난 기록에 없는 칸은 「기록 없음」, 첫 보고도 지어내지 않는다", () => {
    const m = makeSample();
    expect(row(weekCheck(m, st), "in4w").was).toBeNull();
    expect(text(renderCheck(weekCheck(m, st), { other: 0 }))).toContain("기록 없음");
    m.lastWeek = null;
    expect(weekCheck(m, st).rows.every((r) => r.was === null)).toBe(true);
  });
  it("지난 보고 날짜를 알면 칸 이름에", () => {
    const m = makeSample(); m.lastWeek = { ...m.lastWeek!, payDate: "2026-11-27", asOf: "2026-11-26", in4w: 1, out4w: 2 };
    m.fourWeeks.settled = [{ key: "x", date: "2026-11-26", kind: "들어옴", amount: 7 }, { key: "x", date: "2026-11-27", kind: "들어옴", amount: 29_700_000 }, { key: "y", date: "2026-11-30", kind: "나감", amount: 63_300_000 }];
    const c = weekCheck(m, st);
    expect(c.prev).toBe("지난 보고(11/27)");
    expect(row(c, "in4w").was).toBe(1);
    expect(row(c, "cash").why).toEqual(["11/26 뒤 2,970만원이 들어오고 6,330만원이 나갔습니다."]);
  });
});

describe("월간 보고 확인표", () => {
  const month = (f: (m: ReportModel) => void = () => {}) => { const m = makeSample(); m.profit.month.sga = 31_000_000; m.prevMonth!.sga = 30_000_000; f(m); return monthCheck(m, tax); };
  it("일곱 줄: 매출 − 원가 = 매출총이익, 거기서 판관비를 빼면 영업이익", () => {
    const c = month(), v = (id: string) => row(c, id).now!;
    expect(c.rows.map((r) => r.id)).toEqual(["sales", "gross", "sga", "profit", "gap", "tax", "cash"]);
    expect(c.title).toBe("11월 월간 보고");
    expect(c.prev).toBe("지난달(10월)");
    expect(v("gross") - v("sga")).toBe(v("profit"));
    expect(v("profit")).toBe(142_000_000 - 123_100_000);
    expect(row(c, "gross").was).toBe(28_900_000 + 30_000_000);
    expect(row(c, "tax")).toMatchObject({ now: 14_552_280, was: 12_918_400 });
    expect(row(c, "cash").was).toBe(482_200_000);
  });
  it("그 달 장부에 없는 카드: 원가면 매출총이익 줄, 아니면 판관비 줄. 다른 달 것은 안 셈", () => {
    const w = (date: string, amount: number, cost: boolean) => ({ date, card: "1", shop: "s", account: "a", state: "확정가능", amount, cost });
    const c = month((m) => { m.cardWait = [w("2026-11-03", 1_000_000, true), w("2026-11-04", 2_000_000, false), w("2026-11-05", 1_180_000, false), w("2026-12-01", 9_000_000, false)]; });
    expect(row(c, "gross").need).toEqual(["카드 1건, 100만원이 아직 장부에 없습니다."]);
    expect(row(c, "sga").need).toEqual(["카드 2건, 318만원이 아직 장부에 없습니다."]);
    expect(row(c, "profit").need).toEqual([]);
    expect(row(c, "profit").why.join(" ")).toContain("418만원 줄어듭니다");
    expect(row(c, "sga").href).toBe("#own/cardwait");
  });
  it("계산서를 안 낸 것으로 보이는 프로젝트는 한 줄로 묶어 매출 줄에", () => {
    const c = month((m) => { m.monthSales.invoicesDue = m.monthSales.invoicesDue.slice(1); });
    expect(row(c, "sales").need).toEqual(["계산서 미발행 프로젝트가 2곳 있습니다.\n가장 큰 곳은 별빛자동차 1억 1,000만원입니다."]);
    expect(row(c, "sales").href).toBe("#today/todo/invoice");   // 가장 큰 한 곳이 아니라 답 단추가 있는 목록으로(7-2)
  });
  it("낸 보고와 달라진 숫자는 표 아래 한 줄로 적고, 확인할 것 수에는 넣지 않는다. 대표 보고 종이에는 없다", () => {
    const m = makeSample(), n = needCount(monthCheck(m, tax)); m.drift = [{ month: "2026-10", items: [{ label: "영업이익", was: 100_000_000, now: 97_000_000 }] }];
    const c = monthCheck(m, tax), said = "10월 보고를 확정한 뒤 숫자가 바뀌었습니다. 영업이익이 1억원에서 9,700만원으로 달라졌습니다.";
    expect(needCount(c)).toBe(n);
    for (const side of [true, false]) expect(text(renderCheck(c, { other: 0, side }))).toContain(said);
    expect(text(renderCheck(monthCheck(makeSample(), tax), { other: 0 }))).not.toContain("확정한 뒤");
    expect(renderCeoMonth(m, st)).toBe(renderCeoMonth({ ...m, drift: undefined }, st));
  });
  it("이익이 다른 프로젝트: 곳 수·차이 합·가장 큰 곳과 까닭", () => {
    const g = (id: string, diff: number, name: string) => ({ id, code: id, name, iProfit: 0, bProfit: diff, diff, parts: [{ key: "k", name: "장부에 원가 없음", amount: diff }] });
    const c = month((m) => { m.profitGap = { rows: [g("A", -7_600_000, "시승 행사"), g("B", 1_000_000, "체육대회"), g("C", 0, "같음")] } as unknown as ProfitGapModel; m.prevMonth!.gapN = 7; });
    expect(row(c, "gap")).toMatchObject({ note: "2곳", now: -6_600_000, was: null, wasText: "7곳", href: "#own/gap-rows" });   // 두 곳을 말하면 두 곳이 다 있는 표로(7-2)
    expect(row(c, "gap").need[0]).toBe("시승 행사가 −760만원으로 가장 많이 다릅니다(장부에 원가 없음).");
    expect(row(month((m) => { m.profitGap = { rows: [] } as unknown as ProfitGapModel; }), "gap").need).toEqual([]);
    expect(row(month(), "gap").now).toBeNull();   // 인트라넷 목록을 아직 안 받음
  });
  it("세법 기준을 확인할 것이 남으면 법인세 줄에, 결산 모델이 없으면 모름", () => {
    const m = makeSample();
    expect(row(monthCheck(m, { ...tax, lawNeeds: 3 }), "tax").need).toEqual(["세법 기준 3개를 확인해야 합니다."]);
    expect(row(monthCheck(m, null), "tax")).toMatchObject({ now: null, was: null });
  });
  it("판관비를 따로 모르면 매출총이익도 모름(비용 전체를 원가로 보이지 않음)", () => {
    const c = monthCheck(makeSample(), tax);
    expect(row(c, "gross").now).toBeNull();
    expect(row(c, "sga").now).toBeNull();
  });
});

describe("행의 근거: 확인할 것이 있으면 그 일을 처리하는 곳, 없으면 그 보고서 숫자의 근거(경영관리 보고 묶음)", () => {
  it("모든 행에 근거가 있고, 묶음 이름은 그 보고의 근거 문서에 실제로 있다", () => {
    const m = makeSample(); m.profit.month.sga = 1; m.advice = []; m.monthSales.invoicesDue = [];
    const ctx = { ceo: [], edits: [], missing: [] };
    for (const [c, doc] of [[weekCheck(m, st), renderMgmtWeek(m, st, ctx)], [monthCheck(m, tax), renderMgmtMonth(m, ctx)]] as const)
      for (const r of c.rows) {
        if (r.basis) { expect(doc.bases.map((b) => b.id)).toContain(r.basis); expect(r.href).toBe(`#mgmt/${c.kind}`); }
        else expect(r.href).toMatch(/^#(own|closing)\//);
      }
    expect(weekCheck(m, st).rows.map((r) => r.basis)).toEqual(["w-pay", "w-open", "w-weeks", "w-weeks", "w-weeks", "w-ar"]);
    expect(monthCheck(m, tax).rows.map((r) => r.basis)).toEqual(["m-sales", "m-pl", "m-pl", "m-pl", undefined, undefined, "m-flow"]);
  });
  it("그 달 이익의 근거는 그 달 숫자다(지금 달 화면으로 보내지 않음)", () => {
    const m = makeSample(), h = basisHtml(renderMgmtMonth(m, { ceo: [], edits: [], missing: [] }), "m-pl")!;
    expect(h.title).toContain("회사 손익");
    expect(h.html).toContain(m.profit.month.label);
    expect(h.html).not.toContain('id="mgb-');
    expect(h.html).not.toContain("data-basis=\"m-sales\"");
    expect(basisHtml(renderMgmtMonth(m, { ceo: [], edits: [], missing: [] }), "없음")).toBeNull();
  });
});

describe("확인표 그리기", () => {
  it("표 네 칸, 확인할 줄만 색, 첫 칸은 근거로 가는 링크, 굵은 확인할 것 뒤에 까닭", () => {
    const h = renderCheck(weekCheck(makeSample(), st), { other: 0 });
    expect(text(h)).toMatch(/보고서 항목 이번 숫자 지난 보고 확인할 것과 달라진 까닭/);
    expect((h.match(/<tr role="row" class="nd"/g) ?? []).length).toBe(2);
    expect(h).toContain('<a href="#mgmt/week" data-basis="w-pay"');
    expect(h).toContain("<b>자금계획에 없는 지급 요청이 2건 있습니다. 넣을지 정하세요.</b>");
    expect(h).toContain('href="#report/week"');
    expect(text(h)).toContain("보고서 열기");
  });
  it("보고서 옆 확인표: 현황과 같은 줄·같은 숫자, 보고서 열기 단추 없이 까닭은 노란 줄에만", () => {
    const c = weekCheck(makeSample(), st), home = renderCheck(c, { other: 0 }), side = renderCheck(c, { other: 0, side: true });
    expect(text(side)).toContain("내기 전에 확인할 것");
    expect(side).not.toContain("보고서 열기");
    const cells = (h: string) => [...h.matchAll(/<tr[^>]*data-ck="([^"]+)"><td role="cell">(.*?)<\/td><td role="cell" class="n">(.*?)<\/td><td role="cell" class="n pv">(.*?)<\/td>/g)].map((x) => x.slice(1));
    expect(cells(side)).toEqual(cells(home));
    expect(cells(side).length).toBe(c.rows.length);
    for (const x of side.matchAll(/<tr role="row"( class="nd")? data-ck.*?<\/tr>/g)) expect(/<td role="cell" class="say">/.test(x[0])).toBe(!!x[1]);
  });
  it("머리 한 줄은 정직하게: 맞지 않은 점검이 있으면 「맞습니다」라고 하지 않는다", () => {
    const m = makeSample();
    m.checks = m.checks.filter((c) => c.status === "ok");
    expect(text(renderCheck(weekCheck(m, st), { other: 0 }))).toContain("확인할 것 2가지가 남았습니다. 나머지는 시스템이 맞춰 봤고 맞습니다.");
    m.advice = [];
    expect(text(renderCheck(weekCheck(m, st), { other: 0 }))).toContain("지금 낼 수 있습니다. 모든 숫자가 장부와 맞습니다.");
    m.checks.push({ status: "fail", title: "어긋난 점검", detail: "" });
    const bad = text(renderCheck(weekCheck(m, st), { other: 4 }));
    expect(bad).toContain("맞지 않은 점검 1개");
    expect(bad.split("맞지 않은 점검")).toHaveLength(2);   // 머리글 문장과 바로 가기에 두 번 적지 않는다
    expect(bad).not.toContain("맞습니다.");
    expect(bad).not.toContain("지금 낼 수 있습니다");
  });
  it("보고서를 만들 수 없으면 숫자 대신 까닭만", () => {
    const h = text(renderCheck(weekCheck(makeSample(), st), { other: 0, blocks: ["자금계획이 없습니다."] }));
    expect(h).toContain("아직 만들 수 없습니다");
    expect(h).toContain("자금계획이 없습니다.");
    expect(h).not.toContain("보고서 항목");
  });
  it("낸 보고는 제출한 날을 보인다", () => {
    expect(text(renderCheck(weekCheck(makeSample(), st), { other: 0, submitted: "12/4" }))).toContain("12/4에 제출했습니다.");
  });
  it("받는 주기를 넘긴 자료는 한 줄로만 알리고 확인할 것 수와 판단은 그대로다", () => {
    const c = weekCheck(makeSample(), st), h = renderCheck(c, { other: 0, late: "받는 주기를 넘긴 자료: 신용카드 21일 전 받음(매주)" });
    expect(text(h)).toContain("받는 주기를 넘긴 자료: 신용카드 21일 전 받음(매주)"); expect(h).toContain('href="#data/sources"');
    expect(h.replace(/<p class="ck-src">받는.*?<\/p>/, "")).toBe(renderCheck(c, { other: 0 }));
  });
  it("머리글에 남은 일을 종류마다 이름 붙여 한 줄로, 저마다 그 화면으로 간다(찾아가는 링크가 표 맨 아래에만 있지 않다)", () => {
    const m = makeSample(); m.checks = m.checks.filter((c) => c.status === "ok");
    m.checks.push({ status: "fail", title: "가", detail: "" }, { status: "fail", title: "나", detail: "" }, { status: "unknown", title: "다", detail: "" });
    for (const side of [false, true]) {
      const h = renderCheck(weekCheck(m, st), { other: 83, side }), nums = h.match(/<p class="ck-nums">([\s\S]*?)<\/p>/)![1]!;
      expect(nums).toContain('<a href="#data/checks">맞지 않은 점검 2개</a>');
      expect(nums).toContain('<a href="#today/todo">그 밖의 할 일 83건</a>');
      expect(h.indexOf('class="ck-nums"')).toBeLessThan(h.indexOf("<table"));
      expect(h.split("#today/todo")).toHaveLength(2);
    }
  });
  it("월간 확인표의 점검 수는 지난달 말 자료로 센 것이라 그렇게 적는다(점검 화면은 오늘 자료라 수가 다를 수 있다)", () => {
    const c = weekCheck(makeSample(), st);
    expect(renderCheck({ ...c, kind: "month", failed: 2, unknown: 0 }, { other: 0 })).toContain('<a href="#data/checks">지난달 말 자료로 맞지 않은 점검 2개</a>');
  });
  it("아래 줄: 쓴 자료, 그 밖의 할 일은 머리글에", () => {
    const h = renderCheck(weekCheck(makeSample(), st), { other: 1234, src: "분개장 09:00 <b>" });
    expect(text(h)).toContain("쓴 자료: 분개장 09:00");
    expect(h).toContain("&lt;b&gt;");
    expect(h).toContain('<a href="#today/todo">그 밖의 할 일 1,234건</a>');
    expect(h.match(/<p class="ck-src">쓴 자료[\s\S]*?<\/p>/)![0]).not.toContain("#today/todo");
    expect(renderCheck(weekCheck(makeSample(), st), { other: 0 })).not.toContain("#today/todo");
  });
});

describe("보고 기록과 확인표", () => {
  it("보고를 낼 때 4주 입출금·이익 다른 프로젝트 수를 남기고, 다음 보고가 그 값과 견준다", () => {
    const m = makeSample(), now = weekSnap(m, st), pj = projection(m, st);
    expect(now.in4w).toBe(pj.weeks.reduce((s, w) => s + w.in, 0));
    expect(now.out4w).toBe(pj.weeks.reduce((s, w) => s + w.out, 0));
    m.profitGap = { rows: [{ id: "A", code: "A", name: "a", iProfit: 0, bProfit: 1, diff: 1, parts: [] }] } as unknown as ProfitGapModel;
    const h: History = { weeks: { "2026-11-27": { ...now, payDate: "2026-11-27", asOf: "2026-11-26" } }, months: { [m.prevMonth!.month]: { ...monthSnap(m), month: m.prevMonth!.month } } };
    const r = withHistory(m, h);
    expect(r.lastWeek).toMatchObject({ payDate: "2026-11-27", asOf: "2026-11-26", in4w: now.in4w, out4w: now.out4w });
    expect(r.prevMonth).toMatchObject({ gapN: 1, gaps: { A: 1 } });
    expect(monthSnap({ ...m, profitGap: null })).not.toHaveProperty("gapN");
  });
  it("reportPage.check: 보고서와 같은 준비(고친 값·지난 기록)를 거친 모델, 못 만들면 까닭, 낸 것은 제출한 날", async () => {
    const el = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] } as unknown as HTMLElement;
    vi.stubGlobal("addEventListener", () => {}); vi.stubGlobal("window", { addEventListener() {} }); vi.stubGlobal("location", { hash: "#today" });
    const m = makeSample(), db = memoryBackend();
    const { payDate: _p, ...rest } = weekSnap(m, st);
    await db.set("reportHistory", { weeks: { "2026-11-27": { ...rest, payDate: "2026-11-27", payTotal: 777 } }, months: {} });
    await db.set(ARCH, { week: { [m.fourWeeks.payDate]: { html: "", at: "2026-12-04T01:00:00Z", asOf: m.asOf, confirmed: true } } });
    const page = mountReport(el, db, () => "20261201", { state: () => ({ data: { model: m, missing: [] } as unknown as OwnData, st, captures: {}, minCash: null }) } as never);
    await page.show();
    const x = page.check("week", null)!;
    expect(x.check.rows[0]!.was).toBe(777);
    expect(x.check).toEqual(weekCheck(withHistory(m, { weeks: { "2026-11-27": { ...rest, payDate: "2026-11-27", payTotal: 777 } }, months: {} }), st));
    expect(x.submitted).toBe("12/4");
    expect(page.basis("week", "w-pay")!.html).toContain("대표님께 이렇게 설명");   // 줄을 누르면 서랍에 보일 근거
    expect(x.blocks.length).toBeGreaterThan(0);   // 자료가 없는 시험이라 자금계획 없음
    vi.unstubAllGlobals();
  });
});

describe("쓴 자료 한 줄", () => {
  const f = (iso: string) => iso;
  it("모두 같은 때 받았으면 한 번만 적는다", () => expect(srcText([{ label: "분개장", at: "A" }, { label: "자금계획", at: "A" }], f)).toBe("분개장·자금계획 모두 A 수집"));
  it("때가 다르면 자료마다, 없는 자료는 「없음」", () => expect(srcText([{ label: "분개장", at: "A" }, { label: "자금계획", at: "B" }, { label: "지급요청서" }], f)).toBe("분개장 A, 자금계획 B, 지급요청서 없음"));
  it("아무것도 없으면 빈 글", () => expect(srcText([{ label: "분개장" }], f)).toBe(""));
});

describe("판단 보류(자료가 7일 넘게 오래됐거나 일부만 받음)", () => {
  const old = { id: "requests" as const, name: "지급 요청", state: "오래됨" as const, why: "지급 요청을 받은 지 9일 지났습니다(11월 24일). 다시 모으세요." };
  const proj = { id: "projects" as const, name: "인트라넷 프로젝트", state: "오래됨" as const, why: "인트라넷 프로젝트를 받은 지 9일 지났습니다(11월 24일). 다시 모으세요." };
  it("그 자료에 기대는 줄은 확인할 것이 없다고 하지 않고 보류라고 하며, 자료 수집으로 간다", () => {
    const m = makeSample(); m.advice = []; m.holds = [old];
    m.requests = [{ id: "w1", date: "2026-11-24", client: "한빛음향", project: null, amount: 18_400_000, state: "승인 전", approval: "관리팀 승인 전", due: null, inPlan: true, what: "" }];
    const c = weekCheck(m, st);
    expect(c.rows.filter((r) => r.held).map((r) => r.id)).toEqual(["pay", "out4w", "low"]);
    expect(row(c, "pay")).toMatchObject({ need: [], href: "#data/sources" });   // 오래된 승인 상태로 「승인 전」이라 하지 않는다
    expect(row(c, "low").why).toEqual([]);
    const h = text(renderCheck(c, { other: 0 }));
    expect(h.split(old.why)).toHaveLength(2);   // 까닭은 한 번만
    expect(h).toContain("판단 보류");
    expect(h).not.toMatch(/맞습니다|지금 낼 수/);
    expect(needCount(c)).toBe(1);   // 할 일은 자료 하나 다시 모으기
  });
  it("월간: 프로젝트 목록이 오래되면 이익 차이와 계산서를 판단하지 않는다", () => {
    const m = makeSample(); m.holds = [proj];
    m.profitGap = { rows: [], summary: [] } as unknown as ProfitGapModel;
    const c = monthCheck(m, tax);
    expect(c.rows.filter((r) => r.held).map((r) => r.id)).toEqual(["sales", "gap"]);
    expect(row(c, "gap")).toMatchObject({ now: null, why: [], href: "#data/sources" });
    expect(text(renderCheck(c, { other: 0 }))).not.toContain("맞습니다");
  });
});

describe("검토에서 나온 것(2026-12-25)", () => {
  const ok = (m: ReportModel) => { m.checks = m.checks.filter((c) => c.status === "ok"); m.advice = []; m.cardWait = []; return m; };
  it("모르는 숫자가 있으면 「맞습니다」·「지금 낼 수 있습니다」라고 하지 않는다", () => {
    const m = ok(makeSample()); m.profitGap = null;
    const h = text(renderCheck(monthCheck(m, null), { other: 0 }));
    expect(h).toMatch(/아직 모르는 숫자 \d+개/);
    expect(h).not.toMatch(/맞습니다|지금 낼 수/);
  });
  it("법인세는 보고하는 해의 것만: 결산이 다른 해를 보고 있으면 모름이라 하고 고를 해를 알려 준다", () => {
    const c = { taxByYear: [{ year: 2027, payable: 5, lawNeeds: 1 }], outlooks: [] };
    expect(taxOf(c, 2027)).toEqual({ payable: 5, prev: null, lawNeeds: 1 });
    expect(taxOf(c, 2026)).toBeNull();
    const booked = taxOf({ ...c, taxByYear: [{ year: 2027, payable: 34_000_000, settled: 26_300_000, lawNeeds: 0 }] }, 2027);
    expect(row(monthCheck(makeSample(), booked), "tax")).toMatchObject({ note: "장부에 확정", now: 26_300_000, why: [expect.stringContaining("34,000,000원")] });
    expect(taxOf(null, 2026)).toBeNull();
    expect(row(monthCheck(makeSample(), null), "tax").why.join(" ")).toMatch(/결산·세금에서 20\d\d년/);
  });
  it("일부만 받은 분개장: 부족 경고가 없으면 최저 잔액·법인세도 보류, 경고가 있으면 경고를 남긴다", () => {
    const part = { id: "book" as const, name: "분개장", state: "일부" as const, why: "분개장에 빠진 행이 있습니다." };
    const m = makeSample(); m.holds = [part];
    expect(row(weekCheck(m, st), "low").held).toHaveLength(1);
    expect(row(monthCheck(m, tax), "tax").held).toHaveLength(1);
    m.minCash = 1e12;
    expect(row(weekCheck(m, st), "low")).toMatchObject({ need: [expect.stringContaining("분개장 일부가 빠진 값입니다.")], href: "#own/fw-low" });
    expect(row(weekCheck(m, st), "low").held).toBeUndefined();
  });
  it("분개장이 보류면 6개월 안 부족 한 줄이 있어도 4주 최저 잔액은 보류로 둔다(그 줄은 4주 안의 말이 아니다)", () => {
    const m = makeSample(); m.holds = [{ id: "book", name: "분개장", state: "일부", why: "분개장에 빠진 행이 있습니다." }];
    m.advice.push({ text: "4주 뒤부터 6개월 안에 모자란 달이 1개월 있습니다.", figure: -1, ref: "flow-2027-03", level: "확인" });
    expect(row(weekCheck(m, st), "low")).toMatchObject({ need: ["4주 뒤부터 6개월 안에 모자란 달이 1개월 있습니다."], why: [], held: [{ id: "book" }], href: "#own/flow-2027-03" });
  });
  it("계산서 미발행 건수는 보고서가 적는 목록 그대로(미발행으로 세지 않은 것은 뺌)", () => {
    const m = makeSample(), x = m.monthSales.invoicesDue[0]!;
    m.monthSales.invoicesOther = [{ ...x, id: "o", why: "elsewhere" as never }];
    m.advice = [{ text: "계산서", figure: 1, ref: "inv-o", level: "확인" }];
    expect(row(monthCheck(m, tax), "sales").need[0]).toContain(`${m.monthSales.invoicesDue.length}곳`);
    m.monthSales.invoicesDue = [];
    expect(row(monthCheck(m, tax), "sales").need).toEqual([]);
  });
  it("견준 프로젝트가 없으면 「모두 같습니다」라고 하지 않는다", () => {
    const m = makeSample(); m.profitGap = { rows: [], summary: [], uncompared: [{ id: "a", name: "a", reason: "" }], excluded: { n: 0, diffN: 0, iProfit: 0, bProfit: 0, rows: [] } } as unknown as ProfitGapModel;
    expect(row(monthCheck(m, tax), "gap").why).toEqual(["견줄 수 있는 프로젝트가 없습니다."]);
  });
  it("보류한 점검은 「확인하지 못한 점검」에 또 세지 않는다", () => {
    const m = ok(makeSample()); m.checks.push({ status: "unknown", title: "a", detail: "", held: "오래됨" });
    expect(weekCheck(m, st).unknown).toBe(0);
  });
  it("출금 줄에 확인할 것이 못 읽은 요청뿐이면 그 요청 목록으로 간다", () => {
    const m = makeSample(); m.unreadRequests = [{ ...m.unplannedRequests[0]!, raw: "?" }];
    expect(row(weekCheck(m, st), "pay").href).toBe("#own/unread");
  });
  it("같은 숫자: 조사를 맞춘다(지난달과·지난 보고와)", () => {
    const m = makeSample(); m.profit.month.sga = 7; m.prevMonth = { ...m.prevMonth!, sga: 7 }; m.cardWait = [];
    expect(row(monthCheck(m, tax), "sga").why).toEqual(["지난달과 같습니다."]);
  });
});

describe("이번 출금마다 요청서 내용과 승인 전 여부(이체 화면이 읽음)", () => {
  it("체크를 뺀 출금도 알려 주고, 승인 전 판정은 확인표와 같다", () => {
    const m = makeSample(), [a, b] = m.payouts.filter((p) => p.request);
    a!.pick = "A"; a!.checked = false; b!.pick = "B";
    m.requests = [a!, b!].map((p, i) => ({ id: p.request!.id, approval: i ? "관리팀 승인함 · 대표 승인 전" : "관리팀 승인 전", what: `가상 내용 ${i}` }) as never);
    const got = payInfo(m, st);
    expect(got.get("A")).toMatchObject({ waiting: true, what: a!.what || "가상 내용 0" });
    expect(got.get("B")).toMatchObject({ waiting: false, known: true });
    // 요청서가 없거나 지급요청 자료를 믿을 수 없으면 승인을 안다고 하지 않는다.
    m.requests = m.requests!.slice(0, 1);
    expect(payInfo(m, st).get("B")!.known).toBe(false);
    m.requests = [{ id: b!.request!.id, approval: "관리팀 승인함 · 대표 승인 전", what: "" } as never];
    m.holds = [{ id: "requests", name: "지급요청서", state: "일부", why: "" }];
    expect(payInfo(m, st).get("B")!.known).toBe(false);
  });
});
