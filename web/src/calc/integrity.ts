// 모은 자료로 점검 4가지를 돌리고, 화면에 보일 것(어긋난 계정·부호 반대 비율·중복·못 읽은 줄)을 모은다. 브라우저 안 계산.
import { normalizeJournal } from "./journal";
import { normalizeOpening, accountBalances } from "./ledger";
import { kindOf, groupOf, accountNameChecks, openingKindChecks, type Kind, type NameCheck } from "./accounts";
import { linkStats, type LinkStat } from "./keys";
import { trialBalanceMatch, voucherBalanced, countMatch, freshness, type CheckResult } from "./checks";
import type { CheckInputs } from "./fromCaptures";

export interface MismatchRow {
  account: string; name: string; kind: Kind | null;
  computed: number; trial: number | null; diff: number | null;
  /** 차이가 우리가 읽은 초기이월 잔액의 2배 — 초기이월 부호를 뒤집으면 맞는 계정. */
  flip: boolean;
}
export interface IntegrityReport {
  checks: CheckResult[];
  mismatches: MismatchRow[];
  /** 어긋난 계정(차이를 아는 것) 중 부호를 뒤집으면 맞는 수와 그 종류. 어긋남이 없으면 null. */
  flip: { matched: number; of: number; kinds: Partial<Record<Kind, number>> } | null;
  duplicates: number;
  unreadable: { source: string; reason: string }[];
  meta: { asOf: string | null; asOfFrom: string; openingPart: string | null; journalLines: number };
  /** 자료 쌍마다 확실한 키(코드·번호)로 이어지는 비율. */
  links: LinkStat[];
  /** 계정코드 표(accounts.ts)와 이름이 엇갈리는 계정 — 계산은 코드대로 하므로 표를 고칠지 보라는 것. */
  nameChecks: NameCheck[];
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

// 같은 읽은 자료·같은 날이면 한 번만(2026-12-04 되풀이 계산 고침: 살펴보기와 본인 확인표가 따로 세던 것).
const integrityMemo = new WeakMap<object, Map<string, IntegrityReport>>();
export function runIntegrity(inp: CheckInputs, today: string): IntegrityReport {
  let byDay = integrityMemo.get(inp);
  if (!byDay) integrityMemo.set(inp, (byDay = new Map()));
  let r = byDay.get(today);
  if (!r) byDay.set(today, (r = integrityOnce(inp, today)));
  return r;
}
function integrityOnce(inp: CheckInputs, today: string): IntegrityReport {
  const j = normalizeJournal(inp.journalRows);
  const o = inp.opening ? normalizeOpening(inp.opening.rows) : null;

  let trialCheck: CheckResult;
  if (inp.trial && !inp.trial.asOf) {
    trialCheck = { id: "trial-balance", status: "unknown", title: "시산표와 계정 잔액", detail: "시산표 기준일을 알 수 없어 맞춰 볼 수 없습니다.", evidence: { facts: [["시산표 기준일", "모름"], ["받은 시산표 행", `${inp.trial.rows.length.toLocaleString("ko-KR")}행`]], tables: [] } };
  } else {
    trialCheck = trialBalanceMatch(o?.entries ?? null, j.lines, inp.trial?.rows ?? null, inp.trial?.asOf ?? "");
  }

  // 계정 이름: 시산표 → 분개장 → 초기이월 순으로 먼저 나온 것.
  const names = new Map<string, string>();
  const name = (code: string, n: unknown) => { const s = str(n); if (s && !names.has(code)) names.set(code, s); };
  for (const r of inp.trial?.rows ?? []) name(str(r.cd_acctit), str(r.nm_acctit) || r.nm_acctitpr);
  for (const l of j.lines) name(l.account, l.accountName);
  for (const e of o?.entries ?? []) name(e.account, e.name);

  // 대사는 앞 세 자리 묶음(상위 코드)으로 하므로 초기이월도 묶어서 본다.
  const openBal = new Map<string, number>();
  for (const [code, b] of accountBalances(o?.entries ?? [], [])) {
    const k = `${groupOf(code) ?? code}00`;
    openBal.set(k, (openBal.get(k) ?? 0) + b.opening);
  }
  const mismatches: MismatchRow[] = (trialCheck.rows ?? []).map((r) => {
    const account = String(r.account), diff = r.diff as number | null;
    const op = openBal.get(account) ?? 0;
    return {
      account, name: names.get(account) ?? "", kind: kindOf(account),
      computed: r.computed as number, trial: r.trial as number | null, diff,
      flip: diff !== null && op !== 0 && Math.abs(diff - 2 * op) < 1e-6,
    };
  }).sort((a, b) => (b.diff === null ? -1 : Math.abs(b.diff)) - (a.diff === null ? -1 : Math.abs(a.diff)));

  const known = mismatches.filter((m) => m.diff !== null);
  let flip: IntegrityReport["flip"] = null;
  if (known.length) {
    const kinds: Partial<Record<Kind, number>> = {};
    for (const m of known) if (m.flip && m.kind) kinds[m.kind] = (kinds[m.kind] ?? 0) + 1;
    flip = { matched: known.filter((m) => m.flip).length, of: known.length, kinds };
  }

  // 받은 줄 수: 자료마다 비교해 하나라도 모자라면 어긋남, 하나라도 모르면 확인 못 함.
  const per = inp.counts.map((c) => ({ c, r: countMatch(c.received, c.reported) }));
  let status: CheckResult["status"] = !per.length ? "unknown" : per.some((x) => x.r.status === "fail") ? "fail" : per.some((x) => x.r.status === "unknown") ? "unknown" : "ok";
  let detail = per.length
    ? per.map(({ c }) => `${c.label.replace(/^위하고 /, "")} ${c.received.toLocaleString("ko-KR")}행${c.reported === null ? "(전체 건수 미확인)" : c.reported === c.received ? "" : ` / 전체 ${c.reported.toLocaleString("ko-KR")}건`}`).join(" · ")
    : "수집 자료가 없습니다.";
  // 위하고는 전체 건수를 알려 주지 않는다. 그래도 시산표와 모든 계정이 맞고 못 읽은 줄이 없으면
  // 빠진 전표가 있을 수 없으므로(빠지면 그 계정 잔액이 시산표와 달라진다) 시산표로 확인한 것으로 본다.
  const noUnreadable = !j.unreadable.length && !(o?.unreadable.length);
  if (status === "unknown" && per.length && trialCheck.status === "ok" && noUnreadable) {
    status = "ok";
    detail = `${per.map(({ c }) => `${c.label.replace(/^위하고 /, "")} ${c.received.toLocaleString("ko-KR")}줄`).join(" · ")}. 위하고가 전체 건수를 알려 주지 않아, 대신 시산표와 모든 계정이 맞는 것으로 확인했습니다(전표가 빠졌다면 그 계정 잔액이 달라집니다).`;
  }
  const countCheck: CheckResult = { id: "count-match", status, title: "수집 행 수", detail, evidence: {
    facts: [["견준 것", "자료마다 받은 행 수 = 원본이 알려 준 전체 건수"], ["시산표 대사", trialCheck.status === "ok" ? "모든 계정 같음(전체 건수를 몰라도 빠진 전표가 없다는 근거)" : "맞지 않거나 모름"], ["못 읽은 행", noUnreadable ? "없음" : "있음"]],
    tables: [{ title: `자료 ${per.length}개`, heads: ["자료", "받은 행", "원본 전체", "판정"], rows: per.map(({ c, r }) => [c.label, c.received.toLocaleString("ko-KR"), c.reported === null || c.reported === undefined ? "알려 주지 않음" : c.reported.toLocaleString("ko-KR"), r.status === "ok" ? "같음" : r.status === "fail" ? "모자람" : "비교 못 함"]) }],
  } };

  return {
    checks: [trialCheck, voucherBalanced(j.lines), countCheck, freshness(j.lines, today)],
    mismatches, flip, duplicates: j.duplicates,
    unreadable: [
      ...j.unreadable.map((u) => ({ source: "분개장", reason: u.reason })),
      ...(o?.unreadable ?? []).map((u) => ({ source: "초기이월", reason: u.reason })),
    ],
    meta: { asOf: inp.trial?.asOf ?? null, asOfFrom: inp.trial?.asOfFrom ?? "", openingPart: inp.opening?.part ?? null, journalLines: j.lines.length },
    links: linkStats({
      journal: j.lines, planRows: inp.planRows ?? [], loanRows: inp.loanRows ?? [], openingRows: inp.openingAllRows ?? [],
      projectRows: inp.projectRows ?? [], paymentRows: inp.paymentRows ?? [], oldProjectRows: inp.oldProjectRows ?? null, prevJournalRows: inp.prevJournalRows ?? null,
    }),
    nameChecks: [...openingKindChecks(o?.entries ?? []), ...accountNameChecks([...names].map(([code, name]) => ({ code, name })))],
  };
}
