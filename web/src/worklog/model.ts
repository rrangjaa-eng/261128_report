// 경영관리 업무일지 · 업무 보고(사용자 요청 2026-11-30).
// 일지(활동 1건) → 기간별 업무 보고(초안 → 고치기 → 확정).
// 숫자를 섞지 않는다: 기록 수 / 처리량(항목·단위별) / 결과가 확인된 고유 건 / 후속 관리(진행 중·결정 대기).
// 저장은 서버(/api/worklog → 본인 버킷 worklog/). 이 파일은 모양과 검사만.
import type { ReportDigest } from "./digest";
import { mdDot } from "../calc/util";
import { normDate } from "../../../server/ymd.mjs";
import { goodWorklog, isObj } from "../../../server/worklog.mjs";
import type { WorkType } from "./worktype";
import { threadKeys } from "./thread";

// 분개장 근거로 묶은 5개 분야 + 기타(직접 고르는 다른 업무). 사용자 2026-11-30, 제안 문서 https://claude.ai/artifact/Sqjtg38CtPW1cvC6yQHsio
/** 업무 분야 8개(사용자 승인 2026-12-01 사이트 디자인 시안). 예전 이름은 area.ts migrateAreas가 옮긴다. */
export const AREAS = ["자금·지급", "회계·증빙", "세무·신고", "인사·급여·복리", "구매·조달", "경영 보고·분석", "내부통제·개선", "기타"] as const;
export type Area = (typeof AREAS)[number];
export const ROLES = ["직접 처리", "검토", "제안", "조율", "최종 승인"] as const;
export type Role = (typeof ROLES)[number];
/** 화면·보고서에 보이는 「무엇을 했나」 이름(저장 값은 그대로, 사용자 2026-12-25 처리/확인/조율/제안/승인). */
export const ROLE_NAME: Record<Role, string> = { "직접 처리": "처리", 검토: "확인", 제안: "제안", 조율: "조율", "최종 승인": "승인" };
export const DECISION_OUTCOMES = ["승인", "적용", "보류", "반려"] as const;
export type DecisionOutcome = (typeof DECISION_OUTCOMES)[number];

/** 처리량 한 줄: 전표 100건, 지급 32건, 마감 3일. 같은 항목·단위끼리만 더한다. */
export interface Qty { item: string; amount: number; unit: string }
/** 수치 근거: 전후 비교(before·after) 또는 단일 실적(value). 없는 값은 null. */
export interface Metric { name: string; before: number | null; after: number | null; value: number | null; unit: string }
/** 증빙: 글자 + 주소(선택). 사이트 안 화면이면 #own/… 처럼. */
/** 근거. key 가 있으면 다시 찾을 수 있는 번호(지급요청 번호·전표 번호·프로젝트 코드). 인쇄본엔 이 번호를 싣는다(가-8). */
export const EVIDENCE_KEYS = ["지급요청", "전표", "프로젝트", "세금 신고"] as const;
export type EvidenceKey = (typeof EVIDENCE_KEYS)[number];
// seen = 전표 번호를 처음 연결할 때 본 장부 값(장부가 나중에 바뀌거나 지워지면 알리려고). 보고서·화면 값은 늘 지금 장부.
/** 메일 근거(사용자 2026-12-01 「메일 링크는 대표가 못 열어 본다」): 대표가 읽을 수 있게 날짜·상대·제목·요지를 적는다.
 *  보고서 붙임 「근거 메일」 표에 이것만 싣는다. 메일 주소(url)는 본인 확인용이라 인쇄하지 않는다. Gmail 자동 연동은 하지 않음(2026-11-30). */
export interface MailNote { date: string; dir: "받음" | "보냄"; who: string; subject: string; gist: string }
export interface Evidence { label: string; url: string; key?: { kind: EvidenceKey; id: string; seen?: { text: string; at: string } }; mail?: MailNote }
export const mailLabel = (m: MailNote) => `메일(${m.dir}) ${mdDot(m.date)} ${m.who.trim()} 「${m.subject.trim()}」`;
/** 다른 사람(경영진)이 내린 결정. 내가 한 일과 따로 적는다. */
export interface Decision { by: string; what: string; outcome: DecisionOutcome; date: string }

export interface Detail {
  scope?: string;          // 대상과 범위
  problem?: string;        // 발견한 문제 또는 판단이 필요했던 이유
  cause?: string;          // 시작한 까닭(사용자 2026-12-26). 문제(problem)와 달리 업무 구분을 이슈로 바꾸지 않는다
  action?: string;         // 내가 한 판단·조치
  role?: Role;             // 내 역할
  result?: string;         // 확인된 결과
  resultDate?: string;     // 결과 확인일(YYYY-MM-DD). 결과 글과 함께 있어야 결과가 확인된 일로 센다.
  resultBy?: string;       // 결과를 확인해 준 사람(사용자 2026-12-01: 대표께 알린·지시받은 일은 누구에게 확인받았는지)
  metrics?: Metric[];
  evidence?: Evidence[];
  next?: Next;             // 다음 조치·담당·기한(첫 줄)
  nextMore?: (Next | null)[];   // 둘째 줄부터(사용자 2026-12-07 「다음 할 일을 미리 여러 개」). 자리 = 줄 번호 − 1, 지운 줄은 null(번호가 밀리지 않게). 예전 일지는 next 하나만
  decisionNeeded?: string; // 필요한 경영진 결정
  decision?: Decision;     // 받은 결정
  trigger?: Trigger;       // 시작 계기(가-4, 모든 구분에서 선택)
  toldOn?: string;         // 대표께 알린 날
  askedOn?: string;        // 대표가 나중에 묻거나 지시한 날
  impact?: Impact;         // 대표에게 주는 의미(사용자 2026-11-30: 대표가 뜻을 알아보게)
}

/** 대표가 신경 쓰는 쪽. 금액은 원자료 값 그대로만(절감·수익으로 바꾸지 않고, 여러 건을 합치지 않는다). */
// 받아 온 돈·줄어든 세금·비용(사용자 질문 2026-11-30: 정부지원금·인증 등): 보고서 맨 앞. 확정 금액만 합계에 넣는다.
export const IMPACTS = ["돈을 받아 옴", "세금·비용을 줄임", "돈을 지킴", "위험을 미리 알림", "결정을 도움", "시간·다시 작업을 줄임", "정확하게 맞춤", "기타"] as const;
export type ImpactType = (typeof IMPACTS)[number];
/** 금액 상태가 있는 것(결정 → 확정). */
export const MONEY_IN: readonly ImpactType[] = ["돈을 받아 옴", "세금·비용을 줄임"];
/** 보고서에 쓰는 묶음 이름. */
export const IMPACT_TITLE: Record<ImpactType, string> = {
  // 업무 용어로(사용자 2026-11-30 「지킨 것 이런 건 업무 용어로」). 저장 값(IMPACTS)은 그대로 두고 보이는 이름만.
  "돈을 받아 옴": "지원금 등 수령", "세금·비용을 줄임": "세액·비용 감면", "돈을 지킴": "오지급 방지", "위험을 미리 알림": "리스크 사전 대응",
  "결정을 도움": "의사결정 지원", "시간·다시 작업을 줄임": "업무 효율화", "정확하게 맞춤": "회계 정확성 확보",
  기타: "기타",   // 직접 적은 글(Impact.other)이 보고서 이름이 된다(사용자 2026-12-02)
};
/** 효과의 보이는 이름. 「기타」는 직접 적은 글(꼬리표 「[ ]」·「 · 」와 섞이지 않게 바꿈). */
export const impactName = (i: Pick<Impact, "type" | "other">) =>
  i.type === "기타" && i.other?.trim() ? i.other.trim().replace(/[[\]]/g, "").replace(/ · /g, ", ") : (IMPACT_TITLE[i.type] ?? i.type);
/** 업무 상태의 보고서 표기. 저장·계산 값은 그대로. */
export const STATE_LABEL: Record<string, string> = { "결과 확인": "완료", "끝남": "종료", "결정 대기": "결재 대기", "진행 중": "진행 중", "완료": "완료" };
export const IMPACT_HINT: Record<ImpactType, string> = {
  "돈을 받아 옴": "정부지원금 선정·수령, 환급 등. 선정만 됐으면 「결정」, 장부에 입금 전표가 생기면 「확정」(그 입금 금액, 전표 번호). 나눠 들어오면 들어올 때마다 따로 적음",
  "세금·비용을 줄임": "인증·공제·감면, 요금·계약 변경 등. 신고 전 예상이면 「결정」(계산식은 근거에), 신고서 공제·감면 세액이나 장부 전후 금액이 있으면 「확정」. 연간 환산 안 함",
  "돈을 지킴": "오지급될 금액을 지급 전에 바로잡음, 매출채권 회수 확인 등. 금액은 원자료(요청서·장부) 값만. 보고서 합계는 「지급 전에 바로잡은 금액」으로만 씀",
  "위험을 미리 알림": "문제가 커지기 전에 찾아 알림(계약·세금·자금 부족 등)",
  "결정을 도움": "대표가 결정할 수 있게 자료·선택지를 만들어 드림",
  "시간·다시 작업을 줄임": "마감·보고가 빨라짐, 다시 하는 일이 줄어듦(전후 값이 있을 때)",
  "정확하게 맞춤": "장부·자료 오류, 중복·누락을 찾아 맞춤",
  기타: "위 묶음에 맞지 않는 효과. 옆 항목에 직접 적은 글이 보고서 「구분」에 그대로 나옵니다",
};
/** 시작 계기(가-4). 월간·연간엔 건수로만. */
// 스스로 = 지시·요청 없이 찾아내거나 먼저 처리한 일(사용자 2026-11-30: 「먼저 챙김」은 따로 두지 않음). 정기 업무에도 고를 수 있음.
export const TRIGGERS = ["대표 지시", "다른 부서 요청", "스스로"] as const;
/** 화면 이름(저장 값은 그대로). 「스스로」 → 「자체 수행」(사용자 2026-12-01). */
export const TRIGGER_NAME: Record<(typeof TRIGGERS)[number], string> = { "대표 지시": "대표 지시", "다른 부서 요청": "다른 부서 요청", 스스로: "자체 수행" };
export type Trigger = (typeof TRIGGERS)[number];
/** 반복 업무 틀(나-1): 매주(요일)·매월(날짜) 하는 일. 그날 할 일로 올라오고, 약속한 기한 = 그날. */
// ledger "card": 전월 사용분 카드 전표를 처리하는 회차(장부 카드 전표와 이어 미리 입력 건수를 센다. 이름으로 잇지 않고 이 표시로만).
// source·turnDays(선택, 사용자 2026-11-30): 다른 부서 자료를 받아야 하는 일. 자료가 기한 뒤에 오면 받은 날 + turnDays 를 기한으로 본다.
/** 반복 주기(검토 2026-11-30: 부가세는 분기, 법인세·연말정산은 매년). month = 분기면 분기의 몇째 달(1~3), 매년이면 몇 월(1~12). */
export interface Routine { id: string; title: string; area: Area; every: "week" | "month" | "quarter" | "year"; day: number; month?: number; source?: string; turnDays?: number; ledger?: "card"; createdAt: string; updatedAt: string; deleted?: true }
/** 달마다 직접 넣는 값(가-7): 월 마감 날수. */
export interface MonthInput { closeDays?: number; updatedAt: string }
export interface Impact { type: ImpactType; amount?: number; basis?: string; status?: "결정" | "확정"; other?: string }   // other = 「기타」일 때 직접 적은 효과   // status 는 받아 온 돈·줄어든 세금·비용만   // basis = 금액의 원자료(예: 이체 파일 12/5, 요청 번호)

/** 처음 구분(사용자 2026-11-30): 정기 = 운영 실적(처리량·기한), 이슈 = 문제 발견·대응, 개선 = 방식·절차를 바꾸거나 제안.
 *  이슈·개선은 끝날 때까지 이어서 살핀다. */
export const KINDS = ["정기", "이슈", "개선"] as const;
export type WorkKind = (typeof KINDS)[number];
/** 화면에 보이는 구분 이름(사용자 2026-12-01). 저장 값(정기·이슈·개선)은 그대로 둔다. */
export const WORK_KIND_NAME: Record<WorkKind, string> = { 정기: "정기 업무", 이슈: "요청·이슈 대응", 개선: "개선" };
export const entryKind = (e: { kind?: WorkKind }): WorkKind => e.kind ?? "정기";

/** 다시 작업(사용자 2026-11-30): 정기 업무를 남의 잘못 등으로 고치거나 다시 한 것. 보고서엔 원인 구분·부서만(사람 이름은 memo, 인쇄 안 함). */
export const REDO_CAUSES = ["다른 담당자·부서", "원자료(거래처·시스템)", "내 실수", "기타"] as const;
export type RedoCause = (typeof REDO_CAUSES)[number];
export interface Redo { cause: RedoCause; dept?: string; memo?: string }

/** 사이트에서 한 일의 기록(제안 1·4): 이체 파일·대표 보고 인쇄·경영관리 보고 대조·고친 값·자료 수집. 일지 후보와 정기 운영 기한표에 쓴다. */
export const SITE_EVENTS = ["이체 파일", "대표 보고 인쇄", "경영관리 보고 인쇄", "대표 보고 고침", "자료 수집"] as const;
export type SiteEventType = (typeof SITE_EVENTS)[number];
/** 사이트 기록의 분야(일지로 만들 때·처리량에 넣을 때). */
export const EVENT_AREA: Record<SiteEventType, Area> = {
  "이체 파일": "자금·지급", "대표 보고 인쇄": "경영 보고·분석", "경영관리 보고 인쇄": "경영 보고·분석",
  "대표 보고 고침": "경영 보고·분석", "자료 수집": "회계·증빙",
};
/** 대표가 보는 보고에서 빼는 프로그램 작업(사용자 2026-12-01 「프로그램으로 일하는 걸 알면 쉬워 보이니 자료 수집 같은 건 넣지 마」).
 *  기록은 남기되(되돌릴 수 있게) 보고·처리량·업무 범위·후보에 쓰지 않는다. 이체·대표 보고 작성·근거 대조·보고 고침은 남긴다. */
export const HIDDEN_EVENTS: readonly SiteEventType[] = ["자료 수집"];   // 사용자 카드 2026-12-01: 자료 수집만 뺌(근거 대조·보고 고침은 남김)
export const hiddenEvent = (id: string | undefined) => !!id && HIDDEN_EVENTS.some((t) => id.startsWith(`${t}|`));
/** 보고와 하루 기록(flow.ts)에 쓰는 자료: 빼는 프로그램 작업 기록과 그 기록에서 만든 일지를 뺀다. */
export function forReport(wl: Worklog): Worklog {
  const ev = wl.events ?? [];
  if (!ev.some((e) => hiddenEvent(e.id)) && !wl.entries.some((e) => hiddenEvent(e.fromEvent))) return wl;
  return { ...wl, events: ev.filter((e) => !hiddenEvent(e.id)), entries: wl.entries.filter((e) => !hiddenEvent(e.fromEvent)) };
}
export interface SiteEvent {
  id: string;              // 같은 일이 두 번 남지 않게 만든 열쇠(종류|기준)
  type: SiteEventType; at: string; date: string;   // 한 시각, 그날(서울)
  label: string;           // 한 줄 설명
  qty?: { item: string; amount: number; unit: string };
  amount?: number;         // 원자료 금액 합계(이체 파일 = 지급 합계)
  due?: string;            // 기한(이체 파일·주간 보고 = 지급일)
  keys?: string[];         // 근거 열쇠(지급일, 요청 번호, 프로젝트 코드 등)
}

/** 메일·드라이브 초안에서 온 일지·할 일의 출처(inbox.ts). 본인 화면에서 링크로만 보이고 보고에는 싣지 않는다. */
export interface Source { from: "메일" | "드라이브"; id: string; url: string; filled?: true }   // filled = 초안의 까닭·방법을 옮겨 적음(본인이 지운 칸을 다시 채우지 않게)
/** keys = 가져간 프로젝트의 고유번호(같은 날 뒤에 확인된 것만 다시 올리려고). */
export interface DraftLink { id: string; n: number; made?: string; at?: [string, string]; keys?: string[] }
export interface Entry {
  id: string;
  kind?: WorkKind;         // 없으면 정기
  redo?: Redo;             // 정기 업무를 다시 작업한 것
  fromEvent?: string;      // 사이트 기록에서 만든 일지(SiteEvent.id)
  /** 확인한 자동 초안(worklog/drafts.ts)과 그때 건수. 같은 초안을 다시 올리지 않고, 건수가 늘면 는 만큼만 올린다. made = 초안 글로 새로 만든 일지의 그 글(있던 일지에 붙였으면 없음). at = 그 전표들의 첫·마지막 입력 시각(전표만, 시각을 모르는 전표가 섞였거나 예전 일지면 없음). */
  drafts?: DraftLink[];
  src?: Source;            // 메일·드라이브 초안을 넣은 것
  endedOn?: string;        // 결과 없이 끝낸 날(검토 2026-11-30 나-13)
  areaWhy?: string;        // 사이트가 분야를 정한 근거(사용자 2026-11-30). 없으면 직접 고른 것
  kindWhy?: string;        // 사이트가 업무 구분을 정한 까닭(kind.ts, 사용자 2026-12-25). 없으면 직접 고른 것
  areaCheck?: true;        // 사이트가 분야를 못 정함 → 「분야 확인 필요」(분야 칸은 임시로 기타)
  date: string;            // YYYY-MM-DD
  area: Area;
  text: string;            // 오늘 한 일
  qty: Qty[];
  project?: string;        // 관련 프로젝트 번호(선택, 어떤 구분이든, 사용자 2026-12-01)
  detail?: Detail;
  minutes?: number;        // 직접 고친 업무 시간(분). 없으면 찍힌 시각으로 센다(worktime.ts, 사용자 2026-12-25)
  createdAt: string; updatedAt: string;
  putAt?: string;          // 「확인할 줄」에서 처음 넣은 시각(putIn). updatedAt 과 같으면 넣은 뒤 손대지 않은 것
  deleted?: true;          // 지우지 않고 표시만(확정본 근거가 사라지지 않게)
}

/** 일한 날, 같은 날이면 적은 시각 순. */
export const entryOrder = (a: Entry, b: Entry) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt < b.createdAt ? -1 : 1);

export type ReportKind = "day" | "week" | "month" | "year";
export const KIND_LABEL: Record<ReportKind, string> = { day: "일일", week: "주간", month: "월간", year: "연간" };

/** 보고서 한 줄(자동 초안). key 는 근거에서 만든 고정 열쇠라 다시 만들어도 같다. */
export interface Item { key: string; sec: string; text: string; refs: string[];
  res?: string[];         // 이 줄에 결과가 실린 일지 번호(다른 기간 보고에서 같은 결과를 다시 세지 않게)
}
/** 칸 주소 → 고친 때. del = 그때 지움. */
export type Stamps = Record<string, { at: string; del?: boolean }>;
/** 직접 고친 문장: 고칠 때의 자동 문장(orig)을 같이 둔다. hide = 이 줄 빼기. */
export interface ItemEdit { text: string; orig: string; at: string; hide?: boolean }

export interface Report {
  id: string; kind: ReportKind; start: string; end: string;
  version: number;                       // 1판, 2판…(확정본을 고칠 때 사본)
  copiedFrom?: string;
  items: Item[];                         // 만든 자동 초안. 확정 전에는 저장하지 않는다(storedReport)
  edits: Record<string, ItemEdit>;       // 줄 열쇠 → 고친 문장
  picks?: string[];                      // 연간에서 직접 체크한 업무(열쇠, 체크한 차례). 1쪽에 먼저 싣고 나머지는 시스템이 채운다
  pickOff?: string[];                    // 연간에서 직접 체크를 푼 업무(사용자 2026-12-27 「페이지를 다 채워야」): 1쪽 빈 자리를 채울 때도 넣지 않는다
  dutyPicks?: Partial<Record<string, string[]>>;   // 역할 → 대표용 첫 장에 실을 일지(직접 고름, 사용자 2026-12-25). 없으면 자동
  digest?: ReportDigest;                 // 월간·연간의 주요 과제 묶음과 글(digest.ts). 확인(ok)해야 확정본에 들어간다
  dutyAt?: string;                       // 예전 저장본(2026-12-28 앞)에서 dutyPicks 를 고른 때. 지금은 cells 에 적는다
  cells?: Stamps;                        // 확정 전: 칸마다 고치거나 지운 때(reportMerge.ts). 두 PC에서 고친 것을 칸마다 합친다
  hold?: Record<string, unknown>;        // 확정 전: 보고서에 안 보이지만 합칠 때 쓰는 칸(reportMerge.ts). 지운 주제에 들었던 글과 일지, 직접 바꾼 차례
  seen?: string;                         // 마지막으로 저장할 때 줄에 있던 일지·할 일(번호의 짧은 해시). 여기 없는 줄이 「새 항목」(draft.ts isNewIn)
  generatedAt: string;
  confirmed?: { at: string; items: Item[]; html: string };   // 확정본: 그때 내용 그대로
  ledgerSeen?: Record<string, string>;   // 확정할 때 근거 전표의 장부 값(열쇠 → 한 줄). 확정 뒤 장부가 바뀌면 알림만.
  deleted?: true;
}

export interface Next { what: string; who: string; due: string }
/** 이 일지의 다음 할 일 전부(첫 줄 next + nextMore), 할 일이 빈 줄은 뺀다. 줄 번호 idx 는 할 일의 fromIdx 와 같다. */
export function nextsOf(d: Detail | undefined): (Next & { idx: number })[] {
  return [d?.next, ...(d?.nextMore ?? [])].map((x, idx) => (x ? { ...x, idx } : null)).filter((x): x is Next & { idx: number } => !!x?.what?.trim());
}

/** 적기 창의 줄(번호 idx 는 처음 생길 때 정해져 바뀌지 않음) → 저장 칸. 할 일이 빈 줄은 버리고, 지운 줄 자리는 null 로 남긴다. */
export function packNexts(rows: (Next & { idx: number })[]): Pick<Detail, "next" | "nextMore"> {
  const at: (Next | null)[] = [];
  for (const r of rows) if (r.what.trim()) at[r.idx] = { what: r.what.trim(), who: r.who, due: r.due };
  const arr = Array.from(at, (x) => x ?? null);
  const out: Pick<Detail, "next" | "nextMore"> = {};
  if (arr[0]) out.next = arr[0];
  if (arr.length > 1) out.nextMore = arr.slice(1);
  return out;
}

/** 할 일(사용자 요청 2026-11-30, 구글 할 일처럼). 체크하면 그날 일지 1건이 생긴다(entryId). 할 일 자체는 업무로 세지 않는다. */
export interface Todo {
  id: string; title: string; due?: string; area?: Area; kind?: WorkKind;
  project?: string;        // 한 줄에서 읽은 관련 프로젝트(일지에 넣으면 그 일지로 이어짐)
  fromEntry?: string;      // 일지의 "다음 조치"에서 온 것
  fromIdx?: number;        // 그 일지의 몇째 다음 할 일인지(0 = 첫 줄, 없으면 0)
  fromRoutine?: string;    // 반복 업무 틀에서 온 것: "<틀 id>|<그날>"(약속한 기한 = due)
  fromCheck?: string;      // 점검 줄 [할 일로]에서 온 것: 그 줄의 열쇠(같은 줄을 두 번 넣지 않음, 사용자 2026-12-02)
  src?: Source;            // 메일·드라이브 초안을 넣은 것
  doneOn?: string; entryId?: string;
  carried?: true;          // 일부만 됨: 남은 일을 그 일지의 다음 할 일로 넘기고 닫음(사용자 2026-12-02)
  bound?: true;            // 완료를 이미 적어 둔 일지에 묶음(새 일지를 만들지 않음, 사용자 2026-12-01 중복 지적). 완료를 풀어도 그 일지는 지우지 않는다
  doneAt?: string;         // 완료를 누른 시각(사용자 2026-11-30 「완료를 누르는 시점으로」). doneOn = 그 시각의 서울 날짜
  log?: "ask" | "made" | "off";   // 끝낸 일을 일지에 넣을지: 물어봄·넣음·뺌(board.ts, 사용자 2026-12-25). 없으면 예전 방식으로 끝낸 것
  doneFor?: string;        // 기한 판정용 처리일(사용자 2026-11-30 검토 결정). 누른 시각은 그대로 두고 판정에만 쓴다(「고침」 표시)
  gotOn?: string;          // 자료 받은 날(반복 업무에 자료 받을 곳이 있을 때)
  parts?: { date: string; entryId: string }[];   // 완료 전에 나눠서 미리 해 둔 날(각각 일지 1건)
  createdAt: string; updatedAt: string; deleted?: true;
  putAt?: string;          // 일지의 putAt 과 같음
}

/** 진행 건의 단계. 회신 기다림이면 who = 기다리는 상대. log = 옮긴 날 일지에 넣을 줄: 없으면 물어볼 것, "made" 넣음, "off" 뺌. */
export const STAGES = ["할 일", "하는 중", "회신 기다림", "끝남"] as const;
export type Stage = (typeof STAGES)[number];
/** ended = 옮긴 직후 기록에서 읽은 단계가 「끝남」이었나(기록과 어긋나게 된 표시를 거르는 데 씀, board.ts). */
export interface StageMark { to: Stage; on: string; at: string; who?: string; log?: "made" | "off"; ended?: true }

export interface PaperWho { dept: string; name: string; title: string; at: string }
export interface Worklog { version: 1; entries: Entry[]; cases: []; reports: Report[]; todos: Todo[]; /** 예전 점검 이력(사안에서만 읽던 것). 더 쓰지 않고 저장된 것만 남긴다. */ checks?: Record<string, unknown>; events?: SiteEvent[]; dismissed?: string[]; routines?: Routine[]; months?: Record<string, MonthInput>;
  /** 사용자가 고친 분야(표현 → 분야). 같은 표현이 다시 나오면 그 분야로 정한다. */
  areaLearn?: Record<string, { area: Area; at: string }>;
  /** 사용자가 고친 업무 구분(표현 → 구분). 같은 표현이 다시 나오면 그 구분으로 정한다(사용자 2026-12-25). */
  kindLearn?: Record<string, { kind: WorkKind; at: string }>;
  /** 사용자가 고친 업무 종류(표현 → 종류). 같은 표현의 일지가 모두 그 종류가 된다(worktype.ts, 사용자 2026-12-25). */
  typeLearn?: Record<string, { type: WorkType; at: string }>;
  /** 고친 이름표 「무엇을 했나」·「왜 시작했나」(표현 → 값, null = 비움). duty.ts, 사용자 2026-12-25. */
  roleLearn?: Record<string, { role: Role | null; at: string }>;
  triggerLearn?: Record<string, { trigger: Trigger | null; at: string }>;
  /** 업무 보고와 대표 보고의 작성·수신에 적는 부서·이름·직함. 한 번 적으면 다음 보고에도 쓴다(사용자 2026-12-25·12-28). 비면 report/who.ts 의 기본값. */
  paper?: Partial<Record<"from" | "to", PaperWho>>;
  /** 진행 건에서 옮긴 단계(할 일 id → 단계). 나중에 옮긴 것이 이긴다(board.ts). */
  stages?: Record<string, StageMark>;
  /** 이달 업무표에서 「안 함」을 누른 제안(제안 이름 → 누른 시각). */
  routineOff?: Record<string, { at: string }>;
  /** 지급요청 번호 → 관리팀 수락완료를 처음 확인한 날(수집한 날, 서울). 사용자 2026-12-01. */
  payApproved?: Record<string, string>;
  /** 지급요청 열쇠 → 대표 승인을 처음 확인한 날(수집한 날, 서울). "" = 기록을 시작할 때 이미 승인돼 있던 것(날짜 모름). 사용자 2026-12-25. */
  paidSeen?: Record<string, string>;
  /** 프로젝트 고유번호 → 관리팀 승인을 처음 확인한 날(목록을 받은 날, 서울). 「미승인」 = 아직, 「모름」 = 처음 볼 때 이미 승인(projreview.ts). 사용자 2026-12-26. */
  projSeen?: Record<string, string>;
  /** 사이트 기록 「안 씀」·「다시 셈」(id → 뺐나, 누른 시각). 안 씀이면 업무 보고에서 빠지고 후보에는 표시만 붙어 남는다. 나중에 누른 것이 이긴다. 없으면 예전 dismissed 목록을 본다(사용자 2026-12-08). */
  evOff?: Record<string, { off: boolean; at: string; /** 그 일을 되돌려서 뺀 것(제출 확정). 본인이 「안 씀」으로 뺀 것과 달리 다시 하면 다시 센다. */ undone?: true }>;
  /** 업무 기록이 없는 평일의 사유(YYYY-MM-DD → 고른 사유, 누른 시각). note = 「기타」에 적은 글, why "" = 지움. 나중에 누른 것이 이긴다(dayoff.ts, 사용자 2026-12-28). */
  dayOff?: Record<string, { why: string; note?: string; at: string }>;
  /** 분개장을 받을 때 앞 자료와 견줘 찾은 고친·지운 전표(사용자 2026-12-09 카드). 분개장엔 고친 시각이 없어 받은 시각(at)으로 남긴다. 일일 업무 보고 아래 본인 화면에만. */
  ledgerEdits?: LedgerEdit[];
}
/** 전표 한 건의 고침·지움. key = 전표 열쇠 YYYYMMDD-NNNNN, was·now = 장부 값 한 줄(voucherText). */
export interface LedgerEdit { at: string; changed: { key: string; was: string; now: string }[]; removed: { key: string; was: string }[] }
/** 받은 시각이 같은 기록은 한 번만. 그 전표의 마지막 기록과 같은 내용이면 뺀다: 매시간 자동 수집에서는 여러 PC가 같은 고침을 저마다 찾는다. */
export function addLedgerEdit(wl: Worklog, x: LedgerEdit): Worklog {
  const had = wl.ledgerEdits ?? [];
  if (had.some((h) => h.at === x.at)) return wl;
  const seen = new Map<string, string>(), id = (v: { was: string; now?: string }) => JSON.stringify([v.was, v.now ?? null]);
  for (const h of had) for (const v of [...h.changed, ...h.removed]) seen.set(v.key, id(v));   // 받은 때 차례라 마지막 것이 남는다
  const fresh = <T extends { key: string; was: string }>(xs: T[]) => xs.filter((v) => seen.get(v.key) !== id(v));
  const e: LedgerEdit = { at: x.at, changed: fresh(x.changed), removed: fresh(x.removed) };
  if (!e.changed.length && !e.removed.length) return wl;
  return { ...wl, ledgerEdits: [...had, e].sort((a, b) => (a.at < b.at ? -1 : 1)) };
}
/** 사이트 기록이 「안 씀」으로 업무 보고에서 빠졌는가. */
export function evDismissed(wl: Pick<Worklog, "evOff" | "dismissed">, id: string): boolean {
  const s = wl.evOff?.[id];
  return s ? s.off : (wl.dismissed ?? []).includes(id);
}
/** 사이트 기록을 「안 씀」(off=true) 또는 「다시 셈」(off=false)으로. */
export function setEvOff(wl: Worklog, ids: string[], off: boolean, now: string): Worklog {
  return { ...wl, evOff: { ...(wl.evOff ?? {}), ...Object.fromEntries(ids.map((id) => [id, { off, at: now }])) } };
}
/** 되돌린 일의 기록을 뺀다. 본인이 이미 「안 씀」으로 뺀 것은 그대로 둔다. */
export function undoEvent(wl: Worklog, id: string, now: string): Worklog {
  return evDismissed(wl, id) ? wl : { ...wl, evOff: { ...(wl.evOff ?? {}), [id]: { off: true, at: now, undone: true } } };
}
/** 되돌려서 빠진 일을 다시 했으면 다시 센다. */
export const redoEvent = (wl: Worklog, id: string, now: string): Worklog => (wl.evOff?.[id]?.undone ? setEvOff(wl, [id], false, now) : wl);
export const emptyWorklog = (): Worklog => ({ version: 1, entries: [], cases: [], reports: [], todos: [] });

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (s: unknown): s is string => typeof s === "string" && DATE.test(s) && normDate(s) !== null;

/** 서버에서 받은 것이 일지 모양인지(모르는 모양이면 쓰지 않는다). */
export function readWorklog(v: unknown): Worklog | null {
  // 겉모양(판·칸 종류)은 서버 저장 검사와 한 함수(server/worklog.mjs goodWorklog, 중복 계산 묶음 11). 줄 안 칸은 화면에서만 본다.
  if (!goodWorklog(v) || !isObj(v) || !Array.isArray(v.entries) || !Array.isArray(v.cases) || !Array.isArray(v.reports)) return null;
  // 옛 저장본의 2월 30일 한 줄 때문에 일지 전체를 잃지 않도록 읽기는 종전 모양을 허용한다.
  // 가져오기와 새 입력은 entryProblems가 줄별로 달력을 검사한다.
  const readable = (s: unknown) => typeof s === "string" && DATE.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
  const ok = v.entries.every((e) => isObj(e) && typeof e.id === "string" && readable(e.date) && typeof e.text === "string" && Array.isArray(e.qty))
    && v.cases.every((c) => isObj(c) && typeof c.id === "string" && typeof c.title === "string")
    && v.reports.every((r) => isObj(r) && typeof r.id === "string" && readable(r.start) && readable(r.end) && Array.isArray(r.items));
  if (!ok) return null;
  return dropCases({ ...(v as unknown as OldLog), reports: (v.reports as Report[]).map((r) => (r.confirmed ? r : storedReport(plainPicks(r)))), todos: (v.todos as OldTodo[] | undefined) ?? [] });
}

/** 저장하는 보고서. 확정 전에는 볼 때마다 지금 일지로 줄을 만들므로(draft.ts freshReport) 줄을 저장하지 않는다: 보고서 줄이 업무일지 파일의 절반 가까이를 차지해 열고 저장할 때마다 오가던 것(2026-12-28).
 *  고친 줄은 남긴다(열쇠가 바뀌면 근거 일지로 찾아 잇는다). 뺀 줄이 있으면 다른 줄도 글 없이 열쇠와 근거만 남긴다: 빼지 않은 줄과 한 줄로 모였는지 가려야 한다(draft.ts followEdits). 이미 글 없이 남긴 줄은 그대로 둔다: 두 PC의 것을 합치는 중간에 떼면 합치는 차례에 따라 남는 줄이 달라진다(다음에 고쳐 저장할 때 떼어진다). 확정본은 그대로. */
export function storedReport(r: Report): Report {
  if (r.confirmed) return r;
  const edits = r.edits ?? {}, all = Object.values(edits).some((e) => e.hide);
  return { ...r, items: r.items.flatMap((x) => (edits[x.key] ? [x] : all || !x.text ? [{ key: x.key, sec: x.sec, text: "", refs: x.refs }] : [])) };
}
/** 예전 연간 「전체 선택」(사용자 카드 2026-12-28 「날짜순 목록에서 체크」로 없앰)의 표시를 떼고, 고른 목록(picks)은 직접 고른 것일 때만 남긴다.
 *  그때는 모두 고른 채 차례를 바꾸거나 하나를 풀면 시스템 차례까지 모두 적었다 → 뺀 것 말고 모든 업무가 적혀 있으면 직접 고른 것이 아니다. 그때의 업무는 함께 저장한 줄에 남아 있다(지금 판은 고친 줄에만 글이 있어 가려진다). 뺀 것(pickOff)은 늘 남는다.
 *  읽을 때(확정 전)와 확정본의 사본을 만들 때 모두 이것을 쓴다. */
export function plainPicks(r: Report): Report {
  const { pickAll, ...rest } = r as Report & { pickAll?: true }, edits = r.edits ?? {}, said = new Set([...(r.picks ?? []), ...(r.pickOff ?? [])]);
  const was = r.kind === "year" && (pickAll || (!r.confirmed && r.items.some((x) => x.text && !edits[x.key]))), works = r.items.filter((x) => x.key.startsWith("s:"));
  if (!was || !r.picks || !works.length || !works.every((x) => said.has(x.key.slice(2)))) return rest;
  const { picks: _p, ...out } = rest;
  return out;
}

/** 예전 「사안」(여러 일지를 묶던 칸)이 있는 저장본. 사용자 카드 2026-12-28 「사안 없애기」. */
type OldCase = { id: string; kind?: WorkKind; endedOn?: string; deleted?: true };
type OldEntry = Entry & { caseId?: string | null };
type OldTodo = Todo & { caseId?: string | null };
type OldLog = Omit<Worklog, "cases" | "entries" | "todos"> & { cases: OldCase[]; entries: OldEntry[]; todos: OldTodo[] };
/** 사안을 풀고 일지·할 일은 그대로 남긴다. 사안에만 있던 뜻(구분, 끝낸 날)은 일지로 옮긴다. 고친 시각은 바꾸지 않는다.
 *  저장본은 모두 readWorklog 를 거치므로 여기 한 곳이면 된다. 빈 cases 칸은 서버 모양 검사(server/worklog.mjs goodWorklog)와 배포 전에 연 화면 때문에 남긴다. */
function dropCases(wl: OldLog): Worklog {
  const cases = new Map(wl.cases.filter((c) => !c.deleted).map((c) => [c.id, c]));
  const waits = new Set(wl.todos.filter((t) => !t.deleted && !t.doneOn && t.fromEntry).map((t) => t.fromEntry));
  const entries = wl.entries.map((old): Entry => {
    if (!("caseId" in old)) return old;
    const { caseId, ...e } = old;
    if (!caseId) return e;
    const c = cases.get(caseId);
    if (!e.kind || e.kind === "정기") e.kind = c?.kind && c.kind !== "정기" ? c.kind : "이슈";
    if (c?.endedOn && !e.endedOn && !e.detail?.result?.trim() && !waits.has(e.id)) e.endedOn = c.endedOn;
    if (e.areaWhy?.startsWith("사안 「")) delete e.areaWhy;
    if (e.kindWhy?.startsWith("사안 「")) delete e.kindWhy;
    return e;
  });
  const out: Worklog = { ...wl, cases: [], entries, todos: wl.todos.map(({ caseId: _c, ...t }) => t) };
  return { ...out, reports: caseReports(out, wl.entries) };
}
/** 확정 전 보고서에서 사안(c:<id>)으로 고른 업무·고친 줄을 그 사안 일지들의 줄기 열쇠로 옮긴다. 뺀 것은 모두 빼고, 고른 것·고친 문장은 하나에만 둔다. 확정본은 그대로. */
function caseReports(wl: Worklog, old: OldEntry[]): Report[] {
  const isCase = (k: string) => /^(?:[a-z]:)?c:/.test(k), hit = (r: Report) => !r.confirmed && [...(r.picks ?? []), ...(r.pickOff ?? []), ...Object.keys(r.edits ?? {})].some(isCase);
  if (!wl.reports.some(hit)) return wl.reports;
  const keys = threadKeys(wl), mine = new Map<string, Entry[]>();
  for (const e of old) if (e.caseId && !e.deleted) mine.set(e.caseId, [...(mine.get(e.caseId) ?? []), e]);
  const of = (k: string, ok: (e: Entry) => boolean = () => true) => [...new Set([...(mine.get(k.slice(2)) ?? [])].sort(entryOrder).filter(ok).map((e) => keys.get(e.id)!))];
  const open = (ks: string[], f: (k: string) => string[]) => [...new Set(ks.flatMap((k) => (isCase(k) ? f(k) : [k])))];
  // 고른 사안은 그중 하나로만: 모두 옮기면 고른 업무 몇 건이 수십 건으로 늘어 한 쪽을 다 차지한다. 가장 여러 날 이어진 것, 같으면 결과를 적은 것, 그다음 나중 것.
  const size = (k: string) => { const es = wl.entries.filter((e) => keys.get(e.id) === k); return es.length * 2 + Number(es.some((e) => e.detail?.result?.trim())); };
  const main = (xs: string[]) => xs.reduce<string[]>((a, x) => (a.length && size(a[0]!) > size(x) ? a : [x]), []);
  return wl.reports.map((r) => {
    if (!hit(r)) return r;
    const edits: Report["edits"] = Object.fromEntries(Object.entries(r.edits ?? {}).filter(([k]) => !isCase(k)));
    for (const [k, e] of Object.entries(r.edits ?? {}).filter(([k]) => isCase(k))) {
      const at = k.indexOf("c:"), refs = r.items.find((x) => x.key === k)?.refs, to = of(k.slice(at), (e) => !refs || refs.includes(e.id)).map((t) => k.slice(0, at) + t).filter((t) => !edits[t]);
      if (!to.length) edits[k] = e;   // 옮길 줄이 없으면 그대로 남긴다(「근거가 없어진 수정한 줄」)
      for (const t of e.hide ? to : to.slice(0, 1)) edits[t] = e;
    }
    return { ...r, edits, ...(r.picks ? { picks: open(r.picks, (k) => main(of(k, (e) => e.date >= r.start && e.date <= r.end))) } : {}), ...(r.pickOff ? { pickOff: open(r.pickOff, (k) => of(k)) } : {}) };
  });
}

/** 번호가 줄에서 정해지는 것(확인할 줄) 넣기: 같은 번호가 있으면 바꿔 넣는다(두 창에서 같은 줄을 넣어도, 지웠다 다시 넣어도 한 건).
 *  처음 넣는 것에는 putAt 을 남긴다: 다른 창이 늦게 넣은 것이 그 사이 고친 것을 덮지 않게(newer). 여기 있던 것을 바꿔 넣는 것은 보고 정한 것이라 남기지 않는다. */
export const putIn = <T extends { id: string; updatedAt: string; putAt?: string }>(rows: readonly T[], x: T): T[] =>
  rows.some((y) => y.id === x.id) ? rows.map((y) => (y.id === x.id ? x : y)) : [...rows, { ...x, putAt: x.updatedAt }];
export const putRow = (wl: Worklog, e: Entry): Worklog => ({ ...wl, entries: putIn(wl.entries, e) });
/** 같은 번호의 두 줄 가운데 남길 것: 넣기만 한 줄보다 손댄 줄, 손댄 줄끼리는 나중에 고친 줄, 넣기만 한 줄끼리는 먼저 넣은 줄(같으면 b). */
export function newer<T extends { updatedAt: string; putAt?: string }>(a: T, b: T): T {
  const raw = (x: T) => x.putAt === x.updatedAt;
  if (raw(a) !== raw(b)) return raw(a) ? b : a;
  return a.updatedAt === b.updatedAt || b.updatedAt > a.updatedAt !== raw(a) ? b : a;
}
/** 할 일 합치기: 줄은 newer 대로. 일지에 넣을지 답한 것(같은 때 끝낸 것끼리, 넣음 > 뺌 > 아직)과 이어진 일지(parts)는 양쪽 것을 모두 남긴다.
 *  답하기는 고친 시각을 바꾸지 않는다(board.ts): 늦은 답이 그 사이 고치거나 다시 연 할 일을 덮지 않고, 고친 할 일이 답을 지우지도 않는다. */
export function mergeTodo(a: Todo, b: Todo): Todo {
  const w = newer(a, b), o = w === a ? b : a, said = (x: Todo) => (x.log === "made" ? 2 : x.log === "off" ? 1 : 0), have = new Set((w.parts ?? []).map((p) => p.entryId));
  const more = (o.parts ?? []).filter((p) => !have.has(p.entryId)), ans = w.log && w.doneAt && w.doneAt === o.doneAt && said(o) > said(w);
  return !ans && !more.length ? w : { ...w, ...(ans ? { log: o.log, ...(o.entryId ? { entryId: o.entryId } : {}), ...(o.bound ? { bound: o.bound } : {}) } : {}),
    ...(more.length ? { parts: [...(w.parts ?? []), ...more].sort((x, y) => (`${x.date}|${x.entryId}` < `${y.date}|${y.entryId}` ? -1 : 1)) } : {}) };
}

const LINK_HOSTS = ["mail.google.com", "drive.google.com", "docs.google.com"];
/** 메일·드라이브 원본 링크: 구글 https 주소만, 그 밖은 "". 읽을 때(inbox.ts)와 화면에 적을 때(uiParts srcLink) 같이 거른다. */
export const srcUrl = (v: unknown): string => { try { const u = new URL(String(v)); return u.protocol === "https:" && LINK_HOSTS.includes(u.host) ? u.href : ""; } catch { return ""; } };

/** 저장 전 검사: 꼭 필요한 칸만. 고칠 말을 돌려준다(없으면 빈 배열). */
export function entryProblems(e: Pick<Entry, "date" | "area" | "text" | "qty"> & { detail?: Detail }, today?: string): string[] {
  const p: string[] = [];
  if (!isDate(e.date)) p.push("달력에 있는 날짜를 YYYY-MM-DD로 넣으세요.");
  if (!(AREAS as readonly string[]).includes(e.area)) p.push("업무 분야를 선택하세요.");
  if (!e.text.trim()) p.push("오늘 한 일을 입력하세요.");
  for (const q of e.qty) if (!q.item.trim() || !q.unit.trim() || !Number.isFinite(q.amount) || q.amount < 0) p.push("처리량은 항목·수량(0 이상)·단위를 모두 넣으세요.");
  const d = e.detail;
  if (d?.resultDate && !isDate(d.resultDate)) p.push("결과 확인일을 YYYY-MM-DD로 넣으세요.");
  if (d?.resultDate && today && d.resultDate > today) p.push("결과 확인일은 오늘 뒤 날짜로 입력할 수 없습니다.");
  if (d?.resultDate && !d.result?.trim()) p.push("결과 확인일이 있으면 확인된 결과도 입력하세요.");
  if ([d?.next, ...(d?.nextMore ?? [])].some((x) => x?.due && !isDate(x.due))) p.push("다음 조치 기한을 YYYY-MM-DD로 넣으세요.");
  for (const x of d?.evidence ?? []) if (x.mail && (!isDate(x.mail.date) || !x.mail.who.trim() || !x.mail.subject.trim() || !x.mail.gist.trim())) p.push("메일 근거는 날짜·상대·제목·요지를 모두 입력하세요(대표가 읽는 칸입니다).");
  if ([d?.next, ...(d?.nextMore ?? [])].some((x) => x && !x.what.trim() && x.due)) p.push("다음 할 일 기한만 있고 할 일이 비었습니다.");
  if (d?.decision && (!d.decision.by.trim() || !isDate(d.decision.date))) p.push("경영진 결정은 결정한 사람과 날짜를 넣으세요.");
  if (d?.impact && !(IMPACTS as readonly string[]).includes(d.impact.type)) p.push("효과 유형을 선택하세요.");
  if (d?.impact?.type === "기타" && !d.impact.other?.trim()) p.push("「기타」 효과를 직접 입력하세요.");
  if (d?.toldOn && !isDate(d.toldOn)) p.push("대표께 알린 날을 YYYY-MM-DD로 넣으세요.");
  if (d?.askedOn && !isDate(d.askedOn)) p.push("대표가 묻거나 지시한 날을 YYYY-MM-DD로 넣으세요.");
  if (d?.trigger && !(TRIGGERS as readonly string[]).includes(d.trigger)) p.push("계기를 선택하세요.");
  if (d?.impact?.amount != null && (!Number.isFinite(d.impact.amount) || d.impact.amount < 0)) p.push("금액은 0 이상 숫자로 넣으세요.");
  if (d?.impact?.amount != null && !d.impact.basis?.trim() && !d.evidence?.length) p.push("금액은 어느 원자료 값인지(근거)를 함께 입력하세요.");
  if (d?.impact && MONEY_IN.includes(d.impact.type) && d.impact.amount != null && !d.impact.status) p.push("금액이 결정인지 확정인지 선택하세요.");
  if (d?.impact?.status === "확정" && !d.evidence?.some((x) => x.key?.id.trim())) p.push("확정 금액은 근거 번호(입금 전표·세금 신고 등)를 함께 넣으세요.");
  const r = (e as { redo?: Redo }).redo;
  if (r && !(REDO_CAUSES as readonly string[]).includes(r.cause)) p.push("다시 작업 원인을 선택하세요.");
  return [...new Set(p)];
}

export function newId(prefix: string, now: Date, rnd: () => number = Math.random): string {
  return `${prefix}${now.getTime().toString(36)}${Math.floor(rnd() * 36 ** 4).toString(36).padStart(4, "0")}`;
}
