import { describe, it, expect } from "vitest";
import { lateEntries, lateEvidence } from "./late";
import { line } from "./testdata";
import type { JournalLine } from "./journal";

const L = (d: string, acct: string, dr: number, cr: number, trade = "", name = "", an = ""): JournalLine =>
  ({ ...line(d, d, acct, dr, cr), tradeCode: trade, tradeName: name, accountName: an });

// 손자료. 급여(801) 매달 25일 1,000,000. 임차료(819) 매달 1일 500,000. 복리후생비(811) 매달 300,000.
// 가상카드_1111 → 10월부터 가상카드_2222 로 바꿈(코드도 바뀜). 미지급금 대변 매달 말 400,000.
// 다른카드_9999 는 7~9월만 있고 10월 0.
const months = ["07", "08", "09", "10"];
const base: JournalLine[] = months.flatMap((m) => [
  L(`2026${m}25`, "80100", 1_000_000, 0, "", "", "급여"),
  L(`2026${m}01`, "81900", 500_000, 0, "", "", "임차료"),
  L(`2026${m}28`, "81100", 300_000, 0, "", "", "복리후생비"),
  L(`2026${m}28`, "25300", 0, 400_000, m === "10" ? "C2" : "C1", m === "10" ? "가상카드_2222" : "가상카드_1111"),
  ...(m === "10" ? [] : [L(`2026${m}28`, "25300", 0, 200_000, "D9", "다른카드_9999")]),
  L(`2026${m}15`, "45100", 5_000_000, 0, "", "", "외주비"),
]);

describe("lateEntries (늦게 들어오는 비용)", () => {
  it("다 들어온 달은 알리지 않음: 카드를 바꿔도 카드사로 묶어 봄", () => {
    const r = lateEntries(base, "20261115");
    expect(r.findings.filter((f) => f.key === "card:가상카드")).toEqual([]);
    expect(r.findings.filter((f) => f.key.startsWith("sga:") && f.month === "202610")).toEqual([]);
  });
  it("카드사 전표가 그달 하나도 없으면 '없음', 어림은 앞 석 달 평균", () => {
    const r = lateEntries(base, "20261115");
    const f = r.findings.find((x) => x.key === "card:다른카드")!;
    expect([f.month, f.kind, f.amount, f.average, f.estimate]).toEqual(["202610", "없음", 0, 200_000, 200_000]);
    const oct = r.months.find((m) => m.month === "202610")!;
    expect([oct.closed, oct.provisional, oct.payableShort, oct.expenseShort]).toEqual([true, true, 200_000, 0]);
    expect(r.check.status).toBe("fail");
  });
  it("카드는 금액이 적다고 알리지 않음(사용자 2026-11-13), 판관비는 평균의 30% 이하면 '적음'", () => {
    const thin = base.map((l) => (l.date === "20261028" && l.account === "25300" ? { ...l, credit: 10_000 } : l.date === "20261028" && l.account === "81100" ? { ...l, debit: 90_000 } : l));
    const r = lateEntries(thin, "20261115");
    expect(r.findings.some((f) => f.key === "card:가상카드")).toBe(false);
    const f = r.findings.find((x) => x.key === "sga:811")!;
    expect([f.kind, f.amount, f.average, f.estimate]).toEqual(["적음", 90_000, 300_000, 210_000]);
    expect(r.months.find((m) => m.month === "202610")!.expenseShort).toBe(210_000);
    // 31% 는 알리지 않음
    const ok = base.map((l) => (l.date === "20261028" && l.account === "81100" ? { ...l, debit: 93_000 } : l));
    expect(lateEntries(ok, "20261115").findings.some((x) => x.key === "sga:811")).toBe(false);
  });
  it("진행 중인 달: 보통 들어오던 날 + 5일이 지나야 '아직 없음'", () => {
    // 임차료는 매달 1일 → 11/6 까지는 조용, 11/7 부터 알림. 급여는 25일 → 11/15 에는 조용.
    expect(lateEntries(base, "20261106").findings.some((f) => f.key === "sga:819" && f.month === "202611")).toBe(false);
    const r = lateEntries(base, "20261107");
    const f = r.findings.find((x) => x.key === "sga:819" && x.month === "202611")!;
    expect([f.kind, f.estimate]).toEqual(["아직 없음", 500_000]);
    expect(r.findings.some((x) => x.key === "sga:801" && x.month === "202611")).toBe(false);
    const nov = r.months.find((m) => m.month === "202611")!;
    expect([nov.closed, nov.provisional]).toEqual([false, true]);
  });
  it("원가 계정과 감가상각은 보지 않음, 석 달이 안 쌓였으면 모름", () => {
    const noCost = base.filter((l) => !(l.account === "45100" && l.date.startsWith("202610")));
    expect(lateEntries(noCost, "20261115").findings.some((f) => f.label.includes("외주"))).toBe(false);
    expect(lateEntries(base.filter((l) => l.date >= "20261001"), "20261115").check.status).toBe("unknown");
  });
  it("1~3월은 작년 분개장(history)으로 앞 석 달을 채움", () => {
    const hist = ["10", "11", "12"].map((m) => L(`2025${m}25`, "80100", 1_000_000, 0, "", "", "급여"));
    const r = lateEntries([L("20260110", "81900", 1, 0)], "20260215", hist);
    expect(r.findings.find((f) => f.key === "sga:801" && f.month === "202601")?.kind).toBe("없음");
    expect(lateEntries([L("20260110", "81900", 1, 0)], "20260215").findings).toEqual([]);
  });
  it("기준일이 달 말이면 그 달도 끝난 달로 봄, 근거 줄을 돌려줌", () => {
    const r = lateEntries(base, "20261031");
    expect(r.months.map((m) => [m.month, m.closed])).toEqual([["202609", true], ["202610", true]]);
    expect(lateEvidence(base, "card:가상카드", "202610")).toHaveLength(1);
    expect(lateEvidence(base, "sga:801", "202610")).toHaveLength(1);
  });
  it("미지급금 거래처: 원가(행사) 매입은 매달 전표로 보지 않고, 판관비 전표의 미지급금만 봄", () => {
    const more = ["07", "08", "09"].flatMap((m) => [
      L(`2026${m}10`, "64400", 150_000, 0, "V1", "소품가게", "행사소품비"), L(`2026${m}10`, "25300", 0, 165_000, "V1", "소품가게"),
      L(`2026${m}11`, "83100", 150_000, 0, "V2", "관리업체", "지급수수료"), L(`2026${m}11`, "25300", 0, 165_000, "V2", "관리업체"),
    ]);
    const ap = lateEntries([...base, ...more], "20261115").findings.filter((f) => f.key.startsWith("ap:"));
    expect(ap.map((f) => [f.label, f.month, f.kind])).toEqual([["관리업체 미지급금", "202610", "없음"]]);
  });
  it("카드사 합계도 원가 매입만 있는 전표는 빼고, 섞인 전표는 판관비 몫이 있으면 셈", () => {
    // 행사카드_3333: 7~9월 원가(행사소품비)만 → 매달 전표 아님. 섞인카드_4444: 판관비+원가가 섞인 전표 → 판관비 몫이 있어 셈. 둘 다 10월 없음.
    const more = ["07", "08", "09"].flatMap((m) => [
      L(`2026${m}12`, "64400", 300_000, 0, "", "", "행사소품비"), L(`2026${m}12`, "25300", 0, 300_000, "K3", "행사카드_3333"),
      L(`2026${m}13`, "81100", 200_000, 0, "", "", "복리후생비"), L(`2026${m}13`, "64400", 200_000, 0, "", "", "행사소품비"), L(`2026${m}13`, "25300", 0, 400_000, "K4", "섞인카드_4444"),
    ]);
    const keys = lateEntries([...base, ...more], "20261115").findings.map((f) => f.key);
    expect(keys.some((k) => k.includes("행사카드"))).toBe(false);
    expect(keys.some((k) => k.includes("섞인카드"))).toBe(true);
  });
});
