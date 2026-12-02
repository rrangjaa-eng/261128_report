// 점검에서 직접 고치기(2026-12-01): 본인이 정한 것은 따로 저장돼 계산에 쓰이고, 장부 값은 그대로다.
import { describe, it, expect } from "vitest";
import { buildOwn } from "./fromCalc";
import { renderOwn } from "./views";
import { emptyFixes, readFixes, setFix, fixCount, applyProjectLinks, planKey, type CheckFixes } from "../calc/fixes";
import { buildTradeIndex, resolveTrade } from "../calc/trades";
import { fixPaymentDate, fixPaymentDates } from "../calc/paydate";
import { duplicateVouchers, dupKey } from "../calc/dupvouchers";
import { makeBackup, readBackup } from "../backup/format";
import { line } from "../calc/testdata";
import type { Captures } from "../localstore";

const at = "2026-12-01T00:00:00Z";

describe("직접 정한 것 묶음(fixes.ts)", () => {
  it("넣고 지우기는 새 묶음을 돌려주고, 저장된 값은 형태가 맞는 것만 읽는다", () => {
    const a = setFix(emptyFixes(), "trades", "처음 보는 곳", { code: "00012", name: "가나다", at });
    expect(fixCount(a)).toBe(1);
    expect(fixCount(emptyFixes())).toBe(0);
    expect(setFix(a, "trades", "처음 보는 곳", null).trades).toEqual({});
    const r = readFixes({ trades: { 가: { code: "12", name: "가", at }, 나: { code: "", name: "나" }, 다: "x" }, payDates: { "1": { date: "20261204" }, "2": { date: "2026-12-04" } }, seen: { "dup:20261101:1,2": {} }, 모름: { a: 1 } });
    expect(Object.keys(r.trades)).toEqual(["가"]);
    expect(r.payDates).toEqual({ "1": { date: "20261204", at: "" } });
    expect(Object.keys(r.seen)).toEqual(["dup:20261101:1,2"]);
    expect(readFixes(null)).toEqual(emptyFixes());
    expect(readFixes([1, 2])).toEqual(emptyFixes());
  });
  it("프로젝트 잇기: 지정한 pro_num 의 행사명 코드만 장부 코드로 읽고 원래 이름은 남긴다", () => {
    const rows = [{ pro_num: "77", 행사명: "[X9] 봄 행사" }, { pro_num: "78", 행사명: "가을 행사" }, { pro_num: "79", 행사명: "[P3] 그대로" }];
    const out = applyProjectLinks(rows, { P1: { proNum: "77", at }, P2: { proNum: "78", at }, P8: { proNum: "999", at } });
    expect(out.map((r) => r.행사명)).toEqual(["[P1] 봄 행사", "[P2] 가을 행사", "[P3] 그대로"]);
    expect(out[0]!.행사명원래).toBe("[X9] 봄 행사");
    expect(out[2]).toBe(rows[2]);
    expect(applyProjectLinks(rows, {})).toBe(rows);
  });
  it("자금계획 줄 열쇠: 원전표가 있으면 그것, 없으면 예정일·거래처코드·금액·자금항목", () => {
    expect(planKey({ ref: "12-202612040001", date: "20261204", tradeCode: "00012", amount: 300 })).toBe("ref:12-202612040001");
    expect(planKey({ date: "20261204", tradeCode: "00012", amount: 300, itemCode: "7" })).toBe("row:20261204:12:300:7");
  });
});

describe("직접 정한 것이 계산에 쓰이는 곳", () => {
  const T = (code: string, name: string) => ({ ...line("20261101", "1", "25300", 1, 0), tradeCode: code, tradeName: name });
  it("거래처 잇기: 본인이 고른 코드가 이름 → 코드 표에 들어가고, 코드가 여럿이던 이름도 하나로 정해진다", () => {
    const lines = [T("2", "나"), T("3", "나")];
    expect(resolveTrade(buildTradeIndex(lines), "처음 보는 곳")).toEqual({ status: "missing" });
    const idx = buildTradeIndex(lines, [], { "처음 보는 곳": { code: "00012" }, 나: { code: "3" } });
    expect(resolveTrade(idx, "처음 보는 곳")).toEqual({ status: "ok", code: "12" });
    expect(resolveTrade(idx, "나")).toEqual({ status: "ok", code: "3" });
  });
  it("지급요청일 넣기: 본인이 넣은 날짜가 우선이고 원래 값은 기록에 남는다", () => {
    const row = { 번호: "157", 지급요청일: "2006.03.0d", 등록일: "2026-03-02 10:00:00" };
    expect(fixPaymentDate(row).fixes[0]).toMatchObject({ no: "157", fixed: null });
    const f = fixPaymentDate(row, "20260305");
    expect(f.row.지급요청일).toBe("2026.03.05");
    expect(f.fixes[0]).toMatchObject({ no: "157", raw: "2006.03.0d", fixed: "2026.03.05", user: true });
    expect(row.지급요청일).toBe("2006.03.0d");
    expect(fixPaymentDates([row], { "157": { date: "20260305" } }).rows[0]!.지급요청일).toBe("2026.03.05");
  });
  it("확인함: 중복 의심 전표 묶음은 점검에서 내려가고 따로 센다(전표는 그대로)", () => {
    const L = (v: string, acct: string, dr: number, cr: number) => ({ ...line("20261105", v, acct, dr, cr), tradeCode: "7", tradeName: "가" });
    const lines = [L("1", "45500", 100, 0), L("1", "25300", 0, 100), L("2", "45500", 100, 0), L("2", "25300", 0, 100)];
    const a = duplicateVouchers(lines, "20261101", "20261130");
    expect(a.groups).toHaveLength(1);
    const b = duplicateVouchers(lines, "20261101", "20261130", { [dupKey(a.groups[0]!)]: { at } });
    expect(b.groups).toHaveLength(0);
    expect(b.seenGroups).toHaveLength(1);
  });
});

describe("본인 확인표: 점검 줄에 고치기 버튼, 고치면 「직접 정한 것」으로", () => {
  const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "", pj = "") =>
    ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: pj, nm_remark: "" });
  const caps = (): Captures => ({
    wehago_journal: { label: "분개장", parts: { a: { at, rows: [
      j("20261110", "1", "1", "10800", "외상매출금", 500, 0, "1", "A", "[W1][P1] 행사"), j("20261110", "1", "2", "40100", "용역매출", 0, 500, "1", "A", "[W1][P1] 행사"),
      j("20261120", "2", "3", "45500", "외주용역비", 200, 0, "2", "B", "[W1][P1] 행사"), j("20261120", "2", "4", "10300", "보통예금", 0, 200, "2", "B"),
    ] } } },
    wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", llp: 800, rrp: 0 }], info: { 기준일: "20261130" } } } },
    wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }] } } },
    intranet_projects: { label: "프로젝트", parts: { p: { at, rows: [{ 행사명: "[P1] 행사", 클라이언트: "A", 팀: "1팀", 행사일: "2026-11-10", 계산서: "발행", 견적금액: "500", 실행가: "300", pro_num: "77" }] } } },
    intranet_payments: { label: "지급", parts: { p: { at, rows: [
      { 번호: "1", 파트너: "비 주식회사 지점", 금액: "110", 지급요청일: "2026.12.04", 등록일: "2026-11-25 10:00:00", 행사명: "[P1] 행사", pro_num: "77", quo_num: "1" },
    ] } } },
  } as Captures);
  const tradeCheck = (fixes?: CheckFixes) => buildOwn(caps(), "20261130", { minCash: null, fixes })!.model.checks.find((c) => c.rows?.some((r) => "인트라넷 거래처" in r));

  it("못 이은 인트라넷 거래처 줄에 [잇기], 고를 거래처는 장부의 코드·이름", () => {
    const d = buildOwn(caps(), "20261130", { minCash: null })!;
    expect(tradeCheck()?.rows).toEqual([expect.objectContaining({ "인트라넷 거래처": "비 주식회사 지점", _fix: "trades|비 주식회사 지점" })]);
    // 고를 후보마다 비교할 근거(장부 줄 수, 마지막 전표일·계정)가 붙는다. 대신 골라 주지는 않는다.
    expect(d.fixOptions.trades.map((t) => [t.v, t.name, t.label, t.sub])).toEqual([["1", "A", "A (1)", "장부 2줄 · 마지막 2026-11-10 용역매출"], ["2", "B", "B (2)", "장부 2줄 · 마지막 2026-11-20 보통예금"]]);
    // 이 건(잇는 쪽)의 원자료와 방향: 그 이름으로 올라온 지급 요청.
    const sub = d.fixOptions.subjects["trades|비 주식회사 지점"]!;
    expect(sub.from).toContain("인트라넷 지급요청서");
    expect(sub.to).toContain("위하고 거래처코드");
    expect(sub.facts).toEqual([["인트라넷 거래처", "비 주식회사 지점"], ["이 이름의 지급 요청", "1건 · 합계 110원"], ["지금 상태", "장부·자금계획에 없음"]]);
    expect(sub.table).toEqual({ heads: ["번호", "등록일", "금액(원)", "행사명", "품목"], rows: [["1", "2026-11-25", 110, "[P1] 행사", ""]] });
    expect(tradeCheck()?.rows?.[0]).toMatchObject({ "요청 건수": "1", "요청 합계(원)": 110, "최근 등록일": "2026-11-25" });
    const html = renderOwn(d.model, { added: new Set() }, "check");
    expect(html).toContain(`data-fix="trades" data-key="비 주식회사 지점">잇기</button>`);
    expect(html).toContain(`id="fix-dialog"`);
    expect(d.model.checks.some((c) => c.title === "직접 정한 것")).toBe(false);
  });
  it("이으면 그 줄은 점검에서 내려가고 「직접 정한 것」에 [되돌리기]로 남는다. 장부 숫자는 같다", () => {
    const fixes = setFix(emptyFixes(), "trades", "비 주식회사 지점", { code: "2", name: "B", at });
    const before = buildOwn(caps(), "20261130", { minCash: null })!.model;
    const d = buildOwn(caps(), "20261130", { minCash: null, fixes })!;
    expect(tradeCheck(fixes)).toBeUndefined();
    const mine = d.model.checks.find((c) => c.title === "직접 정한 것")!;
    expect(mine.rows).toEqual([{ 종류: "거래처 잇기", 대상: "비 주식회사 지점", "정한 값": "2 B", 상태: "적용 중", _undo: "trades|비 주식회사 지점" }]);
    expect(renderOwn(d.model, { added: new Set() }, "check")).toContain(`data-undo="trades" data-key="비 주식회사 지점">되돌리기</button>`);
    expect(d.model.profit).toEqual(before.profit);
    expect(d.model.fourWeeks.opening).toBe(before.fourWeeks.opening);
  });
});

describe("관리팀 「반려」 요청: 건마다 예상 출금에서 뺄지 고른다(2026-12-02)", () => {
  const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "", pj = "") =>
    ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: pj, nm_remark: "" });
  const pay = (no: string, amt: string, more: Record<string, string> = {}) => ({ 번호: no, 파트너: "B", 금액: amt, 지급요청일: "2026.12.04", 등록일: "2026-11-25 10:00:00", 행사명: "[P1] 행사", pro_num: "77", quo_num: no, 사장님승인: "미승인", 관리팀승인: "승인", ...more });
  const caps = (): Captures => ({
    wehago_journal: { label: "분개장", parts: { a: { at, rows: [
      j("20261110", "1", "1", "10800", "외상매출금", 500, 0, "1", "A", "[W1][P1] 행사"), j("20261110", "1", "2", "40100", "용역매출", 0, 500, "1", "A", "[W1][P1] 행사"),
      j("20261120", "2", "3", "45500", "외주용역비", 200, 0, "2", "B", "[W1][P1] 행사"), j("20261120", "2", "4", "10300", "보통예금", 0, 200, "2", "B"),
    ] } } },
    wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", llp: 800, rrp: 0 }], info: { 기준일: "20261130" } } } },
    wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }] } } },
    wehago_plan_detail: { label: "자금계획", parts: { "date=202612&cd_fitem=1": { at, rows: [{ date: "20261211", yn_inout: "지급", nm_fitem: "외주비", nm_trade: "B", cd_trade: "2", mn_fplan: "70" }] } } },
    intranet_projects: { label: "프로젝트", parts: { p: { at, rows: [{ 행사명: "[P1] 행사", 클라이언트: "A", 팀: "1팀", 행사일: "2026-11-10", 계산서: "발행", 견적금액: "500", 실행가: "300", pro_num: "77" }] } } },
    intranet_payments: { label: "지급", parts: { p: { at, rows: [pay("1", "110", { 관리팀승인: "반려" }), pay("2", "70"), pay("3", "33", { 사장님승인: "결재중" })] } } },
  } as Captures);
  const build = (fixes?: CheckFixes) => buildOwn(caps(), "20261130", { minCash: null, fixes })!;
  const reqEvents = (d: ReturnType<typeof build>) => (d.model.expectedAll ?? []).filter((e) => String(e.id ?? "").startsWith("req_")).map((e) => e.id);
  const ck = (d: ReturnType<typeof build>, title: string) => d.model.checks.find((c) => c.title === title)!;

  it("반려 요청은 점검에 [뺄지 고르기]로 모이고, 고르기 전에는 예상 출금에 그대로 있다", () => {
    const d = build();
    expect(ck(d, "지급 요청 · 관리팀 반려")).toMatchObject({ status: "unknown", rows: [expect.objectContaining({ 번호: "1", "금액(원)": 110, _fix: "rejected|pay:1" })] });
    expect(reqEvents(d)).toContain("req_pay_1");
    expect(d.fixOptions.subjects["rejected|pay:1"]!.facts).toContainEqual(["관리팀승인", "반려"]);
    expect(renderOwn(d.model, { added: new Set() }, "check")).toContain(`data-fix="rejected" data-key="pay:1">뺄지 고르기</button>`);
  });
  it("「지급하지 않음」이면 예상 출금에서 빠지고, 「그대로 둠」이면 남는다. 둘 다 점검에서 내려가고 되돌릴 수 있다", () => {
    const skip = build(setFix(emptyFixes(), "rejected", "pay:1", { skip: true, at }));
    expect(reqEvents(skip)).not.toContain("req_pay_1");
    expect(ck(skip, "지급 요청 · 관리팀 반려").status).toBe("ok");
    expect(ck(skip, "직접 정한 것").rows).toContainEqual(expect.objectContaining({ 종류: "반려 요청", 대상: "요청 1번", 상태: "적용 중", _undo: "rejected|pay:1" }));
    const keep = build(setFix(emptyFixes(), "rejected", "pay:1", { skip: false, at }));
    expect(reqEvents(keep)).toContain("req_pay_1");
    expect(ck(keep, "지급 요청 · 관리팀 반려").status).toBe("ok");
  });
  it("자금계획 지급 줄과 짝지은 요청은 요청분 예상 지급에 한 번 더 넣지 않는다", () => {
    expect(reqEvents(build())).not.toContain("req_pay_2");   // 자금계획 12/11 70원과 같은 거래처코드·같은 금액
  });
  it("「지급하지 않음」으로 고른 요청과 짝인 자금계획 지급 줄도 예상 출금에서 빠진다(되돌리면 돌아온다)", () => {
    const c2 = (): Captures => { const c = caps(); c.intranet_payments!.parts.p!.rows[1] = pay("2", "70", { 관리팀승인: "반려" }); return c; };
    const outs = (fixes?: CheckFixes) => buildOwn(c2(), "20261130", { minCash: null, fixes })!.model.fourWeeks.flows.filter((f) => f.date === "2026-12-11").map((f) => f.out);
    expect(outs()).toEqual([70]);
    expect(outs(setFix(emptyFixes(), "rejected", "pay:2", { skip: true, at }))).toEqual([]);
    expect(outs(setFix(emptyFixes(), "rejected", "pay:2", { skip: false, at }))).toEqual([70]);
  });
  it("승인 칸에 처음 보는 글자가 있으면 알린다", () => {
    expect(ck(build(), "지급 요청 · 처음 보는 승인 글자")).toMatchObject({ status: "fail", rows: [expect.objectContaining({ 번호: "3", 대표승인: "결재중" })] });
  });
});

describe("거래처 잇기 후보(계좌 일치): 거래처 계좌가 있을 때만, 후보로만", () => {
  const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "", pj = "") =>
    ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: pj, nm_remark: "" });
  const caps = (): Captures => ({
    wehago_journal: { label: "분개장", parts: { a: { at, rows: [
      j("20261120", "2", "3", "45500", "외주용역비", 200, 0, "2", "B", "[W1][P1] 행사"), j("20261120", "2", "4", "10300", "보통예금", 0, 200, "2", "B"),
    ] } } },
    wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", llp: 800, rrp: 0 }], info: { 기준일: "20261130" } } } },
    intranet_payments: { label: "지급", parts: { p: { at, rows: [
      { 번호: "1", 파트너: "비 주식회사 지점", 금액: "110", 지급요청일: "2026.12.04", 등록일: "2026-11-25 10:00:00", 행사명: "[P1] 행사", pro_num: "77", quo_num: "1" },
    ] } } },
    intranet_payment_details: { label: "상세", parts: { "pro_num=77&quo_num=1&cmd=check": { at, rows: [{ pro_num: "77", quo_num: "1", 업체명: "비", 은행: "국민", 번호끝4: "4321", 금액: 110 }] } } },
  } as Captures);
  const accounts = [{ code: "2", bank: "KB국민은행", number: "000111224321", name: "B" }, { code: "9", bank: "신한", number: "4321", name: "다른 곳" }];
  const tradeRow = (d: ReturnType<typeof buildOwn>) => d!.model.checks.find((c) => c.rows?.some((r) => "인트라넷 거래처" in r))!.rows![0]!;
  it("계좌가 없거나 못 읽었으면 예전과 같다(칸·후보 없음)", () => {
    for (const a of [undefined, null, []]) {
      const d = buildOwn(caps(), "20261130", { minCash: null, fixes: emptyFixes(), accounts: a })!;
      expect(tradeRow(d)).not.toHaveProperty("후보(계좌 일치)");
      expect(d.fixOptions.tradeHints).toBeUndefined();
    }
  });
  it("점검 줄에 「후보(계좌 일치)」, 고르기 후보 맨 위에 [계좌 일치]. 자동으로 잇지는 않는다", () => {
    const d = buildOwn(caps(), "20261130", { minCash: null, fixes: emptyFixes(), accounts })!;
    expect(tradeRow(d)["후보(계좌 일치)"]).toBe("B (2) · KB국민은행 끝 4321 · 요청 상세 1건 중 1건 일치");
    expect(tradeRow(d)["상태"]).toBe("장부·자금계획에 없음");   // 잇지 않음
    expect(d.model.checks.some((c) => c.title === "직접 정한 것")).toBe(false);
    const h = d.fixOptions.tradeHints!["비 주식회사 지점"]!;
    expect(h.map((x) => [x.v, x.name, x.label])).toEqual([["2", "B", "[계좌 일치] B (2)"]]);
    expect(h[0]!.sub).toContain("요청 상세 1건 중 1건 일치(1번)");
    expect(JSON.stringify(d.model.checks)).not.toContain("000111");
    expect(JSON.stringify(d.fixOptions)).not.toContain("000111");
    // 맞는 계좌가 없으면 「없음」
    const n = buildOwn(caps(), "20261130", { minCash: null, fixes: emptyFixes(), accounts: [accounts[1]!] })!;
    expect(tradeRow(n)["후보(계좌 일치)"]).toBe("없음");
  });
});

describe("백업에 함께 담긴다", () => {
  it("직접 정한 것이 있으면 백업에 들어가고 그대로 읽힌다. 없으면 칸을 만들지 않는다", () => {
    const fixes = setFix(emptyFixes(), "seen", "stale:pay:9", { at });
    const b = makeBackup({ extension: {}, uploads: {}, now: new Date(at), checkFixes: fixes });
    expect(b.checkFixes).toEqual(fixes);
    const r = readBackup(JSON.stringify(b));
    expect(r.ok && readFixes(r.backup.checkFixes)).toEqual(fixes);
    expect(makeBackup({ extension: {}, uploads: {}, now: new Date(at), checkFixes: emptyFixes() }).checkFixes).toBeUndefined();
  });
});
