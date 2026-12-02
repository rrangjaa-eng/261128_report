// 점검 줄마다 그 자리에서 처리(사용자 2026-12-02 「점검을 했으면 처리를 바로 할 수 있게」, 결정 카드 「표대로 전부」).
// 줄에 붙는 숨은 칸(밑줄로 시작, 표에는 안 보임):
//   _fix   "종류|열쇠"  잇기·짝 고르기·날짜·금액(예전부터, ownPage 고르기 창)
//   _seen  열쇠, _sig 그때 값  [확인함] — 장부·원자료는 그대로, 이 줄만 점검에서 내린다. 값(_sig)이 바뀌면 다시 나온다.
//   _todo  할 일 제목  [할 일로] — 위하고·인트라넷에서만 고칠 수 있는 건을 업무일지 할 일로 넘긴다.
//   _look  열쇠  [보기] — 그 건의 원자료(장부 줄 등)를 창으로 본다(fixOptions.subjects["look|열쇠"]).
//   _collect 1  [지금 모으기] — 확장으로 다시 받으면 풀리는 건.
//   _upload 자료 종류  [파일 올리기] — 그 자리에서 파일을 올린다.
//   _info  1  참고 줄: 이 줄만 남아도 점검은 통과로 본다(확인함으로 다른 줄을 다 내렸을 때).
// 계산(숫자)은 바꾸지 않는다. 확인함은 점검 표시만 내린다.
import type { Check } from "./model";
import { isSeen, type CheckFixes } from "../calc/fixes";

type Row = NonNullable<Check["rows"]>[number];

/** 확인함 칸 묶음(줄에 펼쳐 넣는다). label 은 「직접 정한 것」에 보일 이름. */
export function seenCols(labels: Record<string, string>, key: string, sig: string | number, label: string, more: { todo?: string; look?: boolean } = {}): Row {
  labels[key] = label;
  return { _seen: key, _sig: String(sig), ...(more.todo ? { _todo: more.todo } : {}), ...(more.look ? { _look: key } : {}) };
}

/** 줄이 없는데 통과가 아닌 점검: 점검 전체를 한 줄로 두어 [확인함]·[지금 모으기] 등을 붙인다. 내용(detail)이 바뀌면 다시 나온다. */
export function checkLevelRow(c: Check, labels: Record<string, string>, extra: Row = {}): Row {
  return { 내용: "이 점검 전체", ...seenCols(labels, `chk:${c.title}`, c.detail, `점검 「${c.title}」`), ...extra };
}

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
    const tail = ` · 확인함으로 내린 ${hidden.toLocaleString("ko-KR")}건(「직접 정한 것」에서 되돌림)`;
    const out: Check = { ...c, status: done ? "ok" : c.status, detail: (done ? `남은 것 없음. 원래: ${c.detail}` : c.detail) + tail, rows: keep };
    if (!keep.length) delete out.rows;
    return out;
  });
}

/** 「직접 정한 것」에 보일 확인함 대상 이름. 지금 자료에 없는 열쇠는 앞머리로 이름을 짓는다. */
export function seenName(key: string, labels: Record<string, string>): string {
  if (labels[key]) return labels[key]!;
  const [head, ...rest] = key.split(":"), tail = rest.join(":");
  const NAMES: Record<string, string> = { notplan: "자금계획에 없는 지급 요청", unplanned: "계획에 없던 실제 입출금", nodept: "부서 없는 손익 전표", noproj: "프로젝트 코드 없는 전표",
    apnoplan: "자금계획 없는 미지급 거래처", slow: "입금이 늦은 거래처", nointra: "인트라넷에 없는 장부 프로젝트", old: "예전 인트라넷 대조", unread: "못 읽은 지급 요청 상세", chk: "점검" };
  return `${NAMES[head!] ?? head} ${tail}`.trim();
}

/**
 * 사용자에게 알리는 점검(사용자 2026-12-02 「사용자가 점검할 일이 최대한 없게」): 자료를 못 받았거나 장부가 위하고 시산표와 안 맞을 때뿐이다.
 * 이때는 프로젝트 비교·대표 보고·법인세 예상 숫자 전부를 믿을 수 없다. 그 밖의 점검은 시스템이 규칙대로 처리한 기록(참고)이라 알리지 않고 묻지 않는다.
 */
const MUST = /^(시산표와 계정 잔액|분개장 최신 여부|받은 줄 수|못 읽은 줄|빠진 줄 · )/;
export const mustCheck = (c: { title: string; status: string }): boolean => c.status !== "ok" && MUST.test(c.title);
/** 계산 점검 id 로 같은 판정(조언용). */
export const MUST_IDS = new Set(["trial-balance", "freshness", "count-match"]);
