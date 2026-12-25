import { describe, it, expect } from "vitest";
import { makeSample } from "../mock/sample";
import { renderCeoMonth, renderCeoWeek, renderCeoYear, renderOwn, renderTeam, projection, payoutsOf } from "./views";
import { isRough, sum } from "./derive";

const st = () => ({ added: new Set<string>() });
const refs = (h: string) => [...h.matchAll(/href="#own\/([^"]+)"/g)].map((x) => x[1]);
const ids = (h: string) => new Set([...h.matchAll(/id="r-([^"]+)"/g)].map((x) => x[1]));

describe("보고 화면 시안", () => {
  it("대표·팀장 보고의 모든 숫자·글자 링크는 본인 화면에 그 항목이 있다", () => {
    const m = makeSample();
    const own = ids(renderOwn(m, st()));
    const all = [renderCeoWeek(m, st()), renderCeoMonth(m, st()), renderCeoYear(m, st()), ...m.teams.map((t) => renderTeam(m, t.id)), renderOwn(m, st())].flatMap(refs);
    expect(all.length).toBeGreaterThan(50);
    expect(all.filter((r) => !own.has(r))).toEqual([]);
  });

  it("팀장 화면에는 자금 숫자와 다른 팀이 없다", () => {
    const m = makeSample();
    for (const t of m.teams) {
      const h = renderTeam(m, t.id).replace(/<select[\s\S]*?<\/select>/, "");   // 팀 고르기 칸(인쇄 안 됨)은 뺌
      for (const o of m.teams.filter((x) => x.id !== t.id)) expect(h).not.toContain(o.name);
      for (const w of ["잔액", "출금", "미수금", "들어올", "나갈", "자금"]) expect(h).not.toContain(w);
      for (const p of m.projects.filter((p) => p.teamId !== t.id)) expect(h).not.toContain(p.name);
    }
  });

  it("출금 체크를 풀거나 지급 요청을 더하면 4주 잔액이 바뀐다", () => {
    const m = makeSample();
    const s = st();
    const base = projection(m, s);
    m.payouts[0].checked = false;
    expect(projection(m, s).weeks[3].end).toBe(base.weeks[3].end + m.payouts[0].amount);
    s.added.add("q1");
    expect(projection(m, s).payTotal).toBe(base.payTotal - m.payouts[0].amount + m.unplannedRequests[0].amount);
    expect(renderCeoWeek(m, s)).toContain("req-q1");
    expect(payoutsOf(m, s).filter((p) => p.checked)).toHaveLength(m.payouts.length);
  });

  it("가짜 숫자끼리 맞다: 팀 합 = 이번 달 매출, 근거 전표 합 = 그 숫자, 월말 잔액 이어짐", () => {
    const m = makeSample();
    expect(m.teams.reduce((a, t) => a + t.actualMonth, 0)).toBe(m.monthSales.sales);
    expect(m.teams.reduce((a, t) => a + t.actualYtd, 0)).toBe(m.profit.ytd.revenue);
    expect(m.trades.sales.reduce((a, t) => a + t.month, 0)).toBe(m.monthSales.sales);
    expect(sum(m.lastMonth.inItems)).toBe(m.lastMonth.inTotal);
    const nov = m.yearMonths.find((f) => f.month === m.lastMonth.month)!;
    expect([nov.in, nov.out]).toEqual([m.lastMonth.inTotal, m.lastMonth.outTotal]);
    const amount = (ref: string) => {
      const [k, id] = ref.split("-");
      const xs: Record<string, { id: string; amount?: number; balance?: number; actualCost?: number }[]> =
        { pay: m.payouts, ar: m.overdue, proj: m.projects, in: m.lastMonth.inItems, out: m.lastMonth.outItems, acct: m.accounts };
      const x = xs[k].find((y) => y.id === id)!;
      return x.amount ?? x.balance ?? x.actualCost;
    };
    const cost = (k: "month" | "ytd") => m.costAccounts.reduce((a, c) => a + c[k], 0);
    expect([cost("month"), cost("ytd")]).toEqual([m.profit.month.cost, m.profit.ytd.cost]);
    for (const c of m.costAccounts) {
      expect(c.code.endsWith("00")).toBe(true);
      if (c.subs.length) expect(c.subs.reduce((a, x) => a + x.ytd, 0)).toBe(c.ytd);
      for (const x of c.subs) expect([x.code.slice(0, 3), x.code.endsWith("00")]).toEqual([c.code.slice(0, 3), false]);
    }
    for (const [r, ls] of Object.entries(m.evidence)) expect(sum(ls)).toBe(amount(r));
  });

  it("미확정 기간은 * 와 '잠정 숫자' 설명", () => {
    const m = makeSample();
    expect(renderCeoWeek(m, st())).toContain("잠정 숫자");
    m.monthSales.complete = true;
    expect(renderCeoWeek(m, st())).not.toContain("잠정 숫자");
  });

  it("이익 표: 위하고 손익계산서 순서(영업이익 → 영업외 → 세전 이익), 잠정 표시, 시산표 대조표, 장부에 없는 요청, 예상 계산 방법", () => {
    const m = makeSample();
    m.profit.month = { ...m.profit.month, provisional: true, nonOpIncome: 1_000_000, nonOpExpense: 400_000 };
    m.profit.ytd = { ...m.profit.ytd, nonOpIncome: 5_000_000, nonOpExpense: 2_000_000 };
    m.profit.recon = { asOf: m.asOf, rows: [{ label: "매출", trial: 100, report: 100 }, { label: "원가", trial: 60, report: 61 }] };
    m.unbooked = [{ id: "u1", date: "2026-11-20", client: "가나다", project: "[P1] 행사", amount: 330_000, approved: false }];
    m.fourWeeks.expected[0] = { ...m.fourWeeks.expected[0]!, cat: "세금", how: "장부 예수금 잔액 100원." };
    const pl = renderOwn(m, st(), "pl"), cash = renderOwn(m, st(), "cash");
    expect(pl).toContain("(잠정)");
    expect(pl).toContain("영업이익");
    expect(pl).toMatch(/세전 이익<\/th><td class="n">[\d,−]+<\/td>/);
    expect(pl).toContain("1행 불일치");
    expect(pl).toContain("장부에 아직 없는 지급 요청 1건 · 330,000원");
    expect(cash).toContain("장부 예수금 잔액 100원.");
    expect(cash).toContain("예상(추정) 계산 방법");
    const week = renderCeoWeek(m, st());
    expect(week).not.toContain("예상(추정) 금액 계산 방법");   // 주간 보고 붙임은 뺌(사용자 요청 2026-11-30)
    expect(week).toContain("계산서 미발행");
    expect(renderCeoMonth(m, st())).toContain("세전 이익");
  });

  it("글자는 이스케이프된다", () => {
    const m = makeSample();
    m.payouts[0].client = "<b>x</b>";
    expect(renderCeoWeek(m, st())).not.toContain("<b>x</b>");
  });
});

describe("지급 요청 대조", () => {
  it("금요일 출금마다 지급요청서 대조 결과: 요청자·날, 요청서 없음, 금액 다름", () => {
    const m = makeSample();
    const own = renderOwn(m, { added: new Set() });   // 요청자·날·요청 금액(원)은 본인 확인표에
    expect(own).toContain("요청서 없음");
    expect(own).toContain("금액 다름 · 요청 12,100,000");
    expect(own).toContain("김민수 <span class=\"nowrap\">11/24</span>");
    const h = renderCeoWeek(m, { added: new Set() });   // 대표 보고엔 지급요청서 칸 없음(사용자 2026-11-30)
    expect(h).toContain(`<td class="pno-c" data-l="번호">P2611</td><td class="pj" title="연말 시상식" data-l="프로젝트"><span class="pj-t"><a class="ref" href="#own/proj-P2611">연말 시상식</a></span></td><td class="wt" title="음향" data-l="내용"><span class="wt-t">음향</span></td>`);
    expect(h).not.toContain("무대 음향 장비");   // 프로젝트와 품목·세부사항을 나눠서
    expect(h).not.toContain("지급요청서");
    expect(renderCeoWeek(m, { added: new Set() })).not.toContain("확인 필요 사항");   // 대표 보고엔 확인 필요 사항 없음(사용자 2026-11-30)
  });
});

describe("프로젝트 예산", () => {
  it("남은 예산·장부 원가(예산 넘음은 문제로 안 봄)", async () => {
    const { projectBudget } = await import("./derive");
    const m = makeSample();
    const p = (id: string) => projectBudget(m.projects.find((x) => x.id === id)!);
    expect(p("P2604")).toMatchObject({ remain: 14_000_000 });
    expect(p("P2611")).toMatchObject({ remain: 0 });
    expect(p("P2601")).toMatchObject({ remain: 0, spent: 133_000_000 });   // 원가는 장부에 적힌 것만
    const html = renderOwn(m, { added: new Set() });
    expect(html).not.toContain("예산 넘음");
    expect(html).toContain("남은 예산");
  });
  it("어림 예상(남은 예산·미수 입금)은 확정 잔액에 안 들어가고, 확실한 예상은 확정에 들어간다", () => {
    const m = makeSample();
    const pj = projection(m, { added: new Set() });
    const net = (xs: typeof m.fourWeeks.expected) => xs.reduce((a, e) => a + (e.kind === "들어옴" ? e.amount : -e.amount), 0);
    const rough = m.fourWeeks.expected.filter(isRough), sure = m.fourWeeks.expected.filter((e) => !isRough(e));
    expect(rough.length && sure.length).toBeTruthy();
    expect(pj.weeks[3].endExp - pj.weeks[3].end).toBe(net(rough));
    m.fourWeeks.expected = [];
    expect(projection(m, { added: new Set() }).weeks[3].end).toBe(pj.weeks[3].end - net(sure));
  });
});

describe("대표가 한 번에 알아보는 보고", () => {
  it("금액은 억·만 원, 여유 = 가장 적을 때 잔액 − 최소 보유현금", async () => {
    const { eok } = await import("../calc/money");
    expect(eok(447_700_000)).toBe("4억 4,770만");
    expect(eok(84_100_000)).toBe("8,410만");
    expect(eok(100_000_000)).toBe("1억");
    expect(eok(-12_345_678)).toBe("−1,235만");
    expect(eok(0)).toBe("0");
    expect(eok(5_000)).toBe("5,000원");
    const m = makeSample();
    const pj = projection(m, { added: new Set() });
    const h = renderCeoWeek(m, { added: new Set() });
    expect(h).toContain(eok(pj.low.balance));
    expect(h).not.toContain("최소 보유현금 1억원 포함");   // 상세 안내 지움(사용자 2026-12-02)
    expect(h.replace(/<title>[^<]*<\/title>/g, "")).not.toMatch(/\d{1,3},\d{3},\d{3}/);   // 원 단위 9자리 숫자가 보고서 글에 없음(그림에 올리면 나오는 것만 원 단위)
  });
  it("최소 보유현금보다 적어지면 판단이 '부족'이고 확인 필요 사항에 오른다", () => {
    const m = makeSample();
    m.minCash = 400_000_000;
    const h = renderCeoWeek(m, { added: new Set() });
    expect(h).toContain(`<span class="verdict">부족</span>`);   // 보고 요약: 판단 한 마디를 따로 굵게

  });
});

describe("출금 표: 프로젝트와 내용", () => {
  it("상세 수집의 프로젝트 코드로 잇고, 내용은 품목 한 줄(세부사항·사유 글자는 넣지 않음, 2026-12-04)", () => {
    const m = makeSample();
    const p = m.payouts[0];
    p.request!.reason = "[엉뚱] 사유 글자";                 // 사유 글자는 쓰지 않는다
    const h = renderCeoWeek(m, { added: new Set() });
    expect(h).toContain(`<td class="pno-c" data-l="번호">P2611</td><td class="pj" title="연말 시상식" data-l="프로젝트"><span class="pj-t"><a class="ref" href="#own/proj-P2611">연말 시상식</a></span></td><td class="wt" title="음향" data-l="내용"><span class="wt-t">음향</span></td>`);
    expect(h).not.toContain("무대 음향 장비");   // 프로젝트 번호는 독립 칸
    expect(h).not.toContain("엉뚱");
    p.request!.project = { code: "X999", name: "모르는 프로젝트" };   // 코드가 없는 프로젝트는 링크 없이 이름만
    expect(renderCeoWeek(m, { added: new Set() })).toContain(`<td class="pno-c" data-l="번호">X999</td><td class="pj" title="모르는 프로젝트" data-l="프로젝트"><span class="pj-t">모르는 프로젝트</span></td>`);
  });
});

describe("정합성 점검: 걸린 건을 건별로 펼쳐 보기", () => {
  it("rows 가 있는 점검은 항목 아래에 건별 표가 붙는다(없으면 안 붙음)", () => {
    const m = makeSample();
    m.checks = [
      { status: "fail", title: "가", detail: "2건", rows: [{ 번호: "471", "금액(원)": 3575000 }, { 번호: "469", "금액(원)": 2062500 }] },
      { status: "ok", title: "나", detail: "없음" },
    ];
    const html = renderOwn(m, st(), "check");
    expect(html).toContain("건별로 보기 (2건)");
    expect(html).toContain("<td>471</td>");
    expect(html).toContain("3,575,000");
    expect(html.match(/check-more/g)?.length).toBe(1);
  });
  it("점검 줄은 화면 이름·짧은 설명(label·brief)을 쓰고, 열쇠(data-check)는 원래 이름 그대로", () => {
    const m = makeSample();
    m.checks = [{ status: "fail", title: "잇는 키 · 분개장 매출·원가 행 → 프로젝트 코드", label: "장부 매출·원가 줄 → 프로젝트 코드", detail: "nm_project 맨 앞 [코드]: 1/2", brief: "프로젝트 코드가 붙은 줄 1/2 (50%)\n코드가 없는 줄은 빠집니다.",
      rows: [{ 날짜: "2026-10-05", 전표: "11", "금액(원)": 1000, _seen: "noproj:x", _sig: "1000", _look: "noproj:x", _todo: "할 일" }] }];
    const html = renderOwn(m, st(), "check");
    expect(html).toContain('data-check="잇는 키 · 분개장 매출·원가 행 → 프로젝트 코드"');
    expect(html).toContain('<td class="check-title">장부 매출·원가 줄 → 프로젝트 코드</td>');
    expect(html).not.toMatch(/<td class="check-note">[^<]*nm_project/);
    expect(html).toContain("프로젝트 코드가 붙은 줄 1/2 (50%) · 처리할 것 1건");
    expect(html).toContain("<br>코드가 없는 줄은 빠집니다.");
  });
  it("점검 거르기 칩: 불일치+미확인 묶음은 「검토할 것」(「오류만」은 불일치 수와 헷갈림, 2026-12-17)", () => {
    const m = makeSample();
    m.checks = [{ status: "fail", title: "가", detail: "" }, { status: "unknown", title: "나", detail: "" }];
    const html = renderOwn(m, st(), "check");
    expect(html).toContain("검토할 것");
    expect(html).not.toContain("오류만");
  });
  it("건별 표: 처리 단추는 오른쪽 끝, 보기는 첫 칸 글 링크, 단추는 글 단추(사용자 2026-12-07 시안)", () => {
    const m = makeSample();
    m.checks = [{ status: "fail", title: "가", detail: "2건", rows: [
      { 날짜: "2026-10-05", 전표: "11", "금액(원)": 1000, _seen: "a", _sig: "1", _look: "a", _todo: "할 일 a" },
      { 날짜: "2026-10-06", 전표: "12", "금액(원)": 2000, _seen: "b", _sig: "2", _look: "b" }] }];
    const html = renderOwn(m, st(), "check");
    const tbl = html.slice(html.indexOf('class="check-rows"'));
    const body = tbl.slice(tbl.indexOf("<tbody>") + 7);
    const row = body.slice(0, body.indexOf("</tr>"));
    expect(row).toMatch(/^<tr><td class="c-pick"><input type="checkbox" class="seen-pick"/);
    expect(row).toMatch(/<button type="button" class="link-btn" data-look="a"[^>]*>2026-10-05<\/button>/);
    expect(row).not.toContain(">보기</button>");
    expect(row).toMatch(/<td class="c-act"><div class="acts">.*<\/div><\/td>$/);
    expect(row).not.toContain("fix-btn");
    expect(tbl).not.toContain("확인함은 장부를 바꾸지 않고");
  });
  it("건별 표 칸 너비: 12자까지 글 칸은 제 너비(c-mid), 더 긴 글 칸만 남는 너비를 나눔(c-long), 번호·날짜(「없음(등록 …)」 포함)는 그냥(2026-12-08 머리글 쪼개짐)", () => {
    const m = makeSample();
    m.checks = [{ status: "fail", title: "가", detail: "2건", rows: [
      { 구분: "계획에 없는 요청", 번호: "716", 행사명: "[26272] Manufacturing AI Day", 지급요청일: "없음(등록 11-26)", "금액(원)": 1000 },
      { 구분: "전표 후보 여럿", 번호: "714", 행사명: "[26259] AWS", 지급요청일: "2026-12-04", "금액(원)": 2000 }] }];
    const html = renderOwn(m, st(), "check");
    const tbl = html.slice(html.indexOf('class="check-rows"'));
    const row = tbl.slice(tbl.indexOf("<tbody>") + 7, tbl.indexOf("</tr>", tbl.indexOf("<tbody>")));
    expect(row).toContain('<td class="c-mid" title="계획에 없는 요청">계획에 없는 요청</td>');
    expect(row).toContain("<td>716</td>");
    expect(row).toContain('<td class="c-long" title="[26272] Manufacturing AI Day">');
    expect(row).toContain("<td>없음(등록 11-26)</td>");   // 날짜 칸은 줄이지 않는다
  });
  it("맨 위 안내 줄은 지금 화면대로(옛 단추 이름 없이)", () => {
    const html = renderOwn(makeSample(), st(), "check");
    expect(html).not.toContain("[내용 보고 확인]");
    expect(html).toContain("점검 줄을 고르면 오른쪽에서 바로 처리합니다.");
  });
  it("자금계획에 없는 미지급금: 금액 칸은 자금계획에 없는 몫만, 장부 잔액은 근거 글로(사용자 2026-12-02)", () => {
    const m = makeSample();
    m.unplannedPayables = [{ id: "123", client: "가나상사", balance: 47_002_100, planned: 45_144_000, gap: 1_858_100 }];
    m.planUntil = "2027-03";
    const html = renderOwn(m, st(), "cash");
    const sec = html.slice(html.indexOf('id="r-ap"'), html.indexOf("합계 1곳") + 200);
    expect(sec).toContain("자금계획에 없는 금액");
    expect(sec).toContain("<b>1,858,100</b>");
    expect(sec).not.toMatch(/<td class="n">47,002,100<\/td>/);   // 전체 채무는 금액 칸에 없음
    expect(sec).toContain("장부 잔액 47,002,100 − 자금계획 45,144,000");
    expect(sec).toContain("2027년 3월까지");
  });
});

describe("거래처 탭", () => {
  it("거래처 탭은 「미수 있음」이 기본, 미수 있는 곳이 없으면 「전부」(제안서 8번)", () => {
    const m = makeSample();
    const c = (id: string, ar: number) => ({ id, client: id, sales: 1, purchases: 0, ar, arLate: 0, ap: 0, nextIn: null, avgDays: null }) as unknown as NonNullable<typeof m.clients>[number];
    m.clients = [c("a", 100), c("b", 0)];
    expect(renderOwn(m, st(), "client")).toContain('data-ft="client" data-def="ar"');
    m.clients = [c("a", 0)];
    expect(renderOwn(m, st(), "client")).toContain('data-ft="client" data-def="all"');
  });
  it("자금: 주별 표 아래 핵심 한 줄(제안서 7번)", () => {
    const html = renderOwn(makeSample(), st(), "cash");
    expect(html).toContain('class="cash-line"');
    expect(html.indexOf('class="cash-line"')).toBeLessThan(html.indexOf('id="r-o-cash-more"'));
  });
});

describe("확인할 것 분야(2026-12-07 제안서 23번)", () => {
  it("정합성 점검에서 온 조언(chk-)은 분야 「점검」(「매출·이익」 아님)", () => {
    const m = makeSample();
    m.advice = [{ text: "정합성 점검 「자금계획」이 맞지 않습니다.", figure: null, ref: "chk-abc", level: "주의" }];
    const h = renderOwn(m, st(), "todo");
    const row = h.match(/<tr[^>]*class="todo-row[^"]*">.*?<\/tr>/s)![0];
    expect(row).toContain('<td class="c-area">점검</td>');
  });
  it("4주 뒤~6개월 안 자금 부족(flow-)과 최소 보유현금(mincash)은 분야 「자금」", () => {
    for (const ref of ["flow-2027-03", "mincash"]) {
      const m = makeSample(); m.advice = [{ text: "가", figure: null, ref, level: "확인" }];
      expect(renderOwn(m, st(), "todo").match(/<tr[^>]*class="todo-row[^"]*">.*?<\/tr>/s)![0]).toContain('<td class="c-area">자금</td>');
    }
  });
});

describe("입금 예정: 미수 경과 구간 합계(2026-12-07 제안서 1번)", () => {
  it("약속일이 지난 미수를 30일 이하·31~60일·61일 넘음으로 나눠 합계를 한 줄로 보인다", () => {
    const m = makeSample();
    const r = (id: string, daysLate: number, amount: number) => ({ id, key: id, client: id, amount, dueDate: "2026-10-01", daysLate });
    m.overdue = [r("a", 30, 100), r("b", 31, 2_000), r("c", 60, 30_000), r("d", 61, 400_000), r("e", 5, 5_000_000)];
    const html = renderOwn(m, st(), "in");
    const row = (html.match(/<tr id="r-ar-age">[\s\S]*?<\/tr>/)?.[0] ?? "").replace(/<[^>]+>/g, "");
    expect(row).toContain("30일 이하 2건 5,000,100");
    expect(row).toContain("31~60일 2건 32,000");
    expect(row).toContain("61일 넘음 1건 400,000");
  });
  it("굵게 = 약속일이 30일 넘게 지난 것(대표 보고 「30일 넘게 연체」와 같은 isLongLate), 설명도 약속일 기준", () => {
    const m = makeSample();
    const r = (id: string, daysLate: number) => ({ id, key: id, client: id, amount: 1_000, dueDate: "2026-10-01", daysLate });
    m.overdue = [r("a", 30), r("b", 31)];
    const html = renderOwn(m, st(), "in");
    const cell = (id: string) => html.match(new RegExp(`<tr id="r-ar-${id}"[\\s\\S]*?data-l="경과일"[^>]*>`))?.[0] ?? "";
    expect(cell("a")).not.toContain(" bad");
    expect(cell("b")).toContain(" bad");
    expect(html).toContain("약속일이 30일 넘게 지난 것은 굵게");
    expect(html).not.toContain("60일이 넘으면 굵게");
    const age = html.match(/<tr id="r-ar-age">[\s\S]*?<\/tr>/)?.[0] ?? "";
    expect(age).toContain("31~60일 1건 <b>1,000</b>");
    expect(age).toContain("30일 이하 1건 1,000");
  });
  it("지난 미수가 없으면 구간 줄을 내지 않는다", () => {
    const m = makeSample(); m.overdue = [];
    expect(renderOwn(m, st(), "in")).not.toContain('id="r-ar-age"');
  });
});

describe("자금 현황: 카드 확정 대기 건별 목록(2026-12-07 제안서 3번)", () => {
  const w = (date: string, amount: number, state = "확정 가능") => ({ date, card: "가상카드", shop: "가게", account: "복리후생비", state, amount, cost: false });
  it("장부에 아직 없는 카드 사용을 건별 표와 합계로 보인다", () => {
    const m = makeSample(); m.cardWait = [w("2026-11-08", 100_000, "미추천"), w("2026-11-05", 500_000)];
    const html = renderOwn(m, st(), "cash");
    const sec = html.slice(html.indexOf('id="r-cardwait"'), html.indexOf('id="r-o-flow"')).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(sec).toContain("장부에 아직 없는 카드 사용");
    expect(sec).toContain("11/8 가상카드 가게 복리후생비 미추천 100,000");
    expect(sec).toContain("합계 2건 600,000");
    // 위하고가 계정을 못 정한 줄은 계정 칸에 상태 글자(미추천)가 와 있다 → 「미정」으로
    m.cardWait = [{ ...w("2026-11-08", 1, "미추천"), account: "미추천" }];
    expect(renderOwn(m, st(), "cash")).toContain('<td><span class="meta">미정</span></td><td>미추천</td>');
  });
  it("자료가 없으면 없다고, 받았는데 0건이면 0건이라고 적는다", () => {
    const m = makeSample(); m.cardWait = null;
    expect(renderOwn(m, st(), "cash")).toContain('<p class="meta" id="r-cardwait">위하고 신용카드 자료가 없어');
    m.cardWait = [];
    expect(renderOwn(m, st(), "cash")).toContain('<p class="meta" id="r-cardwait">장부에 아직 없는 카드 사용은 없습니다');
  });
});

describe("프로젝트 표의 안내·계산 방법(묶음 7: 그린 뒤 CSS로 숨기던 것)", () => {
  const paneOf = (h: string, k: string) => h.match(new RegExp(`<div class="pyear-pane" data-pyear-pane="${k}"[^>]*>`))?.[0] ?? "";
  it("올해 표: 화면에 안 보일 안내 문단·계산 방법 접기는 그리지 않고, 계산 방법은 서랍이 읽을 data-how 로만 둔다", () => {
    const h = renderOwn(makeSample(), { added: new Set<string>() }, "proj");
    expect(h).not.toContain("살펴볼 것 = 장부 원가가 장부 매출보다 많음");
    const sec = h.slice(h.indexOf('id="r-o-proj"'), h.indexOf("data-ft=\"proj\""));
    expect(sec).not.toContain('<details class="how">');
    expect(paneOf(h, "cur")).toMatch(/data-how="예산 = 인트라넷 실행가와 사전견적 × 원가율 중 큰 쪽/);
  });
  it("작년 표: 계산 방법은 화면에 보이고, 서랍도 작년 것(data-how)을 읽는다(올해 것을 읽던 것)", () => {
    const m = makeSample();
    m.projectsPrev = { year: "2025", rows: [{ id: "p1", code: "P1", name: "가", client: "나", team: "다", revenue: 100, cost: 50, quote: null, budget: null, carried: false }] } as never;
    const h = renderOwn(m, { added: new Set<string>() }, "proj");
    expect(paneOf(h, "prev")).toMatch(/data-how="2025년 분개장 행의 프로젝트 항목/);
  });
  it("작년 표·이익 차이 표: 장부 원가가 0원 이하인 프로젝트의 수익률은 「–」(100% 넘게 보이지 않음, 사용자 카드 2026-12-23)", () => {
    const m = makeSample();
    m.projectsPrev = { year: "2025", rows: [{ id: "p1", code: "P1", name: "가", client: "나", team: "다", revenue: 100, cost: -50, quote: null, budget: null, carried: false }] } as never;
    const h = renderOwn(m, { added: new Set<string>() }, "proj"), row = h.slice(h.indexOf('data-pyear-pane="prev"'));
    expect(row.match(/<tr id="r-[^>]*row-click[^]*?<\/tr>/)![0]).not.toMatch(/150(\.0)?%/);
    const g = makeSample();
    g.profitGap = { excluded: { n: 0, diffN: 0, iProfit: 0, bProfit: 0 }, summary: [], uncompared: [], unassigned: { revenue: 0, cost: 0, lines: 0 }, balanced: true,
      rows: [{ id: "g1", code: "G1", name: "가", quote: 100, budget: 50, revenue: 200, cost: -100, iProfit: 50, bProfit: 300, diff: 250, parts: [], note: "", closed: false, clues: [], approval: "승인 전" }] };
    const gap = (["proj", "check", "pl", "todo"] as const).map((part) => renderOwn(g, { added: new Set<string>() }, part)).join("");
    expect(gap.match(/<tr id="r-gap-g1"[^]*?<\/tr>/)![0]).not.toMatch(/150(\.0)?%/);
  });
});

describe("금액을 못 읽은 지급 요청(사용자 카드 Q3 2026-12-23: 합계에서 빼고 「모름 N건」)", () => {
  const unread = { id: "pay_q9", date: "2026-12-03", requester: "", client: "가나상사", reason: "[P1] 행사", project: null, item: "", detail: "", raw: "삼백" };
  it("자금 현황: 금액 모름 줄로 보이고(체크 없음) 출금 예정 합계 옆에 「금액 모름 N건」, 합계는 그대로", () => {
    const m = makeSample(), base = renderOwn(m, st());
    const h = renderOwn({ ...m, unreadRequests: [unread] }, st());
    expect(h).toContain('id="r-unread-pay_q9"');
    expect(h).toMatch(/가나상사[\s\S]{0,300}모름/);
    expect(h).not.toContain('data-req="pay_q9"');
    expect(h).toContain("금액 모름 1건");
    expect(projection({ ...m, unreadRequests: [unread] }, st()).payTotal).toBe(projection(m, st()).payTotal);
    expect(base).not.toContain("금액 모름");
  });
  it("대표 주간 보고: 출금 예정 합계 줄에 「금액 모름 N건」", () => {
    const m = makeSample();
    expect(renderCeoWeek({ ...m, unreadRequests: [unread] }, st())).toContain("금액 모름 1건");
    expect(renderCeoWeek(m, st())).not.toContain("금액 모름");
  });
  it("금요일 출금 합계를 보이는 곳마다 「금액 모름 N건」: 대표 주간 결재 줄·자금 현황 위 한 줄", () => {
    const m = { ...makeSample(), unreadRequests: [unread] };
    expect(renderCeoWeek(m, st())).toMatch(/결재해 주십시오<\/span><span class="why">[^<]{0,20}금액 모름 1건/);
    expect(renderOwn(m, st()).match(/<p class="cash-line">[\s\S]*?<\/p>/)![0]).toContain("금액 모름 1건");
  });
  it("프로젝트 표·경영관리 프로젝트 표: 요청 금액 옆에 「모름 N건」", async () => {
    const m = makeSample(), p = m.projects.find((x) => !x.done && x.requested > 0)!;
    const mm = { ...m, projects: m.projects.map((x) => (x.id === p.id ? { ...x, requestUnknown: 2 } : x)) };
    expect(renderOwn(mm, st(), "proj").match(new RegExp(`<tr id="r-proj-${p.id}"[\\s\\S]*?</tr>`))![0]).toMatch(/요청 [^<]*· 모름 2건/);
    const { renderMgmtYear } = await import("./mgmtDocs");
    expect(renderMgmtYear(mm, { ceo: [], edits: [], missing: [] } as never).html).toMatch(new RegExp(`${p.id}[\\s\\S]{0,1500}· 모름 2건`));
  });
  it("지급 요청 탭: 금액 칸 「모름」, 정렬 값은 비움", () => {
    const m = makeSample();
    const h = renderOwn({ ...m, requests: [{ id: "pay_q9", date: "2026-12-03", client: "가나상사", project: null, amount: null, state: "승인 전", approval: "", due: null, inPlan: false }] }, st());
    expect(h).toMatch(/id="r-rq-pay_q9"[^>]*data-s-amt=""[\s\S]{0,600}>모름</);
  });
});
