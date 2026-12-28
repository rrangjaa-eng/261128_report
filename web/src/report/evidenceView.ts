// 점검 [근거] 서랍의 HTML(2026-12-08 사용자: 점검은 전부 근거를 누르면 화면에서 보이게).
// 탭: 계산(판정·견준 것·숫자·쓴 자료) → 근거 표들 → 걸린 건. 계산은 다시 하지 않고 점검이 가진 근거만 그린다.
import { CHECK_STATE } from "../checkState";
import type { SecDef } from "../secTabs";
import type { Check } from "./model";
import { esc } from "./format";
import { say } from "../calc/how";
import { amt, cnt } from "../calc/money";

const cell = (v: unknown) => (typeof v === "number" ? `<td class="n">${amt(v)}</td>` : `<td title="${esc(String(v ?? ""))}">${esc(String(v ?? ""))}</td>`);
export const evidenceHead = (h: string) => `<th${h.endsWith("(원)") ? ` class="n"` : ""}>${esc(h)}</th>`;
export const evidenceTable = (heads: string[], rows: unknown[][]) =>
  `<div class="proof-ev"><table class="ev"><thead><tr>${heads.map(evidenceHead).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map(cell).join("")}</tr>`).join("")}</tbody></table></div>`;

/** 걸린 건(점검 rows)에서 화면용 칸만(_로 시작하는 처리용 칸은 뺌). */
export function hitTable(c: Check): { heads: string[]; rows: unknown[][] } | null {
  const rs = c.rows ?? [];
  if (!rs.length) return null;
  const heads: string[] = [];
  for (const r of rs) for (const k of Object.keys(r)) if (!k.startsWith("_") && !heads.includes(k)) heads.push(k);
  return { heads, rows: rs.map((r) => heads.map((h) => (r as Record<string, unknown>)[h] ?? "")) };
}

export function evidenceHtml(c: Check): { title: string; html: string; tabs: SecDef[] } {
  const ev = c.evidence ?? { facts: [], tables: [] };
  const facts: [string, string][] = [["판정", CHECK_STATE[c.status]], ...ev.facts, ["결과", c.detail]];
  const src = c.sources?.length ? `<h3 class="proof-h">쓴 자료</h3><ul class="ev-src">${c.sources.map((s) => `<li>${say(s)}</li>`).join("")}</ul>` : "";
  const parts = [`<div class="ev-sum"><dl class="proof-dl">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${say(v)}</dd>`).join("")}</dl>${src}</div>`];
  const tabs: SecDef[] = [{ title: "계산", start: ".ev-sum" }];
  ev.tables.forEach((t, i) => {
    parts.push(`<section class="look-sec ev-sec" data-i="${i}"><h3 class="proof-h">${esc(t.title)}${t.note ? ` <small>${esc(t.note)}</small>` : ""}</h3>${t.rows.length ? evidenceTable(t.heads, t.rows) : `<p class="meta">줄이 없습니다.</p>`}</section>`);
    tabs.push({ title: t.title, start: `.ev-sec[data-i="${i}"]` });
  });
  const hit = hitTable(c);
  if (hit) {
    parts.push(`<section class="look-sec ev-hit"><h3 class="proof-h">걸린 건 ${cnt(hit.rows.length)}건</h3>${evidenceTable(hit.heads, hit.rows)}</section>`);
    tabs.push({ title: `걸린 건 ${cnt(hit.rows.length)}`, start: ".ev-hit" });
  }
  return { title: `점검 근거 · ${c.label ?? c.title}`, html: parts.join(""), tabs };
}
