// 결산 자체 점검: 회사 숫자를 밖으로 보내지 않고, 화면에서 결산 숫자가 스스로 맞는지 본다.
// ① 대차: 자산 = 부채 + 자본 + 올해 이익(결산 전이라 이익이 아직 자본에 안 들어감)
// ② 시산표 손익: 시산표 기준일로 다시 센 손익 묶음 = 시산표의 같은 묶음 합
// ③ 묶음을 모르는 계정이 없을 것
import type { JournalLine } from "../calc/journal";
import type { OpeningEntry } from "../calc/ledger";
import { readPair } from "../calc/money";
import { debitNormal, groupOf, type Group } from "./classify";
import { statementsFrom, type Statements } from "./statements";

export interface SelfCheck { id: "balance" | "trial-pl" | "unknown"; status: "ok" | "fail" | "unknown"; title: string; detail: string }
type TrialRow = Record<string, unknown>;

const TOL = 0.5; // 원 단위 반올림 차이만 허용
const won = (n: number) => `${(Math.round(n) || 0).toLocaleString("ko-KR")}원`;
const iso = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
const PL: { g: Group; key: keyof Statements }[] = [
  { g: "매출", key: "revenue" }, { g: "원가", key: "cogs" }, { g: "판관비", key: "sga" },
  { g: "영업외수익", key: "nonOpIn" }, { g: "영업외비용", key: "nonOpOut" }, { g: "법인세", key: "taxBooked" },
];

export function closingSelfCheck(
  st: Statements, opening: OpeningEntry[], lines: JournalLine[],
  trial: { rows: TrialRow[]; asOf: string | null } | null,
): SelfCheck[] {
  return [balanceCheck(st), trialPlCheck(st, opening, lines, trial), unknownCheck(st)];
}

function balanceCheck(st: Statements): SelfCheck {
  const title = "대차 일치";
  const sum = (gs: Group[]) => [...st.balances.values()].filter((b) => gs.includes(b.group)).reduce((n, b) => n + b.balance, 0);
  const assets = sum(["유동자산", "비유동자산"]), liab = sum(["유동부채", "비유동부채"]), capital = sum(["자본"]);
  const profit = sum(["매출", "영업외수익"]) - sum(["원가", "판관비", "영업외비용", "법인세"]);
  const diff = assets - liab - capital - profit;
  if (Math.abs(diff) <= TOL) return { id: "balance", status: "ok", title, detail: `${iso(st.asOf)} 기준 자산 = 부채 + 자본 + 올해 이익` };
  return { id: "balance", status: "fail", title, detail: `${iso(st.asOf)} 기준 자산이 부채 + 자본 + 올해 이익보다 ${won(Math.abs(diff))} ${diff > 0 ? "많음" : "적음"}` };
}

function trialPlCheck(
  st: Statements, opening: OpeningEntry[], lines: JournalLine[], trial: { rows: TrialRow[]; asOf: string | null } | null,
): SelfCheck {
  const id = "trial-pl", title = "시산표와 손익";
  if (!trial || !trial.asOf) return { id, status: "unknown", title, detail: "시산표 자료나 기준일이 없어 맞춰 볼 수 없음" };
  if (Number(trial.asOf.slice(0, 4)) !== st.year) return { id, status: "unknown", title, detail: `시산표가 ${trial.asOf.slice(0, 4)}년 자료라 올해 손익과 맞춰 볼 수 없음` };
  const s2 = statementsFrom(opening, lines, trial.asOf);
  const t = new Map<Group, number>(), unread = new Set<Group>();
  for (const r of trial.rows) {
    const code = String(r.cd_acctit ?? "").trim();
    if (!/^\d{5}$/.test(code)) continue;
    const g = groupOf(code);
    if (!g || !PL.some((p) => p.g === g)) continue;
    const p = readPair(r.llp, r.rrp);
    if ("error" in p) { unread.add(g); continue; }
    t.set(g, (t.get(g) ?? 0) + (debitNormal(g) ? p.debit - p.credit : p.credit - p.debit));
  }
  const at = iso(trial.asOf);
  if (!t.size && !unread.size) return { id, status: "unknown", title, detail: `${at} 시산표에 손익 계정 행이 없어 맞춰 볼 수 없음` };
  const diffs = PL.map(({ g, key }) => ({ g, diff: (s2[key] as number) - (t.get(g) ?? 0) })).filter((x) => Math.abs(x.diff) > TOL);
  const bad = diffs.filter((x) => !unread.has(x.g));
  const list = (xs: typeof diffs) => xs.map((b) => `${b.g} ${won(b.diff)}`).join(", ");
  if (bad.length) {
    // 분개장 마지막 전표가 시산표 기준일보다 앞 달이면 차이가 장부 잘못인지 덜 모은 탓인지 알 수 없다.
    // (같은 달 안에서는 전표 없는 날이 흔하므로 달 단위로만 본다.)
    const last = lines.reduce((a, l) => (l.date > a ? l.date : a), "");
    if (last.slice(0, 6) < trial.asOf.slice(0, 6)) return { id, status: "unknown", title, detail: `${at} 시산표와 다름(${list(bad)}) — 분개장은 ${last ? iso(last) : "없음"}까지라 덜 모였을 수 있음` };
    return { id, status: "fail", title, detail: `${at} 기준 시산표와 다름: ${list(bad)}` };
  }
  if (unread.size) return { id, status: "unknown", title, detail: `${at} 시산표 금액을 읽지 못한 묶음이 있어 판단할 수 없음: ${[...unread].join(", ")}` };
  return { id, status: "ok", title, detail: `${at} 기준 손익 여섯 묶음이 시산표와 같음` };
}

function unknownCheck(st: Statements): SelfCheck {
  const title = "모르는 계정";
  if (!st.unknownAccounts.length) return { id: "unknown", status: "ok", title, detail: "모든 계정을 묶음에 반영" };
  return { id: "unknown", status: "fail", title, detail: `묶음을 모르는 계정 ${st.unknownAccounts.length}개는 결산 숫자에서 빠짐: ${st.unknownAccounts.slice(0, 5).join(", ")}${st.unknownAccounts.length > 5 ? ` 외 ${st.unknownAccounts.length - 5}개` : ""}` };
}
