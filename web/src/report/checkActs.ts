// 점검 줄마다 그 자리에서 처리(사용자 2026-12-02 「점검을 했으면 처리를 바로 할 수 있게」, 결정 카드 「표대로 전부」).
// 줄에 붙는 숨은 칸(밑줄로 시작, 표에는 안 보임):
//   _fix   "종류|열쇠"  잇기·짝 고르기·날짜·금액(예전부터, ownPage 고르기 창)
//   _seen  열쇠, _sig 그때 값  [확인함] — 장부·원자료는 그대로, 이 줄만 점검에서 내린다. 값(_sig)이 바뀌면 다시 나온다.
//   _todo  할 일 제목  [할 일로] — 위하고·인트라넷에서만 고칠 수 있는 건을 업무일지 할 일로 넘긴다.
//   _look  열쇠  [보기] — 그 건의 원자료(장부 줄 등)를 창으로 본다(fixOptions.subjects["look|열쇠"]).
//   _collect 1  [지금 모으기] — 확장으로 다시 받으면 풀리는 건.
//   _upload 자료 종류  [파일 올리기] — 그 자리에서 파일을 올린다.
//   _reopen 열쇠  [다시 열기] — 시스템이 스스로 끝낸 건을 본인이 다시 연다(「다시 엶」 표시로 저장, 저절로 다시 닫지 않음).
//   _info  1  참고 줄: 이 줄만 남아도 점검은 통과로 본다(확인함으로 다른 줄을 다 내렸을 때).
// 계산(숫자)은 바꾸지 않는다. 확인함은 점검 표시만 내린다.
import type { Check } from "./model";
import { openFails } from "../calc/advice";
import { isSeen, type CheckFixes } from "../calc/fixes";
import { cnt } from "../calc/money";
import { KIND_NAMES } from "../calc/freshness";

type Row = NonNullable<Check["rows"]>[number];

/** 시스템이 스스로 끝낸 것을 까닭과 함께 남기는 점검 줄 제목(판단 구조 3단계). 처리할 것으로 세지 않는다. */
export const AUTO_DONE = "시스템이 스스로 끝낸 것";
/** 묻지 않고 지켜보거나 판단하지 못한 대상을 까닭과 함께 보이는 점검 줄 제목(판단 구조 4단계). */
export const WATCHING = "지켜보는 중·판단 못 함";
/** 점검 줄을 업무일지 할 일로 넘기는 단추 이름(제안서 9번: 「할 일」 화면의 할 일과 헷갈리지 않게). */
export const TODO_LABEL = "일지 할 일로", TODO_HAVE = "일지 할 일에 있음";
/** 확인함 칸 묶음(줄에 펼쳐 넣는다). label 은 「직접 정한 것」에 보일 이름. */
export function seenCols(labels: Record<string, string>, key: string, sig: string | number, label: string, more: { todo?: string; look?: boolean } = {}): Row {
  labels[key] = label;
  return { _seen: key, _sig: String(sig), ...(more.todo ? { _todo: more.todo } : {}), ...(more.look ? { _look: key } : {}) };
}

/** 줄이 없는데 통과가 아닌 점검: 점검 전체를 한 줄로 두어 [확인함]·[지금 모으기] 등을 붙인다. 내용(detail)이 바뀌면 다시 나온다. */
export function checkLevelRow(c: Check, labels: Record<string, string>, extra: Row = {}): Row {
  // 열쇠는 점검 이름(title, 화면 글은 label), 값은 내용(detail). 이름·내용 글을 바꾸면 저장된 확인함을 calc/fixes.ts SEEN_MOVES 로 옮긴다.
  return { 내용: "이 점검 전체", ...seenCols(labels, `chk:${c.title}`, c.detail, `점검 「${c.label ?? c.title}」`), ...extra };
}

/** 다시 모으면 풀리는 점검(이름 앞머리로 고른다): 줄이 없을 때 [지금 모으기]를 붙인다. 점검 이름을 바꾸면 여기도 함께. */
export const isCollectCheck = (title: string) => /^(분개장 최신 여부|수집 행 수|빠진 행 · |내년 인트라넷 목록|지급 요청 상세)/.test(title);

/**
 * 확인함으로 표시한 줄을 내린다. 내린 줄이 있고 남은 줄이 모두 참고(_info)면 그 점검은 통과로 본다.
 * 내린 수는 내용 끝에 붙인다(「직접 정한 것」에서 되돌릴 수 있음).
 */
export function applySeen(checks: Check[], fx: CheckFixes): Check[] {
  return checks.map((c) => {
    if (!c.rows?.length) return c;
    const keep = c.rows.filter((r) => !(typeof r._seen === "string" && isSeen(fx, r._seen, String(r._sig ?? ""))));
    const hidden = c.rows.length - keep.length;
    if (!hidden) return c;
    const done = c.status !== "ok" && keep.every((r) => r._info);
    const tail = ` · 확인함으로 내린 ${cnt(hidden)}건(「직접 정한 것」에서 되돌림)`;
    const out: Check = { ...c, status: done ? "ok" : c.status, detail: (done ? `남은 것 없음. 원래: ${c.detail}` : c.detail) + tail, rows: keep };
    // 짧은 설명(화면용)에는 첫 줄 끝에 확인함 수만 붙인다.
    if (c.brief) { const [h, ...r] = c.brief.split("\n"); out.brief = [`${done ? "남은 것 없음 · " : ""}${h} · 확인함 ${cnt(hidden)}건`, ...r].join("\n"); }
    if (!keep.length) delete out.rows;
    return out;
  });
}

/** 「직접 정한 것」에 보일 확인함 대상 이름. 지금 자료에 없는 열쇠는 앞머리로 이름을 짓는다. */
export function seenName(key: string, labels: Record<string, string>): string {
  if (labels[key]) return labels[key]!;
  const [head, ...rest] = key.split(":"), tail = rest.join(":");
  const NAMES: Record<string, string> = { gap: KIND_NAMES.gap, notplan: "자금계획에 없는 지급 요청", unplanned: "계획에 없던 실제 입출금", nodept: "부서 없는 손익 전표", noproj: "프로젝트 코드 없는 전표",
    apnoplan: "자금계획 없는 미지급 거래처", minus: KIND_NAMES.minus, prepaid: KIND_NAMES.prepaid, slow: "입금이 늦은 거래처", nointra: "인트라넷에 없는 장부 프로젝트", novouchers: "장부에 전표 없는 프로젝트", nodate: "지급요청일 없는 요청", old: "예전 인트라넷 대조", unread: "못 읽은 지급 요청 상세", chk: "점검" };
  return `${NAMES[head!] ?? head} ${tail}`.trim();
}

/** 보류한 점검의 줄은 첫 화면에 내지 않는다. 다시 모으기·파일 업로드 줄은 자료를 새로 받는 일이라 남긴다. */
export const heldCheck = (c: Pick<Check, "held">, row: Record<string, unknown>): boolean => !!c.held && !row._collect && !row._upload;

/** 자료를 모으기 전에 이미 알던 불일치(보류로 가려 둔 것 포함). */
export const knownFails = (checks: readonly Check[]): Set<string> => new Set(checks.filter((c) => c.status === "fail" || c.heldFail).map((c) => c.title));
/** 모은 뒤 새로 생긴 불일치 수. 보류가 풀려 다시 나온 옛 불일치는 새 문제가 아니다. 넓은 점검이 전부터 어긋났어도 좁은 점검이 새로 어긋나면 새 문제다. */
export const newFails = (checks: readonly Check[], known: ReadonlySet<string>): number => openFails(checks.filter((c) => !known.has(c.title))).length;
/** 메뉴·탭 옆 점검 표시: 불일치가 있으면 그 수, 없고 보류만 있으면 보류 수. 설명은 둘 다. */
export function checkBadge(checks: readonly Check[]): { text: string; title: string } {
  const f = openFails(checks).length, h = checks.filter((c) => c.held).length;
  return { text: f ? `불일치 ${cnt(f)}개` : h ? `보류 ${cnt(h)}개` : "", title: [f ? `불일치 점검 ${cnt(f)}개` : "", h ? `판단 보류 ${cnt(h)}개` : ""].filter(Boolean).join(" · ") };
}
