// 「경영 살핌」 메뉴의 계산 입구(사용자 2026-12-17: 경영관리 살필 항목·비용 보강을 새 메뉴 하나에).
// 화면 틀(디자인 작업)은 이 파일의 WatchRow·WatchDetail 꼴과 buildWatch 하나만 읽는다.
// 여기서는 숫자를 새로 더하지 않는다: 비용은 costs/table.ts(비용표·plSum)의 결과를 화면 꼴로 옮기기만 한다.
// 「주의」는 화면에만 보인다(할 일·점검에 넣지 않음, 사용자 카드 2026-12-17).
import type { JournalLine } from "./journal";
import { costPair, costSavings, costTrend, costWhy, type Period, type WhyBy } from "../costs/table";
import type { Remaining } from "../closing/remaining";
import { teamCosts, teamProfit } from "./teamprofit";

/** 칸 단위. "%" 값은 비율(0.123 = 12.3%) — 글자로 바꾸는 일은 money.ts pct. */
export type WatchUnit = "원" | "%" | "일" | "곳" | "명" | "달";
export type WatchFlag = "주의" | null;
/** 왼쪽 목록 한 줄: 항목 · 지금 · 작년(모르면 null) · 주의. */
export interface WatchRow { key: string; group: string; label: string; now: number | null; prev: number | null; unit: WatchUnit; flag: WatchFlag }
/** 표 칸 머리. unit null = 글자 칸. */
export interface WatchCol { label: string; unit: WatchUnit | null }
/** 표 한 줄. cells 는 cols 순서, 모르는 값은 null. key 는 그 줄을 고를 때(원인 표) 넘기는 값. */
export interface WatchLine { key: string; cells: (string | number | null)[]; flag: WatchFlag }
export interface WatchTable { cols: WatchCol[]; rows: WatchLine[] }
/** 오른쪽 자세히: 고른 목록 줄의 표 + (표에서 한 줄을 고르면) 아래 「왜 늘었나」 원인 표들 + 계산식·쓴 자료·기간 설명. */
export interface WatchDetail extends WatchTable { why?: (WatchTable & { by: string })[]; how: string }

export interface WatchInput {
  /** 올해 분개장 줄: costs/table.ts costLines(마감 대체 전표 뺌)의 lines 를 그대로. */
  lines: JournalLine[];
  /** 작년 분개장 줄: costLines 의 prevLines. 없으면 null(작년 칸은 모름으로). */
  prevLines: JournalLine[] | null;
  /** 보는 해와 달 범위(1~12). 보통 1월 ~ 끝난 달. */
  year: string; from: number; to: number;
  /** 결산 계산이 이미 낸 남은 달 예상(closing/build.ts 모델의 remain). 계정별 연말 예상은 이것을 나누기만 한다. 결산을 못 냈으면 null(연말 예상 비움). */
  remain: Remaining | null;
}
export interface Watch {
  rows: WatchRow[];
  /** key = 목록 줄 key, pick = 자세히 표에서 고른 줄 key(원인 표). 없는 줄이면 null. */
  detail(key: string, pick?: string): WatchDetail | null;
}

const WHY: { by: WhyBy; label: string }[] = [{ by: "trade", label: "거래처" }, { by: "dept", label: "팀" }, { by: "project", label: "프로젝트" }];
const col = (label: string, unit: WatchUnit | null): WatchCol => ({ label, unit });

export function buildWatch(i: WatchInput): Watch {
  const p: Period = { year: i.year, from: i.from, to: i.to };
  const pair = costPair(i.lines, i.prevLines, p);   // 비용표 한 벌을 두 탭이 같이 씀
  const save = costSavings(pair), trend = costTrend(pair, i.remain);
  const span = i.from === i.to ? `${i.from}월` : `${i.from}~${i.to}월`;
  // 팀별: 팀 이익 계산 한 곳(teamProfit, 대표 월간 팀 표·결산 팀 예산과 같은 규칙)을 같은 기간으로. 작년은 비용표가 작년 장부로 그 달들을 다 덮을 때만.
  const mm = (y: string | number, m: number, d: string) => `${y}${String(m).padStart(2, "0")}${d}`;
  const tp = teamProfit(i.lines, mm(i.year, i.from, "01"), mm(i.year, i.to, "31"));
  const tpPrev = pair.prev && i.prevLines ? teamProfit(i.prevLines, mm(+i.year - 1, i.from, "01"), mm(+i.year - 1, i.to, "31")) : null;
  const team = teamCosts(tp);
  const rows: WatchRow[] = [
    { key: "cost-save", group: "비용", label: "아낄 곳(작년 같은 기간 대비)", now: save.now, prev: save.prev, unit: "원", flag: save.rows.some((r) => r.flag) ? "주의" : null },
    { key: "cost-trend", group: "비용", label: "계정별 추이·연말 예상", now: save.now, prev: save.prev, unit: "원", flag: null },
    { key: "cost-team", group: "비용", label: "팀별 비용(원가 + 판관비)", now: tp.total.cost + tp.total.sga, prev: tpPrev ? tpPrev.total.cost + tpPrev.total.sga : null, unit: "원", flag: null },
  ];
  const details: Record<string, (pick?: string) => WatchDetail> = {
    "cost-save": (pick) => ({
      cols: [col("계정", null), col("올해", "원"), col("작년 같은 기간", "원"), col("늘어난 금액", "원"), col("늘어난 비율", "%"), col("매출 대비(올해)", "%"), col("매출 대비(작년)", "%")],
      rows: save.rows.map((r) => ({ key: r.code, cells: [r.name, r.now, r.prev, r.diff, r.rate, r.shareNow, r.sharePrev], flag: r.flag })),
      ...(pick && save.rows.some((r) => r.code === pick) ? { why: WHY.map((w) => ({
        by: w.label, cols: [col(w.label, null), col("올해", "원"), col("작년 같은 기간", "원"), col("늘어난 금액", "원")],
        rows: costWhy(i.lines, i.prevLines, { ...p, code: pick }, w.by).map((x) => ({ key: x.key, cells: [x.name, x.now, x.prev, x.diff], flag: null })),
      })) } : {}),
      how: `${i.year}년 ${span} 장부 원가·판관비·영업외비용(계정마다 차변 − 대변, 계정과목 = 앞 세 자리 묶음)을 ${+i.year - 1}년 같은 달과 견줌. `
        + `매출 대비 = 비용 ÷ 그 기간 장부 매출. 「주의」 = 늘었고 매출 대비 비율도 오른 계정(매출이 는 만큼 는 것은 뺌). `
        + (save.prev === null ? "작년 장부가 없어 작년 칸은 비움." : "작년은 작년 분개장."),
    }),
    "cost-trend": () => ({
      cols: [col("계정", null), ...trend.months.map((m) => col(`${+m.slice(4)}월`, "원")), col("올해", "원"), col("작년 같은 기간", "원"), col("작년 한 해", "원"), col("연말 예상", "원")],
      rows: [
        ...trend.rows.map((r) => ({ key: r.code, cells: [r.name, ...r.months, r.now, r.prev, r.prevYear, r.yearEnd], flag: null })),
        ...(trend.cogsRest !== null ? [{ key: "cogs-rest", cells: ["원가 남은 달 예상(프로젝트별, 남은 달만)", ...trend.months.map(() => null), null, null, null, trend.cogsRest], flag: null }] : []),
      ],
      how: `${i.year}년 ${span} 계정별 비용(원가·판관비·영업외비용, 비용표와 같은 묶음)과 ${+i.year - 1}년 같은 달·한 해. `
        + (trend.basis
          ? `연말 예상 = ${trend.basis.slice(0, 4)}-${trend.basis.slice(4, 6)}-${trend.basis.slice(6)}까지 장부 + 결산·세금의 남은 판관비를 같은 근거 달의 계정 비율로 나눈 것(판관비만, 감가상각비 뺌, 「올해」 칸과 끝 날이 다를 수 있음). 원가는 프로젝트별 남은 달 예상 한 줄, 영업외비용·감가상각비는 결산 연말 어림에 계정별로 없어 비움. `
          : "결산·세금의 남은 달 예상이 없어 연말 예상은 비움. ")
        + (trend.rows.some((r) => r.prev === null) ? "작년 장부가 그 달들을 다 덮지 않아 작년 칸은 비움." : "작년은 작년 분개장."),
    }),
    "cost-team": () => ({
      cols: [col("팀", null), col("매출", "원"), col("인건비", "원"), col("행사 원가", "원"), col("팀 경비", "원"), col("합계", "원"), col("매출 대비", "%"), col("평균 인원", "명"), col("1인당", "원"), col("팀 총이익", "원")],
      rows: team.map((t) => ({ key: t.code, cells: [t.name, t.revenue, t.labor, t.event, t.expense, t.total, t.share, t.heads, t.perHead, t.gp], flag: null })),
      how: `${i.year}년 ${span} 장부를 부서 코드로 나눔. 인건비 = 급여·상여·퇴직급여(계정 801~806), 행사 원가 = 원가 + 프로젝트 코드 붙은 판관비, 팀 경비 = 그 밖 판관비(영업외비용은 뺌). `
        + `팀 총이익 = 매출 − 원가 − 프로젝트 코드 붙은 판관비(대표 월간 팀 표와 같음). 평균 인원 = 달마다 직원급여(802) 받은 사원 수의 평균(사원 코드 없는 급여가 있으면 모름). 매출이 없는 부서는 매출 대비를 비움.`,
    }),
  };
  return { rows, detail: (key, pick) => details[key]?.(pick) ?? null };
}
