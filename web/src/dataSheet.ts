// 자료 › 수집 자료: 표 한 장(사용자 승인 목업 2026-12-25). 함께 받는 자료 12줄을 받는 주기로 묶고,
// 줄마다 마지막 받은 때 · 다음 받을 날 · 쓰는 보고 · 맞춰 본 결과. 받을 때가 됐거나 맞지 않는 줄만 노랑.
// 새 셈·새 판단 없음: 받을 때는 collectPlan.ts, 맞춰 본 결과는 점검(본인 확인표 model.checks)과 카드 확정 대기를 그 자료의 줄에 붙인 것.
import { say, linesOf } from "./calc/how";
import { collectPlan, ONCE_A_DAY, bundleGroups, bundleSteps, dueSteps, nameOf, useText, BUNDLES, type CollectPlanRow, type Every } from "./collectPlan";
import { groupMiss, type LastTries, type Miss } from "./collectRun";
import { failedChecks, insideOf, openFails } from "./calc/advice";
import { cnt } from "./calc/money";
import { CHECK_STATE } from "./checkState";
import { josa } from "./calc/str";
import { mdKo, seoulIso } from "./calc/util";
import { AUTO_DONE, WATCHING } from "./report/checkActs";
import { groupOf } from "./report/checkEvidence";
import { chkRef, esc } from "./report/format";
import type { Check } from "./report/model";
import { ftAttrs, ftSort, ftWrap, type FtNote } from "./report/filterTable";
import { caret, ghName, pair, sheetBox, sub } from "./report/sheet";
import type { Summary } from "./profile";
import { ALL_SOURCES, renderOverview, when, type AutoState } from "./view";

export interface DataInput {
  summaries: Summary[];
  /** 본인 확인표 점검. 비면 아직 맞춰 보지 못한 것(계산 중·계산 실패·장부 없음). */
  checks: readonly Check[];
  /** 장부에 아직 없는 카드 건수. null = 카드 자료가 없어 견주지 못함. */
  cards: number | null;
  now?: number;
  /** 단계마다 마지막으로 받아 본 결과(확장 기록). 못 받은 것이 있으면 그 줄에 적는다. */
  last?: LastTries;
  /** 매시간 자동 수집(확장 기록). 옛 확장은 주지 않아 줄이 없다. */
  auto?: AutoState;
  /** 자료별 한 줄(엑셀 분개장을 계산에 쓴 달 등). */
  notes?: Record<string, string>;
}

const COLS = 6;
/** 표의 묶음(순서|이름): 받는 주기 넷, 그 밖 둘. */
const MANY = "4|여러 자료 함께", UPS = "5|직접 올린 자료";
const WHEN: Record<Every, string> = { day: "매일", week: "매주", month: "매달", year: "해마다" };
const EVERY = Object.keys(WHEN) as Every[], group = (e: Every) => `${EVERY.indexOf(e)}|${WHEN[e]}`;
/** 「위하고 자금계획」 → 자금계획 · 위하고 */
const td = (l: string, html: string) => `<td class="d" data-l="${l}">${html}</td>`;
const names = (xs: readonly Check[]) => xs.slice(0, 2).map((c) => c.label ?? c.title).join(", ") + (xs.length > 2 ? ` 외 ${cnt(xs.length - 2)}개` : "");
const of = (xs: readonly Check[], s: Check["status"]) => xs.filter((c) => c.status === s);

/** 맞춰 본 결과 한 칸. need = 노란 줄로 둘 것. any = 점검을 한 번이라도 했는지. cards 는 신용카드 줄만(null = 견주지 못함). */
function result(xs: readonly Check[], any: boolean, cards?: number | null): { need: boolean; html: string } {
  const bad = openFails(xs), dunno = of(xs, "unknown");
  const facts = [bad.length ? `불일치 ${cnt(bad.length)}개: ${names(bad)}` : "", cards ? `카드 ${cnt(cards)}건이 아직 장부에 없습니다.` : ""].filter(Boolean);
  const rest = dunno.length ? `미확인 점검 ${cnt(dunno.length)}개` : "";
  if (facts.length) return { need: true, html: facts.map((x) => `<b>${esc(x)}</b>`).join(" ") + (rest ? ` ${rest}` : "") };
  if (rest || !any) return { need: false, html: rest };
  const none = cards === undefined ? "맞춰 보는 점검 없음" : "장부와 견주지 못함";
  return { need: false, html: xs.length ? "모두 맞음" : cards === 0 ? "장부에 없는 카드 없음" : `<span class="meta">${none}</span>` };
}

const MISS: Record<string, string> = { "못 함": "받지 못함", "일부 못 함": "일부만 받음" };
/** 마지막에 못 받은 것 한 줄: 「12월 8일 09:40에 받지 못함」. 하나라도 통째로 못 받았으면 그 말로, 때는 가장 늦은 것. */
const missLine = (xs: readonly Miss[]) => (xs.length ? `<b>${esc(when(xs.map((x) => x.at).sort().at(-1)!))}에 ${MISS[xs.some((x) => x.state === "못 함") ? "못 함" : "일부 못 함"]}</b><br>` : "");
/** 확인한 날과 첫 자료(작년 분개장)를 받은 날이 다르면 그 날도 적는다: 시산표가 그대로면 분개장은 다시 받지 않는다. */
const olderFirst = (r: CollectPlanRow, first: string | undefined) => (r.by === "newest" && first && r.last && seoulIso(Date.parse(first)) !== seoulIso(Date.parse(r.last)) ? sub(`분개장은 ${mdKo(seoulIso(Date.parse(first)))} 것`) : "");

const yearNames = (sources: readonly string[]) => sources.filter((k) => ONCE_A_DAY.has(k)).map((k) => (k.endsWith("_prev") ? "작년" : "내년")).join("·");
/** 하루 한 번만 받는 작년·내년 목록을 받은 날이 줄에 적은 날보다 앞이면 그 날도 결과 칸에 적는다(왜 받을 때인지 보이게). 받은 날이 서로 다르면 날마다 한 줄. 같은 날이면 펼친 「받은 기록」에만. */
function onceOlder(r: CollectPlanRow, at: (source: string) => string | undefined): string {
  const day = (iso: string) => seoulIso(Date.parse(iso));
  const old = r.last ? r.sources.filter((k) => ONCE_A_DAY.has(k) && at(k) && day(at(k)!) < day(r.last)) : [];
  const days = [...new Set(old.map((k) => day(at(k)!)))].sort();
  return days.map((d) => `${yearNames(old.filter((k) => day(at(k)!) === d))} 목록은 ${mdKo(d)} 것입니다.<br>`).join("");
}

/** 펼친 칸: 맞춰 본 것(누르면 그 점검) · 받은 기록. */
function detail(xs: readonly Check[], cards: number, got: readonly { label: string; s?: Summary }[], note: string, miss: readonly Miss[] = []): string {
  const order = { fail: 0, unknown: 1, ok: 2 }, failed = failedChecks(xs);
  const checks = [...xs].sort((a, b) => order[a.status] - order[b.status]).map((c) => { const inside = insideOf(c, failed); return `<tr><td><a href="#own/${chkRef(c.title)}">${esc(c.label ?? c.title)}</a></td><td>${inside ? `「${esc(inside)}」에 포함` : c.status === "fail" ? `<b>${CHECK_STATE.fail}</b>` : CHECK_STATE[c.status]}</td></tr>`; });
  if (cards) checks.unshift(`<tr><td><a href="#own/cardwait">장부에 아직 없는 카드</a></td><td><b>${cnt(cards)}건</b></td></tr>`);
  const left = checks.length ? `<div><h3>맞춰 본 것</h3><table><thead><tr><th>점검</th><th>결과</th></tr></thead><tbody>${checks.join("")}</tbody></table></div>` : "";
  const right = got.length ? `<div><h3>받은 기록</h3><table><thead><tr><th>자료</th><th>받은 때</th><th>기간</th><th class="n">줄 수</th></tr></thead><tbody>${got.map(({ label, s }) =>
    `<tr><td>${esc(label)}</td><td>${s ? esc(when(s.updatedAt)) : "아직 없음"}</td><td>${s?.dateRange ? `${esc(s.dateRange.from)} ~ ${esc(s.dateRange.to)}` : "—"}</td><td class="n">${s ? cnt(s.rows) : "—"}</td></tr>`).join("")}</tbody></table>${note ? `<p class="meta">${say(note)}</p>` : ""}</div>` : "";
  const why = miss.length ? `<h3>받지 못한 까닭</h3><table class="miss-t"><thead><tr><th>단계</th><th>때</th><th>결과</th><th>까닭</th></tr></thead><tbody>${miss.map((m) => `<tr><td>${esc(m.label || "이 자료")}</td><td>${esc(when(m.at))}</td><td>${MISS[m.state] ?? esc(m.state)}</td><td>${esc(m.note)}</td></tr>`).join("")}</tbody></table>` : "";
  return why + (left && right ? `<div class="cs-two">${left}${right}</div>` : left || right);
}

/** 머리 한 줄: 주간 보고에 쓸 자료부터, 그 밖에 받을 것, 맞춰 본 결과. */
function lead(due: readonly CollectPlanRow[], checks: readonly Check[], cards: number | null): { title: string; text: string } {
  const week = due.filter((r) => r.use.includes("week")), rest = due.filter((r) => !r.use.includes("week"));
  const bad = openFails(checks).length, dunno = of(checks, "unknown").length;
  const found = [bad ? `불일치 점검 ${cnt(bad)}개` : "", dunno ? `미확인 점검 ${cnt(dunno)}개` : "", cards ? `장부에 없는 카드 ${cnt(cards)}건` : ""].filter(Boolean);
  return {
    title: week.length ? `주간 보고에 쓸 자료 ${cnt(week.length)}가지를 받을 때입니다` : "주간 보고에 쓸 자료는 모두 받았습니다",
    text: linesOf(rest.length ? `그 밖에 ${rest.map((r) => nameOf(r.label)[0]).join(", ")}${josa(nameOf(rest.at(-1)!.label)[0], "을", "를")} 받을 때입니다.` : "",
      found.length ? `${found.join(", ")}${josa(found.at(-1)!, "이", "가")} 남아 있습니다.` : checks.length ? "받은 자료가 모두 서로 맞습니다." : "받은 자료끼리 아직 맞춰 보지 못했습니다."),
  };
}

export function renderData({ summaries, checks, cards, now = Date.now(), notes = {}, last, auto }: DataInput): string {
  const by = new Map(summaries.map((x) => [x.source, x])), any = checks.length > 0;
  const plan = collectPlan(Object.fromEntries(summaries.map((x) => [x.source, x.updatedAt])), new Date(now)), due = plan.filter((r) => r.due);
  const at = new Map<string | null, Check[]>();
  for (const c of checks) if (!c.title.startsWith(AUTO_DONE) && !c.title.startsWith(WATCHING)) { const k = groupOf(c.title); at.set(k, [...(at.get(k) ?? []), c]); }

  const row = (r: CollectPlanRow): string => {
    const [name, from] = nameOf(r.label), xs = at.get(r.key) ?? [], card = r.key === "card" ? cards : undefined, res = result(xs, any, card), miss = groupMiss(r.steps, last, r.oldest);
    const got = [...r.sources.map((k) => ({ label: ALL_SOURCES[k]!, s: by.get(k) })), ...(r.moved ?? []).filter((k) => by.has(k)).map((k) => ({ label: ALL_SOURCES[k]!, s: by.get(k) }))];
    return pair(r.key, `<td>${caret(esc(name), r.key)}${sub(from)}</td>${td("마지막 받은 때", r.last ? esc(when(r.last)) + olderFirst(r, by.get(r.sources[0]!)?.updatedAt) : "아직 없음")}${td("다음 받을 날", r.due ? "<b>받을 때</b>" : esc(mdKo(r.next)))}${td("쓰는 보고", useText(r))}<td class="wy">${missLine(miss)}${onceOlder(r, (k) => by.get(k)?.updatedAt)}${res.html}</td><td class="act"><button type="button" class="btn sm${r.due ? " pri" : ""}" data-collect-steps="${r.steps.join(",")}">받기</button></td>`,
      COLS, detail(xs, card ?? 0, got, linesOf(r.sub ? `${r.sub}.` : "", `받는 주기(추천) ${r.everyLabel}.`, auto && r.every === "day" && yearNames(r.sources) ? `자동 수집은 ${yearNames(r.sources)} 목록을 하루 한 번만 받습니다.` : ""), miss),
      ftAttrs({ q: [name, from, ...got.map((g) => g.label)].join(" "), s: { name, last: r.last ?? null, next: r.next }, by: { every: group(r.every) } }), `kid${r.due || miss.length || res.need ? " nd" : ""}`);
  };
  const bundle = (every: Every) => { const b = BUNDLES.find((x) => x.every === every); if (!b) return "";
    const gs = bundleGroups(b.every);
    return `<button type="button" class="btn sm" data-collect-bundle="${b.every}" data-collect-steps="${bundleSteps(b.every).join(",")}" title="${esc(gs.map((g) => nameOf(g.label)[0]).join(", "))}">${b.label}(${gs.length})</button>`; };
  const notesBy: Record<string, FtNote> = Object.fromEntries(EVERY.map((e) => [group(e), { act: bundle(e), html: e === "year" ? "매달 묶음에 들지 않습니다. 받을 때가 되면 「받을 때 된 것 받기」나 줄의 「받기」로 받습니다." : "" }]));
  const body = EVERY.flatMap((e) => plan.filter((r) => r.every === e).map(row)).join("");
  // 묶음 밖 맨 윗줄: 찾거나 정렬해도 제자리에 있다.
  const fixed = (label: string, act: string, note: string) => `<tr class="sum"><td>${label}</td><td colspan="${COLS - 2}" class="d">${note}</td><td class="act">${act}</td></tr>`;
  const hourly = !auto ? "" : fixed("자동 수집", `<button type="button" class="btn sm" data-auto="${auto.on ? "off" : "on"}">${auto.on ? "끄기" : "켜기"}</button>`,
    !auto.on ? "꺼져 있습니다. 받기를 누를 때만 받습니다."
      : !auto.ready ? "「자료 수집」을 한 번 누르면 시작합니다."
      : ["매일 9시부터 19시까지 매시간", auto.last && `마지막 ${esc(when(auto.last))}`, auto.next && `다음 ${esc(when(auto.next))}`].filter(Boolean).join(" · "));
  // 자료 하나로 가를 수 없는 점검: 남은 것이 있을 때만 한 줄.
  const many = at.get(null) ?? [], mr = result(many, true);
  const manyRow = many.some((c) => c.status !== "ok") ? pair("many", `<td>${caret("자료를 합쳐 본 점검", "many")}</td><td class="d"></td><td class="d"></td><td class="d"></td><td class="wy">${mr.html}</td><td class="act"></td>`, COLS, detail(many, 0, [], ""), ftAttrs({ q: "자료를 합쳐 본 점검", s: { name: "자료를 합쳐 본 점검" }, by: { every: MANY } }), `kid${mr.need ? " nd" : ""}`) : "";
  // 확장 밖 자료(엑셀로 올린 것 등): 받기 없이 올린 때와 줄 수.
  const ups = summaries.filter((x) => !Object.hasOwn(ALL_SOURCES, x.source)).map((x) =>
    `<tr class="kid" data-up="${esc(x.source)}"${ftAttrs({ q: x.label, s: { name: x.label, last: x.updatedAt }, by: { every: UPS } })}><td>${esc(x.label)}</td>${td("올린 때", esc(when(x.updatedAt)))}<td class="d"></td><td class="d"></td><td class="wy">${cnt(x.rows)}줄${notes[x.source] ? ` · ${esc(notes[x.source]!)}` : ""}</td><td class="act"></td></tr>`);
  const table = ftWrap("data", { find: "자료 이름", ph: "자료 이름 찾기", by: { options: [{ k: "every", label: "받는 주기" }], shut: [], notes: notesBy, head: `<tr class="ft-gh sum">${ghName("가지")}<td colspan="${COLS - 2}" class="d" data-ft-note></td><td class="act" data-ft-act></td></tr>` } },
    `<table class="csh csh-c"><thead><tr><th>${ftSort("자료", "name", 1)}</th><th>${ftSort("마지막 받은 때", "last")}</th><th>${ftSort("다음 받을 날", "next", 1)}</th><th>쓰는 보고</th><th class="wy">맞춰 본 결과</th><th class="act">받기</th></tr></thead><tbody>${hourly}${body}${manyRow}${ups.join("")}</tbody></table>`);
  const l = lead(due, checks, cards);
  return sheetBox("data-sheet", [
    { k: "got", name: "받은 자료", title: l.title, lead: l.text, html: table },
    { k: "cols", name: "자료별 항목", title: "자료별 항목", lead: "항목 이름·종류·채움 비율입니다. 값은 보이지 않습니다.", html: renderOverview(summaries) },
  ], due.length ? `<button type="button" class="btn pri" data-collect-due="${dueSteps(plan).join(",")}">받을 때 된 것 받기(${due.length})</button>` : "", "");
}
