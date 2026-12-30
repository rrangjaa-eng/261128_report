// 실제 자료 대조 검사(2026-12-04). 백업 파일(버킷 latest.json)로 모든 화면과 표 × 규칙 점검을 만들고,
// 고치기 전·후를 견준다. 숫자·화면 글자가 하나라도 바뀌면 다른 곳으로 알려 준다. 실행은 scripts/real-check.mjs.
import { auditAll, type AuditRow } from "./selfaudit";
import { mergeCaptures, type Captures } from "../localstore";
import { readFixes } from "../calc/fixes";
import { migratePayFixes } from "../calc/payreq";
import { yearListRows } from "../calc/yearLists";
import { yearView } from "../calc/yearview";

export interface Snapshot { pages: Record<string, string>; audit: Record<string, string> }
export interface Diff { kind: "화면" | "점검"; key: string; before: string | undefined; after: string | undefined }

interface Backup { extension?: unknown; uploads?: unknown; checkFixes?: unknown; settings?: Record<string, unknown> }

/** 백업 파일 → 화면(HTML)과 점검 결과. 사이트처럼 본인이 정한 값(checkFixes·settings)을 넣어 만든다. 자료가 없으면 null. */
export function snapshot(backup: unknown, T: string): Snapshot | null {
  const b = (backup ?? {}) as Backup, set = b.settings ?? {};
  // 사이트와 같게 해별로 가른 자료로 센다(calc/yearview.ts).
  const all = yearView(mergeCaptures((b.extension ?? {}) as Captures, (b.uploads ?? {}) as Captures), T).captures;
  const pages: Record<string, string> = {};
  const rows = auditAll(all, T, {
    // 사이트처럼 번호로 저장된 예전 값은 요청 고유번호 열쇠로 옮겨 쓴다(ownPage movePayKeys).
    fixes: migratePayFixes(readFixes(b.checkFixes), yearListRows(all, "payment").rows).fixes,
    minCash: typeof set.minCash === "number" ? set.minCash : null,
    targets: ((set.teamTargets as Record<string, Record<string, number>> | undefined) ?? {})[T.slice(0, 4)],
    targetsByYear: (set.teamTargets as Record<string, Record<string, number>> | undefined) ?? {},
    loanDue: set.loanDue, loanState: set.loanDueState, manualOut: set.manualOut,
    closingAnswers: set["closing-answers"], extras: set.reportExtras,
    pagesOut: pages,
  });
  if (!rows) return null;
  return { pages, audit: keyRows(rows) };
}

/** 점검 줄 → 이름별 결과. 같은 이름이 또 나오면 「 #2」처럼 번호를 붙여 앞 줄을 덮지 않게 한다. */
export function keyRows(rows: AuditRow[]): Record<string, string> {
  const out: Record<string, string> = {}, seen: Record<string, number> = {};
  for (const r of rows) {
    const k = `${r.table} / ${r.rule}`, n = (seen[k] = (seen[k] ?? 0) + 1);
    out[n === 1 ? k : `${k} #${n}`] = `${r.status}|${r.detail}`;
  }
  return out;
}

/** 화면에 찍을 이름. 괄호 안(거래처·항목 이름)과 팀 이름은 가린다. */
export function safeLabel(d: Diff): string {
  const key = d.key.replace(/\([^)]*\)/g, "(…)").replace(/팀-.*?(?= \/|$)/g, "팀-…");
  return `[${d.kind}] ${key}${d.before === undefined ? " (새로 생김)" : d.after === undefined ? " (없어짐)" : ""}`;
}

/** 두 결과에서 다른 곳(화면 먼저, 이름 순). */
export function compare(a: Snapshot, b: Snapshot): Diff[] {
  const diff = (kind: Diff["kind"], x: Record<string, string>, y: Record<string, string>) =>
    [...new Set([...Object.keys(x), ...Object.keys(y)])].sort().filter((k) => x[k] !== y[k]).map((key) => ({ kind, key, before: x[key], after: y[key] }));
  return [...diff("화면", a.pages, b.pages), ...diff("점검", a.audit, b.audit)];
}
