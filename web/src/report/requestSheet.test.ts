import { describe, it, expect } from "vitest";
import { makeSample } from "../mock/sample";
import { requestGroup, renderRequests } from "./requestSheet";
import { waitingPays } from "./readiness";
import { payoutsOf } from "./docs";
import type { RequestRow } from "./model";

const req = (id: string, over: Partial<RequestRow> = {}): RequestRow => ({ id, date: "2026-12-01", client: "가나상사", project: null, amount: 1_000, state: "승인 전", approval: "팀장 승인", due: null, inPlan: true, what: "대관료", ...over });
const st = { added: new Set<string>() };

describe("지급 요청 묶음", () => {
  const pick = new Set(["a"]), pay = "2026-12-04";
  it("이번 출금에 고른 것 · 안 넣은 것 · 그 뒤 · 이미 낸 것", () => {
    expect(requestGroup(req("a"), pick, pay)).toBe(0);
    expect(requestGroup(req("b", { due: "2026-12-04" }), pick, pay)).toBe(1);
    expect(requestGroup(req("b"), pick, pay)).toBe(1);   // 날짜 없는 것도 이번 출금에 없다고 보인다
    expect(requestGroup(req("b", { due: "2026-12-05" }), pick, pay)).toBe(2);
    expect(requestGroup(req("b", { state: "승인 끝남", due: "2027-01-05" }), pick, pay)).toBe(3);
  });
  it("대표가 반려한 것은 따로, 장부에 이미 있는 것은 이미 낸 것", () => {
    expect(requestGroup(req("r", { rule: "rejected", due: "2026-12-04" }), pick, pay)).toBe(4);
    for (const rule of ["booked", "paid-unbooked", "paid-unclear"]) expect(requestGroup(req("b", { rule, due: "2026-12-05" }), pick, pay)).toBe(3);
    expect(requestGroup(req("a", { rule: "booked" }), pick, pay)).toBe(0);
  });
});

describe("지급 요청 화면", () => {
  it("처음에는 최근 90일만, 승인 전 요청은 오래됐어도 늘 보인다", () => {
    const m = makeSample();
    m.requests = [req("old", { date: "2025-01-02" }), req("paid", { date: "2025-01-02", state: "승인 끝남" })];
    const g = (id: string) => renderRequests(m, st).match(new RegExp(`id="r-rq-${id}"[^>]*data-g="([^"]*)"`))?.[1]?.split(" ");
    expect(g("old")).toEqual(["all", "recent", "year"]);
    expect(g("paid")).toEqual(["all"]);
  });
  it("금액을 못 읽은 요청은 노란 줄, 금액 칸은 「모름」", () => {
    const m = makeSample();
    const q = req("x", { amount: null }); m.requests = [q]; m.unreadRequests = [{ ...q, reason: "", requester: "", item: "", detail: "" }] as unknown as typeof m.unreadRequests;
    const row = renderRequests(m, st).match(/<tr class="([^"]*)"[^>]* id="r-rq-x"[\s\S]*?<\/tr>/)!;
    expect(row[1]).toContain("nd");
    expect(row[0]).toContain("금액을 못 읽었습니다.");
    expect(row[0]).toContain("모름");
  });
  it("노란 줄은 현황 확인표와 같은 관리팀 승인 전 판정", () => {
    const m = makeSample(), p = payoutsOf(m, st).find((x) => x.checked && x.request)!;
    m.requests = [req(p.request!.id, { approval: "관리팀 승인 전" })];
    expect(waitingPays(m, st).map((w) => w.id)).toEqual([p.id]);
    expect(renderRequests(m, st)).toMatch(new RegExp(`<tr class="[^"]*nd[^"]*"[^>]* id="r-rq-${p.request!.id}"`));
  });
  it("승인 전·승인 완료·전부로 거르고 등록일 칸과 정렬이 있다", () => {
    const m = makeSample(); m.requests = [req("o"), req("d", { state: "승인 끝남" })];
    const h = renderRequests(m, st);
    for (const [k, l, n] of [["open", "승인 전", 1], ["done", "승인 완료", 1], ["all", "전부", 2]] as const) expect(h).toMatch(new RegExp(`data-ftk="${k}"[^>]*>${l} <span class="ft-n">${n}<`));
    expect(h).toMatch(/data-l="등록일">12\/1</);
    expect(h).toMatch(/id="r-rq-o"[^>]*data-k="open"/);
    expect(h).toMatch(/<th[^>]*>[^<]*<button[^>]*>등록일/);
  });
  it("반려된 요청은 낼 금액으로 읽히지 않게 묶음 이름과 까닭에 적는다", () => {
    const m = makeSample(); m.requests = [req("r", { rule: "rejected", approval: "대표 반려" })];
    expect(renderRequests(m, st)).toContain("대표가 반려한 것");
  });
  it("이름·내용의 특수 글자는 글자로 보인다", () => {
    const m = makeSample(); m.requests = [req("h", { client: "<b>가</b>", what: "<i>x" })];
    const h = renderRequests(m, st);
    expect(h).not.toContain("<b>가</b>"); expect(h).not.toContain("<i>x");
  });
});
