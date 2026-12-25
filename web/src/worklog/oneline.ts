// 한 줄 적기(사용자 2026-12-25 「기재해야 할 항목이 너무 많아」): 적은 한 줄에서 기한과 프로젝트를 읽어 칸을 대신 채운다.
// 틀리게 읽느니 읽지 않는다: 기한은 「까지」가 붙은 말만, 프로젝트는 이름이 그대로 들어 있고 하나로 정해질 때만.
import { isoAddDays, weekdayOf } from "../calc/util";
import type { PickProject } from "./projpick";
import { dueOf } from "./uiParts";

export interface Line { text: string; due?: string; project?: string }

const DAYS = "일월화수목금토";
const DUE = /(?:^|\s)(오늘|내일|모레|이번\s?주|다음\s?주|(?:(이번|다음)\s?주\s?)?([일월화수목금토])요일|(?:(\d{4})[-.년]\s?)?(\d{1,2})(?:월\s?|[-/.])(\d{1,2})일?)\s?까지(?=\s|$)/;

const real = (y: number, m: number, d: number): string | null => {
  const x = new Date(Date.UTC(y, m - 1, d));
  return x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : null;
};

function dueFrom(m: RegExpExecArray, today: string): string | null {
  const word = m[1].replace(/\s/g, "");
  if (word === "오늘") return today;
  if (word === "내일") return dueOf("1", today);
  if (word === "모레") return isoAddDays(today, 2);
  if (word === "이번주") return dueOf("week", today);
  if (word === "다음주") return dueOf("next", today);
  if (m[3]) {
    const now = weekdayOf(today) || 7, want = DAYS.indexOf(m[3]) || 7;   // 1=월 … 7=일
    if (m[2]) return isoAddDays(today, want - now + (m[2] === "다음" ? 7 : 0));
    return isoAddDays(today, (want - now + 7) % 7);   // 주를 안 적으면 다가오는 그 요일
  }
  const mon = +m[5], day = +m[6];
  if (m[4]) return real(+m[4], mon, day);
  const y = +today.slice(0, 4), d = real(y, mon, day);
  return d && d >= today ? d : real(y + 1, mon, day);   // 해를 안 적었고 이미 지난 날이면 다음 해
}

const flat = (s: string) => s.toLowerCase().replace(/\s+/g, "");
function projectIn(text: string, ps: readonly PickProject[]): string | undefined {
  const no = /(?:^|\s)#(\S+)/.exec(text)?.[1];
  if (no && ps.some((p) => p.id === no)) return no;
  const hay = flat(text);
  const hit = ps.filter((p) => flat(p.name).length >= 2 && hay.includes(flat(p.name)));
  const long = Math.max(0, ...hit.map((p) => flat(p.name).length));
  const best = hit.filter((p) => flat(p.name).length === long);
  return best.length === 1 ? best[0].id : undefined;
}

export function readLine(raw: string, today: string, projects: readonly PickProject[]): Line {
  const text = raw.trim(), m = DUE.exec(text);
  const due = m && dueFrom(m, today), project = projectIn(text, projects);
  const rest = due ? (text.slice(0, m!.index) + " " + text.slice(m!.index + m![0].length)).replace(/\s+/g, " ").trim() : text;
  return { text: rest || text, ...(due && rest ? { due } : {}), ...(project ? { project } : {}) };
}
