// 프로젝트 진행 단계·멈춘 곳(제안 14). 자료로 확인되는 단계만 보인다.
//   업무 흐름: 견적(인트라넷) → 비용(지급요청·매입 세금계산서 = 장부 원가) → 매출 세금계산서(장부 매출) → 보통 60일 뒤 입금.
//   프로젝트는 코드로만 묶는다: 장부 = 분개장 nm_project 두 번째 [코드](journal.ts projectCode),
//   지급요청 = pro_num 프로젝트의 [코드], 없으면 행사명 [코드](payments.ts payProject). 이름·금액으로 잇지 않는다.
//
// 「입금 완료」 단계는 만들지 않는다: 입금은 외상매출금(108) 대변 줄인데, 이 저장소의 미수 계산(receivables.ts)은
//   거래처코드마다 먼저 난 매출부터 지우는 방식이고 프로젝트 코드는 보지 않는다. 입금 전표에 프로젝트 코드가 붙는다는
//   근거가 코드·테스트 어디에도 없어 프로젝트별 입금 여부를 확실한 키로 알 수 없다.
//
// 「예산 넘음」(실행가 대비)은 기준으로 쓰지 않는다(docs/rules/projects.md). 인트라넷은 견적 금액과 지급요청만 쓴다(행사일·계산서 칸은 쓰지 않음).
import { SALES_END_LABEL, type SalesEnd } from "./unbilled";
import type { JournalLine, RawRow } from "./journal";
import { cnt, parseLooseAmount, sumWithUnknown, wonT } from "./money";
import { isCost, isRevenue } from "./accounts";
import { daysBetween, toIso } from "./util";
import { payProject } from "./payments";
import type { Project, ProjectResults } from "./projects";
import { payDue, payIdOf, payReg } from "./payreq";
import { provisionalFrom } from "./provisional";
import { howRows, type How } from "./how";

const iso = toIso;
/** 1원 안쪽은 없는 것으로 본다(취소 전표로 0이 된 프로젝트). */
const has = (n: number) => n >= 0.5;

/** 멈춤으로 볼 기본 날 수. 근거는 STALL_DAYS_WHY. */
export const STALL_DAYS = 60;
export const STALL_DAYS_WHY: How = [["60일인 까닭", "잠정 구간(당월·전월)이 길게는 약 두 달이고, 계산서 뒤 입금까지도 보통 60일"], ["더 짧은 공백", "정상 진행에서도 흔해 멈춤으로 보지 않음"]];

export type Stage = "견적만 있음" | "지급요청만 있음" | "원가 발생" | "매출 발행" | "자료 없음";
export const STAGE_ORDER: Stage[] = ["자료 없음", "견적만 있음", "지급요청만 있음", "원가 발생", "매출 발행"];

export type StallKind = "cost-only" | "cost-ended" | "loss" | "after-sales" | "request-only" | "quote-only";
/** 멈춘 유형마다 이름·쉬운 설명 한 줄·권장 행동. */
export const STALL_KINDS: Record<StallKind, { label: string; plain: string; todo: string }> = {
  "cost-only": {
    label: "원가만 있고 매출 없음",
    plain: "비용은 장부에 들어왔는데 매출 세금계산서가 장부에 없습니다. 계산서를 아직 안 냈을 수 있습니다.",
    todo: "매출 계산서 발행 여부 확인",
  },
  "cost-ended": {
    label: "원가만 있고 더 낼 계산서 없음",
    plain: "비용은 장부에 있고 매출은 없지만, 매출이 끝난 것으로 봅니다. 까닭은 줄의 「계산 방법」에 있습니다.",
    todo: "매출이 정말 없는지, 다른 프로젝트 코드로 들어갔는지 확인",
  },
  loss: {
    label: "매출보다 원가가 큼(장부 손실)",
    plain: "장부에서 이 프로젝트 원가가 매출보다 많은 채로 움직임이 멈췄습니다.",
    todo: "매출 계산서가 덜 나갔는지, 원가 전표의 프로젝트 코드가 맞는지 확인",
  },
  "after-sales": {
    label: "매출 뒤 움직임 없음",
    plain: "매출 계산서까지 장부에 있고 그 뒤로 전표·지급요청이 없습니다. 끝났는데 완료 처리가 안 됐을 수 있습니다.",
    todo: "남은 매출·비용이 없으면 인트라넷 완료(관리팀 승인) 처리 확인",
  },
  "request-only": {
    label: "지급요청 뒤 장부 원가 없음",
    plain: "지급요청은 있는데 이 프로젝트 코드로 장부 원가가 들어오지 않았습니다.",
    todo: "매입 세금계산서가 장부에 들어왔는지, 다른 프로젝트 코드로 들어가지 않았는지 확인",
  },
  "quote-only": {
    label: "견적만 있고 아무 전표 없음",
    plain: "견적만 있고 장부 전표도 지급요청도 없습니다. 날짜 근거가 없어 며칠째인지는 알 수 없습니다.",
    todo: "진행 여부 확인(취소됐으면 인트라넷 정리)",
  },
};

/** 단계 판단에 넣는 프로젝트 한 건. revenue·cost 는 장부 값 그대로(재작년·작년 분개장이 있으면 그 몫 포함 = ProjectResult.whole). */
export interface StageProject {
  code: string; name: string; team: string;
  /** 인트라넷 견적금액(없으면 사전견적). 모르면 null. */
  quote: number | null; quoteFrom?: string | null;
  /** 계산서 안 낸 매출(projects.ts plan.unbilled 그대로). 모르면 null. */
  unbilled?: number | null;
  /** 매출이 끝났다고 보는 까닭(unbilled.ts salesEnd). 있으면 견적보다 적어도 더 낼 계산서가 없다. */
  end?: SalesEnd | null;
  revenue: number; cost: number;
  /** 끝난 프로젝트(budget.ts closed = 관리팀·대표 승인, 또는 예전 인트라넷 프로젝트). */
  done: boolean;
}
/** 지급요청 한 건(프로젝트 코드는 payProject 로 정한 것). date = 지급 날(payDue: 지급예정일, 없으면 지급요청일), 없으면 등록일. */
/** date = 지급 날(지급예정일 → 지급요청일 → 등록일), reg = 요청서 등록일(payReg). 둘 다 YYYYMMDD. */
export interface StageRequest { id: string; code: string; amount: number | null; date: string | null; reg: string | null }

export interface StageRow {
  code: string; name: string; team: string; done: boolean;
  stage: Stage;
  /** 그 단계로 본 근거(금액·마지막 전표일). */
  stageWhy: string;
  quote: number | null; revenue: number; cost: number;
  requests: { n: number; amounts: (number | null)[]; last: string | null };
  /** 이 코드가 붙은 마지막 장부 전표일(아무 계정), 마지막 매출·원가 전표일. YYYYMMDD. */
  lastLedger: string | null; lastRevenue: string | null; lastCost: string | null;
  /** 마지막 움직임 = 마지막 장부 전표일과 마지막 지급요청 날(지급 날, 없으면 등록일) 중 늦은 날. 둘 다 없으면 null. */
  lastMove: string | null; lastMoveFrom: "장부" | "지급요청" | null;
  /** 기준일(장부일) − 마지막 움직임. 마지막 움직임이 기준일 뒤(장부보다 앞선 지급요청)면 0. 모르면 null. */
  days: number | null;
  /** 마지막 움직임이 잠정 구간(전월 1일 이후) 안. 멈춤으로 보지 않는다. */
  provisional: boolean;
  /** 멈춤: days ≥ 기준 && 잠정 구간 밖. 날짜가 없으면 null(모름). */
  stalled: boolean | null;
  kind: StallKind | null;
  /** 이 줄의 계산식·쓴 자료·기간. */
  how: How;
}

export interface StageResult {
  asOf: string; stallDays: number;
  /** 잠정 구간 시작(전월 1일, YYYYMMDD). */
  provisionalFrom: string;
  rows: StageRow[];
  /** 끝난 프로젝트를 뺐는지와 그 수. */
  included: number; excludedDone: number; includeDone: boolean;
  /** 유형별 수(멈춘 것만, 견적만은 날짜 모름이라 따로). */
  byKind: { kind: StallKind; n: number }[];
  byStage: { stage: Stage; n: number }[];
  how: How;
}

/**
 * 프로젝트마다 단계와 멈춘 곳.
 * @param projects  단계 판단할 프로젝트(stageProjectsFromResults).
 * @param lines     분개장 줄(작년 + 올해 가능). 기준일 뒤 줄은 보지 않는다. 마지막 전표일만 이 줄에서 찾는다(금액은 projects 것).
 * @param requests  지급요청(stageRequestsFromRows).
 * @param asOf      기준일 = 장부일(buildOwn asOf, 분개장 마지막 날). 오늘이 아니라 장부일로 세야 장부가 덜 들어온 날만큼 멈춘 날이 늘지 않는다.
 * @param opts.stallDays 멈춤으로 볼 날 수(기본 60, STALL_DAYS_WHY). opts.includeDone 끝난 프로젝트도 넣기(기본 뺌).
 */
export function projectStages(projects: StageProject[], lines: JournalLine[], requests: StageRequest[], asOf: string,
  opts: { stallDays?: number; includeDone?: boolean } = {}): StageResult {
  const stallDays = opts.stallDays ?? STALL_DAYS, includeDone = !!opts.includeDone;
  const fromDay = provisionalFrom(asOf);

  const led = new Map<string, { any: string | null; rev: string | null; cost: string | null }>();
  const later = (a: string | null, b: string) => (a === null || b > a ? b : a);
  for (const l of lines) {
    if (!l.projectCode || l.date > asOf) continue;
    const x = led.get(l.projectCode) ?? { any: null, rev: null, cost: null };
    x.any = later(x.any, l.date);
    // 매출·원가 줄은 projects.ts 와 같은 판단(isRevenue·isCost).
    if (isRevenue(l.account)) x.rev = later(x.rev, l.date);
    else if (isCost(l.account, l.accountName)) x.cost = later(x.cost, l.date);
    led.set(l.projectCode, x);
  }
  const reqs = new Map<string, { n: number; amounts: (number | null)[]; last: string | null }>();
  for (const q of requests) {
    const x = reqs.get(q.code) ?? { n: 0, amounts: [], last: null };
    x.n++; x.amounts.push(q.amount);
    if (q.date) x.last = later(x.last, q.date);
    reqs.set(q.code, x);
  }

  const kept = projects.filter((p) => includeDone || !p.done);
  const rows: StageRow[] = kept.map((p) => {
    const L = led.get(p.code) ?? { any: null, rev: null, cost: null };
    const R = reqs.get(p.code) ?? { n: 0, amounts: [], last: null };
    let stage: Stage, stageWhy: string;
    if (has(p.revenue)) { stage = "매출 발행"; stageWhy = `장부 매출 ${wonT(p.revenue)}${L.rev ? `, 마지막 매출 전표 ${iso(L.rev)}` : ""}`; }
    else if (has(p.cost)) { stage = "원가 발생"; stageWhy = `장부 원가 ${wonT(p.cost)}${L.cost ? `, 마지막 원가 전표 ${iso(L.cost)}` : ""} · 장부 매출 없음`; }
    else if (R.n) { stage = "지급요청만 있음"; stageWhy = `지급요청 ${cnt(R.n)}건 ${sumWithUnknown(R.amounts, wonT)}${R.last ? `, 마지막 요청 ${iso(R.last)}` : ""} · 장부 원가·매출 없음`; }
    else if (p.quote !== null && p.quote > 0) { stage = "견적만 있음"; stageWhy = `견적 ${wonT(p.quote)}(인트라넷 ${p.quoteFrom ?? "견적금액"}) · 장부 전표·지급요청 없음`; }
    else { stage = "자료 없음"; stageWhy = "견적 금액도 장부 매출·원가도 지급요청도 없음"; }

    const [lastMove, lastMoveFrom] = L.any && (!R.last || L.any >= R.last) ? [L.any, "장부" as const] : R.last ? [R.last, "지급요청" as const] : [null, null];
    const days = lastMove ? Math.max(0, daysBetween(lastMove, asOf)) : null;
    const provisional = !!lastMove && lastMove >= fromDay;
    const stalled = days === null ? null : days >= stallDays && !provisional;

    let kind: StallKind | null = null;
    if (stage === "견적만 있음") kind = "quote-only";
    else if (stalled) {
      if (stage === "원가 발생") kind = p.end ? "cost-ended" : "cost-only";
      else if (stage === "지급요청만 있음") kind = "request-only";
      else if (stage === "매출 발행") kind = p.cost > p.revenue ? "loss" : "after-sales";
    }
    // 매출이 0원이어도 매출이 끝난 까닭이 있으면 적는다(까닭 없이 0원인 것은 단계 글이 이미 말한다).
    const short = (stage === "매출 발행" || !!p.end) && p.unbilled != null && p.unbilled >= 0.5;
    const how = howRows(["단계", stageWhy], short && ["견적과 차이", `견적보다 장부 매출이 ${wonT(p.unbilled!)} 적음`, p.end ? `더 낼 계산서 없음(${SALES_END_LABEL[p.end]})` : ""], lastMove ? ["마지막 움직임", iso(lastMove), lastMoveFrom === "장부" ? `프로젝트 코드 [${p.code}]가 붙은 마지막 전표` : "지급요청의 지급예정일·지급요청일, 없으면 등록일"] : ["마지막 움직임", "날짜 근거 없음"],
      days !== null && ["지난 날", `${days}일`, `기준일 ${iso(asOf)}까지`], provisional ? ["판단", "멈춤으로 보지 않음", `잠정 구간(${iso(fromDay)} 이후) 안`] : days !== null && ["판단", stalled ? "멈춤" : "진행 중", `${stallDays}일 ${stalled ? "이상" : "미만"}`]);
    return { code: p.code, name: p.name, team: p.team, done: p.done, stage, stageWhy, quote: p.quote, revenue: p.revenue, cost: p.cost,
      requests: R, lastLedger: L.any, lastRevenue: L.rev, lastCost: L.cost, lastMove, lastMoveFrom, days, provisional, stalled, kind, how };
  });
  // 기본 정렬: 멈춘 지 오래된 순(날짜 모름은 맨 뒤), 같으면 번호.
  rows.sort((a, b) => (b.days ?? -1) - (a.days ?? -1) || a.code.localeCompare(b.code, "ko", { numeric: true }));

  const byKind = (Object.keys(STALL_KINDS) as StallKind[]).map((kind) => ({ kind, n: rows.filter((r) => r.kind === kind).length })).filter((x) => x.n);
  const byStage = STAGE_ORDER.map((stage) => ({ stage, n: rows.filter((r) => r.stage === stage).length })).filter((x) => x.n);
  const excludedDone = includeDone ? 0 : projects.length - kept.length;
  const how = howRows(["매출 발행", "장부 매출(매출 계정, 프로젝트 코드가 붙은 행의 대변 − 차변)이 있음"], ["원가 발생", "장부 매출은 없고 장부 원가가 있음"], ["지급요청만 있음", "장부 매출·원가는 없고 지급요청이 있음"], ["견적만 있음", "인트라넷 견적만 있음. 날짜 근거가 없어 며칠째인지 알 수 없음"],
    ["장부 매출·원가", "위하고 장부 값 그대로. 재작년·작년 분개장이 있으면 그 몫까지 포함"], ["입금 완료", "반영하지 않음. 입금 전표는 거래처코드로만 이어져 프로젝트를 알 수 없음"],
    ["마지막 움직임", "마지막 장부 전표일과 마지막 지급요청의 지급 날(지급예정일·지급요청일, 없으면 등록일) 중 늦은 날"], ["멈춘 날", `장부일 ${iso(asOf)} − 마지막 움직임`, "오늘로 세면 장부가 늦는 만큼 늘어나므로 장부일로 셈"],
    ["멈춤 기준", `${stallDays}일 이상`], ...STALL_DAYS_WHY, ["잠정 구간", `마지막 움직임이 ${iso(fromDay)} 이후(당월·전월)면 날 수와 관계없이 멈춤으로 보지 않음`], ["예산 넘음", "기준으로 쓰지 않음"],
    ["완료된 프로젝트", includeDone ? "반영함" : `관리팀·대표 승인 또는 예전 인트라넷 ${cnt(excludedDone)}개는 제외`]);
  return { asOf, stallDays, provisionalFrom: fromDay, rows, included: rows.length, excludedDone, includeDone, byKind, byStage, how };
}

/**
 * buildOwn 이 이미 가진 값 → StageProject. res = projectResults(+applyOldProjects) 결과, intranet = parseProjects 결과,
 * closedOf = budget.ts closed(관리팀·대표 승인). 예전 인트라넷 프로젝트(r.old)는 끝난 것으로 본다(fromCalc projectsOut 과 같음).
 * endOf = 매출이 끝난 까닭(unbilled.ts salesEnd).
 * fromCalc projectsOut 처럼 인트라넷 목록에 있거나 장부 매출·원가 줄이 있는 프로젝트만.
 */
export function stageProjectsFromResults(res: Pick<ProjectResults, "projects">, intranet: Pick<Project, "code" | "name" | "quoteFrom">[], closedOf: (code: string) => boolean | undefined, endOf: (code: string) => SalesEnd | null = () => null): StageProject[] {
  const byCode = new Map(intranet.map((p) => [p.code, p]));
  return res.projects
    .filter((r) => r.inIntranet || r.evidence.revenue.length || r.evidence.cost.length || (r.prior?.evidence.length ?? 0) > 0)
    .map((r) => {
      const p = byCode.get(r.code);
      return { code: r.code, name: r.name || p?.name || r.code, team: r.team, quote: r.plan.quote, quoteFrom: p?.quoteFrom ?? null, unbilled: r.plan.unbilled, end: endOf(r.code),
        revenue: r.whole.revenue, cost: r.whole.cost, done: closedOf(r.code) ?? !!r.old };
    });
}

/** 지급요청 원문 줄 → StageRequest. 프로젝트 코드는 payProject(pro_num 먼저, 없으면 행사명 [코드]). 코드가 다르거나 없으면 뺀다(skipped). */
export function stageRequestsFromRows(payRows: RawRow[], intranet: { code: string; proNum: string }[]): { requests: StageRequest[]; skipped: number } {
  const requests: StageRequest[] = [];
  let skipped = 0;
  for (const r of payRows) {
    const pp = payProject(r, intranet);
    if (!pp.code) { skipped++; continue; }
    requests.push({ id: payIdOf(r), code: pp.code, amount: parseLooseAmount(r.금액),
      date: payDue(r) ?? payReg(r), reg: payReg(r) });
  }
  return { requests, skipped };
}

/** 요청서 등록일 ↔ 그 프로젝트 행사일(기간이면 끝나는 날, 인트라넷 eventDate). 날수 = 행사 끝난 날 → 등록일(행사 전 등록이면 음수).
 *  등록일·행사일 둘 다 아는 요청만(경영 살핌 「행사가 끝난 뒤 등록한 지급 요청」, 사용자 2026-12-17 운영 효율 사). 「한참 뒤」 기준은 정하지 않음. */
export interface RequestVsEvent { id: string; code: string; amount: number | null; reg: string; event: string; days: number }
export function requestsVsEvent(requests: readonly StageRequest[], eventOf: ReadonlyMap<string, string>): RequestVsEvent[] {
  const out: RequestVsEvent[] = [];
  for (const q of requests) {
    const ev = eventOf.get(q.code);
    if (q.reg && ev) out.push({ id: q.id, code: q.code, amount: q.amount, reg: q.reg, event: ev, days: daysBetween(ev, q.reg) });
  }
  return out;
}
