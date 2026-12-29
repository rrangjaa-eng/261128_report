import { describe, it, expect } from "vitest";
import { makeSample } from "../mock/sample";
import { requestGroup, renderRequests } from "./requestSheet";
import { waitingPays } from "./readiness";
import { payoutsOf } from "./docs";
import type { PlanNoRequest, RequestRow } from "./model";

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
  it("자금계획에 없는 요청·낼 날이 지난 요청은 판단 결과를 「확인할 것」에 그대로 보인다. 확인함으로 내린 것은 비운다", () => {
    const m = makeSample(), j = (target: string, rule: string, state: "물어볼 것" | "끝남", why: string) => ({ topic: "지급 요청", target, name: target, rule, state, why });
    m.requests = [req("u", { rule: "unplanned", inPlan: false }), req("p", { rule: "past", inPlan: false, due: "2026-11-30" }), req("s", { rule: "past", inPlan: false }), req("ok")];
    m.judged = [j("u", "unplanned", "물어볼 것", "이번 금요일까지 낼 요청인데 자금계획에 없습니다."), j("p", "past", "물어볼 것", "지급요청일이 지났는데 자금계획에도 장부 출금에도 없습니다."), j("s", "past", "끝남", "확인함으로 내렸습니다.")];
    const h = renderRequests(m, st), row = (id: string) => h.match(new RegExp(`<tr class="([^"]*)"[^>]* id="r-rq-${id}"[\\s\\S]*?</tr>`))!;
    expect(row("u")[0]).toContain("이번 금요일까지 낼 요청인데 자금계획에 없습니다."); expect(row("u")[1]).toContain("nd");
    expect(row("p")[0]).toContain("지급요청일이 지났는데");
    for (const id of ["s", "ok"]) { expect(row(id)[1]).not.toContain("nd"); expect(row(id)[0]).toMatch(/<td class="wy"><\/td>/); }
    expect(h).toContain("확인할 요청이 2건 있습니다.");
  });
  it("칩의 건수와 합계 줄의 건수가 다른 까닭(기간)을 적는다", () => {
    const m = makeSample(); m.requests = [req("a"), req("b", { state: "승인 끝남", date: "2026-01-05" })];
    expect(renderRequests(m, st)).toContain("전체 2건 가운데 지금 보이는 것만");
  });
  it("요청에 낼 날이 없으면 자금계획의 지급일로 나눈다", () => {
    expect(requestGroup(req("b", { rule: "planned", planOn: "2026-12-24" }), pick, pay)).toBe(2);
    expect(requestGroup(req("b", { rule: "planned", due: "2026-12-04", planOn: "2026-12-24" }), pick, pay)).toBe(1);   // 요청한 날이 있으면 그날
    const m = makeSample(); m.requests = [req("p", { rule: "planned", planOn: "2027-03-05" })];
    const h = renderRequests(m, st);
    expect(h).toMatch(/data-l="낼 날"[^>]*>2027\/03\/05</); expect(h).toContain("<td>지급 요청일</td><td>—</td>"); expect(h).toContain("<td>자금계획</td><td>2027/03/05 지급 예정</td>");
  });
  it("대표가 반려한 것은 따로, 장부에 이미 있는 것은 이미 낸 것", () => {
    expect(requestGroup(req("r", { rule: "rejected", due: "2026-12-04" }), pick, pay)).toBe(4);
    for (const rule of ["booked", "paid-unbooked", "paid-unclear"]) expect(requestGroup(req("b", { rule, due: "2026-12-05" }), pick, pay)).toBe(3);
    expect(requestGroup(req("a", { rule: "booked" }), pick, pay)).toBe(0);
  });
});

describe("지급 요청 화면", () => {
  it("장부에 원가가 있어도 자금계획에 지급이 남은 요청은 낼 날에 따라 아직 안 낸 묶음, 자금계획 칸은 「있음」", () => {
    const m = makeSample(), pay = m.fourWeeks.payDate; m.requests = [req("p", { rule: "planned", due: pay }), req("l", { rule: "planned", due: "2027-03-05" }), req("b", { rule: "booked", inPlan: false, due: pay })];
    const row = (id: string) => renderRequests(m, st).match(new RegExp(`<tr class="[^"]*"[^>]* id="r-rq-${id}"[\\s\\S]*?</tr>`))![0];
    expect(row("p")).toContain("1|이번 출금에 안 넣은 것"); expect(row("p")).toMatch(/data-l="자금계획"[^>]*>있음/);
    expect(row("l")).toContain("2|그 뒤에 낼 것");
    expect(row("b")).toContain("3|이미 낸 것"); expect(row("b")).toMatch(/data-l="자금계획"[^>]*>나감/);
  });
  it("자금계획의 어느 지급인지 못 정한 요청은 자금계획 칸을 「확인 필요」로", () => {
    const m = makeSample(); m.requests = [req("m", { rule: "plan-many", inPlan: false })];
    expect(renderRequests(m, st)).toMatch(/data-l="자금계획"[^>]*>확인 필요/);
  });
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
    expect(h).toMatch(/data-l="등록일">12\/01</);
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

describe("요청 안 올라온 지급 · 매입 증빙 없는 요청 탭(사용자 카드 2026-12-27)", () => {
  const no = (id: string, over: Partial<PlanNoRequest> = {}): PlanNoRequest => ({ id, client: "나라기획", booked: "2026-12-10", projects: [{ code: "P1", name: "봄 행사" }], what: "무대 설치", due: "2026-12-28", amount: 1_000, kind: "missing", ...over });
  const pane = (h: string, k: string) => h.split(`data-span-pane="${k}"`).slice(1).join("");
  const model = () => { const m = makeSample(); m.requests = [req("a"), req("b"), req("c", { state: "승인 끝남", rule: "paid-unbooked" }), req("d", { state: "승인 끝남", rule: "booked" })]; m.unbooked = []; m.planNoRequest = []; return m; };
  it("단추 이름에 안 올라온 건수, 한 줄에 합계와 가장 빠른 지급일. 맞는지 볼 것은 따로 말하고, 원래 요청서 없는 것은 세지 않고 접는다", () => {
    const m = model();
    m.planNoRequest = [no("1"), no("2", { kind: "check", why: "금액이 다릅니다.\n요청 400원 · 자금계획 500원", due: "2026-12-30", amount: 500 }), no("3", { kind: "none", due: "2026-12-27", amount: 70 })];
    const h = renderRequests(m, st);
    expect(h).toContain(">요청 안 올라온 지급 1</button>");
    for (const t of ["1건, 1,000원입니다.", "가장 빠른 지급일은 12월 28일입니다.", "요청이 올라오면 저절로 빠집니다.", "요청과 맞는지 볼 지급이 1건 있습니다."]) expect(pane(h, "noreq")).toContain(`<span>${t}</span>`);
    for (const t of ["요청이 안 올라온 것", "요청과 맞는지 볼 것", "원래 요청서 없이 내는 것"]) expect(h).toContain(t);
    expect(h).toMatch(/<tr class="[^"]*nd[^"]*"[^>]* id="r-nr-1"/);
    expect(h).toMatch(/<tr class="[^"]*nd[^"]*"[^>]* id="r-nr-2"[\s\S]*?금액이 다릅니다\./);
    expect(h).not.toMatch(/<tr class="[^"]*nd[^"]*"[^>]* id="r-nr-3"/);
    expect(h.split("금액이 다릅니다.").length - 1).toBe(1);   // 까닭을 두 번 적지 않는다
    expect(h).toContain("<b>금액이 다릅니다.</b> 요청 400원 · 자금계획 500원");
  });
  it("매입 증빙 없는 요청은 이미 있는 「장부에 아직 없는 지급 요청」에서 장부로 확인된 것만 뺀 것", () => {
    const m = model(), ub = (id: string, approved: boolean) => ({ id, date: "2026-12-01", client: "가나상사", project: "[P1] 봄 행사", amount: 1_000, approved });
    m.unbooked = [ub("a", false), ub("c", true), ub("d", true)];
    const h = renderRequests(m, st);
    expect(h).toContain(">매입 증빙 없는 요청 2</button>");
    expect(h).toContain('id="r-ne-a"'); expect(h).toContain('id="r-ne-c"');
    expect(h).not.toContain('id="r-ne-b"'); expect(h).not.toContain('id="r-ne-d"');
    for (const t of ["아직 안 낸 요청", "대표 승인이 끝났는데 장부에서 못 찾은 것"]) expect(h).toContain(t);
  });
  it("금액이나 프로젝트를 몰라 장부와 견주지 못한 승인 전 요청도 빠뜨리지 않는다", () => {
    const m = model();
    m.requests = [req("u", { amount: null, project: { code: "P1", name: "" }, inPlan: false }), req("v", { inPlan: false }), req("w", { inPlan: true }), req("x", { inPlan: false, rule: "rejected" })];
    const h = renderRequests(m, st);
    expect(h).toContain("장부와 견주지 못한 것");
    expect(["u", "v", "w", "x"].filter((id) => h.includes(`id="r-ne-${id}"`))).toEqual(["u", "v"]);
  });
  it("지난 보고는 견주지 않았다고 적고, 없다고 하지 않는다", () => {
    const m = model(); m.past = { latest: "2026-12-27" }; delete m.planNoRequest; m.unbooked = [];
    const h = renderRequests(m, st);
    expect(h).toContain("지난 보고는 자금계획·장부와 견주지 않습니다.");
    for (const t of ["요청이 안 올라온 지급이 없습니다.", "매입 증빙이 없는 지급 요청이 없습니다.", "모두 지급 요청이 있습니다"]) expect(h).not.toContain(t);
  });
  it("자료가 없으면 없다고 하고, 볼 것이 없으면 그렇게 적는다", () => {
    const m = model();
    expect(renderRequests(m, st)).toContain("요청이 안 올라온 지급이 없습니다.");
    m.requests = []; delete m.planNoRequest;
    const h = renderRequests(m, st);
    expect(h).not.toContain("요청이 안 올라온 지급이 없습니다.");
    expect(h).toContain("지급 요청 자료가 없습니다.");
  });
});
