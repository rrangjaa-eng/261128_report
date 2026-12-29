// 「그 밖의 할 일」(#today/todo) 목록의 판단 한 곳(판단 구조 2단계, 2026-12-25). 예전에는 화면을 그리는 main.ts 안에서 조건을 따졌다.
// 들어온 값만 보는 계산이라 시험할 수 있고, 목록과 확인표 아래 건수가 모두 이 결과(items)를 읽는다.
// 대상마다 상태와 까닭이 남는다(calc/judge.ts). 장부·자금 쪽 판단은 모델이 이미 한 것(model.judged)을 그대로 잇는다.
import { ask, done, unsure, watch, type Judgement, type Verdict } from "./calc/judge";
import { LOAN_STATE_LABEL } from "./calc/loans";
import { heldBy, sameAsHold, SAME_AS_HOLD } from "./calc/freshness";
import { FIX_NAMES, isFixKind } from "./calc/fixes";
import { hitWonHead, amt, cnt, wonT } from "./calc/money";
import { toIso, mdKo } from "./calc/util";
import { chkRef } from "./report/format";
import { heldCheck, TODO_HAVE, TODO_LABEL } from "./report/checkActs";
import type { Check, ReportModel } from "./report/model";
import { gapNote } from "./summary";
import { adviceTodos, gapToJudge, projectGapTodos, type HomeGroup, type TodayAct, type TodayItem } from "./today";
import { nextTodoKey } from "./worklog/todos";
import type { lateNexts } from "./worklog/measures";
import type { Todo } from "./worklog/model";

export interface HomeIn {
  /** 오늘 YYYY-MM-DD(서울) */
  today: string;
  model: ReportModel | null | undefined;
  /** 팀 → 올해 매출 목표(본인 입력) */
  targets: Record<string, unknown> | null | undefined;
  /** 그 출금일의 이체 파일을 이미 만들었는지(업무일지 기록) */
  madeTransfer: (payDate: string) => boolean;
  /** 그 출금일에 낼 지급 가운데 만든 이체 파일에 같은 금액으로 들어 있지 않은 수(transfer/ui.ts left). 계좌를 아직 못 읽어 모르면 null. */
  transferLeft: (payDate: string) => number | null;
  closing: { lawNeeds: number; planConfirmed: boolean; planYear: number } | null;
  /** 30일 안에 낼 세금(closing/taxes.ts soonOf). 결산 자료가 없으면 null. */
  taxes: readonly { id: string; date: string; label: string; amount: number | null; state: string }[] | null;
  /** 업무일지의 열린 할 일과 기한 지난 다음 조치 */
  todos: readonly Todo[]; lateNexts: ReturnType<typeof lateNexts>;
}
export interface HomeJudgement extends Judgement { /** 첫 화면에 올린 줄. 「물어볼 것」인데 없으면 묶음 줄(「n건 더」)에 든 것. */ item?: TodayItem }
export interface Home { judged: HomeJudgement[]; items: TodayItem[]; notes: Partial<Record<HomeGroup, string>> }

type Row = NonNullable<Check["rows"]>[number];
const txt = (v: unknown) => (typeof v === "string" ? v : "");
/** 점검 줄의 처리 종류: 고치기 종류, 없으면 확인함 열쇠 앞머리, 다시 모으기, 파일 올리기. 처리할 방법이 없는 줄은 빈 글자. */
const rowKind = (r: Row) => { const fx = txt(r._fix), kind = fx ? fx.split("|")[0]! : txt(r._seen) ? txt(r._seen).split(":")[0]! : r._collect ? "collect" : r._upload ? "upload" : ""; return fx && !isFixKind(kind) ? "" : kind; };
/** 처리 종류마다 첫 화면에 한 줄씩 올리는 수. 나머지는 점검마다 「n건 더」 한 줄(docs/RULES.md 10절). */
const PER_KIND = 3;

/** 점검에서 바로 처리할 건 한 줄(사용자 2026-12-02 「점검을 했으면 처리를 바로」): 점검 줄을 펼친 건별 표의 단추를 그대로. */
export function checkItem(c: Check, r: Row, kind: string, have: ReadonlySet<string>): TodayItem {
  const fx = txt(r._fix), seen = txt(r._seen), whole = r.내용 === "이 점검 전체";
  // 할 일 제목: 그 줄의 보이는 칸 앞 3개(날짜·거래처·금액 등). 점검 전체 한 줄이면 점검 이름.
  const cells = Object.entries(r).filter(([k, v]) => !k.startsWith("_") && (typeof v === "number" || (typeof v === "string" && v.trim())));
  const vis = cells.slice(0, 3)
    .map(([, v]) => (typeof v === "number" ? amt(v) : String(v)));
  const what = whole ? `점검 「${c.label ?? c.title}」` : vis.length ? vis.join(" · ") : undefined;
  const sig = String(r._sig ?? ""), todoKey = seen || fx, acts: TodayAct[] = [], here = `#own/${chkRef(c.title)}`;
  if (fx && isFixKind(kind)) acts.push({ label: FIX_NAMES[kind].act, fix: fx });
  if (r._collect) acts.push({ label: "지금 모으기", own: { act: "collect", key: "" } });
  if (r._upload) acts.push({ label: "파일 업로드", hash: here, now: true });
  if (r._look) acts.push({ label: "보기", own: { act: "look", key: String(r._look), sig, todo: String(r._todo ?? "") } });
  else if (seen) acts.push({ label: "확인함", own: { act: "seen", key: seen, sig } });
  if (r._todo) acts.push(have.has(todoKey) ? { label: TODO_HAVE, own: { act: "todo", key: todoKey }, off: true } : { label: TODO_LABEL, own: { act: "todo", key: todoKey, todo: String(r._todo) } });
  acts.push({ label: "해당 행 보기", hash: here });
  // 할 일 제목 앞머리 = 수정 종류 이름(calc/fixes FIX_NAMES 한 곳). 확인함(seen)은 여러 점검에 쓰여 그 점검 이름 + 「확인」.
  const head = !fx ? "" : kind === "seen" ? `${c.label ?? c.title} 확인` : isFixKind(kind) ? FIX_NAMES[kind].name : kind;
  // 줄을 펴면 그 줄의 보이는 칸 전부(점검 전체 한 줄이면 까닭 전문). 걸린 금액 칸은 점검 표와 같다(calc/money hitWonHead). 모르면 빈칸.
  const wonCol = hitWonHead(cells.map(([k]) => k)), won = wonCol ? r[wonCol] : undefined, money = typeof won === "number" ? won : undefined;
  const facts: [string, string][] = whole ? c.detail.split("\n").filter(Boolean).map((l) => ["까닭", l]) : cells.map(([k, v]) => [k, typeof v === "number" ? amt(v) : String(v)]);
  return { id: `fix-${fx || seen || c.title}`, ...(money === undefined ? {} : { amt: Math.abs(money) }), facts, kind: "점검", title: fx ? `${head}: ${what ?? fx.slice(kind.length + 1)}` : `${what ?? c.label ?? c.title}`,
    sub: whole ? (c.brief ?? c.detail).split("\n")[0]!.slice(0, 80) : c.label ?? c.title, level: "확인", acts };
}

/** 열쇠가 같은 줄(한 전표의 같은 계정 두 줄 등)은 둘째부터 번호를 붙인다. 줄 이름이 같으면 하나를 눌러도 둘 다 펴진다. */
export function uniqueIds(items: readonly TodayItem[]): TodayItem[] {
  const n = new Map<string, number>();
  return items.map((x) => { const k = (n.get(x.id) ?? 0) + 1; n.set(x.id, k); return k > 1 ? { ...x, id: `${x.id}~${k}` } : x; });
}

type LoanRow = NonNullable<ReportModel["loans"]>[number];
/** 차입금 만기일(점검 2026-12-02): 잔액이 남았는데 만기일을 모르거나, 차입금현황 만기가 지났거나, 연장 예정으로 넣은 날짜가 지났으면 묻는다.
 *  지난 만기에 잔액이 남았다는 말은 장부 잔액으로 하는 것이라 분개장이 보류면 하지 않는다(만기일을 모르는 것·연장 예정은 입력 값 이야기라 그대로). */
function judgeLoan(x: LoanRow, today: string, held: boolean): Verdict {
  if (!(x.balance > 0)) return done("loan-paid", "장부 잔액이 없습니다.");
  if (x.payoff && x.payoff >= today) return watch("loan-payoff", `자금계획에 ${x.payoff} 상환이 잡혀 있습니다.`);
  if (!x.due) return ask("loan-no-due", "만기일을 알 수 없습니다. 연장된다고 보고 자금 전망에 상환을 넣지 않았습니다.");
  if (x.due >= today) return watch("loan-before-due", `만기(${x.due}) 전입니다.`);
  if (x.dueFrom !== "입력") return held ? unsure("held", "분개장이 판단 보류라 만기 뒤 잔액이 남았는지 알 수 없습니다.") : ask("loan-overdue", `차입금현황 만기(${x.due})가 지났는데 잔액이 남아 있습니다. 새 만기일을, 갚을 차입금이면 「만기 상환 예정」과 상환일을 넣어 주세요.`);
  if (x.dueState === "예정") return ask("loan-extend", `연장 예정으로 넣은 만기(${x.due})가 지났습니다. 연장이 끝났으면 새 만기일을 넣고 「${LOAN_STATE_LABEL.완료}」으로 바꿔 주세요.`);
  if (x.dueState === "상환") return held ? unsure("held", "분개장이 판단 보류라 상환 예정일 뒤 잔액이 남았는지 알 수 없습니다.") : ask("loan-repay", `상환 예정일(${x.due})이 지났는데 장부에 잔액이 남아 있습니다. 상환 전표를 확인하거나 새 상환일을 넣어 주세요.`);
  return done("loan-answered", `만기(${x.due})를 직접 입력했습니다.`);
}

export function judgeHome(inp: HomeIn): Home {
  const { today: t, model: m, closing: cl } = inp;
  const judged: HomeJudgement[] = [...(m?.judged ?? [])], items: TodayItem[] = [];
  /** 대상 하나의 판단을 적고, 「물어볼 것」이면 줄을 올린다. */
  const put = (topic: string, target: string, name: string, v: Verdict, item?: () => TodayItem, to = items) => {
    const j: HomeJudgement = { topic, target, name, ...v };
    if (v.state === "물어볼 것" && item) to.push((j.item = item()));
    judged.push(j);
  };
  const noModel = unsure("no-data", "분개장을 받지 않았습니다."), noClosing = unsure("no-data", "결산 자료가 없습니다.");

  // 점검 줄을 먼저 정한다: 제 줄이 하나라도 올라온 점검은 「맞지 않습니다」 문장을 또 올리지 않는다(놓이는 자리는 아래 그대로).
  const fromChecks: TodayItem[] = [], told = new Set<string>(), holds = m?.holds ?? [];
  const per: Record<string, number> = {}, rest = new Map<Check, number>(), have = new Set(inp.todos.map((x) => x.fromCheck ?? "").filter(Boolean));
  for (const c of m?.checks ?? []) {
    if (c.status === "ok") continue;   // 통과한 점검은 점검 하나로 이미 「끝남」(model.judged)
    const same = sameAsHold(c, holds);
    (c.rows ?? []).forEach((r, i) => {
      const kind = rowKind(r), at = `${c.title}|${i + 1}`, name = c.label ?? c.title;
      if (same) return put("점검 줄", at, name, unsure("held", SAME_AS_HOLD));
      if (heldCheck(c, r)) return put("점검 줄", at, name, unsure("held", c.held!));
      if (!kind) return put("점검 줄", at, name, r._info ? done("info", "참고로 보이는 줄입니다.") : unsure("no-act", "여기서 바로 처리할 방법이 없는 줄입니다. 점검 화면에서 보입니다."));
      const v = ask(`row-${kind}`, "점검에서 바로 처리할 건입니다.");
      if ((per[kind] = (per[kind] ?? 0) + 1) > PER_KIND) { rest.set(c, (rest.get(c) ?? 0) + 1); return put("점검 줄", at, name, v); }
      told.add(chkRef(c.title));
      put("점검 줄", at, name, v, () => checkItem(c, r, kind, have), fromChecks);
    });
  }
  // 줄이 하나도 못 올라온 점검은 문장이 있으면 문장 한 줄, 없으면 「n건 더」 한 줄.
  const said = new Set((m?.advice ?? []).map((a) => a.ref).filter((ref) => !told.has(ref)));
  for (const [c, n] of rest) if (!said.has(chkRef(c.title))) fromChecks.push({ id: `fixmore-${c.title}`, kind: "점검", title: `${c.label ?? c.title}: 바로 처리할 건 ${cnt(n)}건 더`, level: "참고", acts: [{ label: "해당 행 보기", hash: `#own/${chkRef(c.title)}` }] });
  const adv = adviceTodos(m, t, told);
  items.push(...adv.items);

  const pd = m?.fourWeeks.payDate ?? "";
  const madePay = !!pd && inp.madeTransfer(pd), leftPay = madePay ? inp.transferLeft(pd) : 0;
  put("대량이체", pd || "출금일", "이번 금요일 이체 파일", !m ? noModel : !m.payouts.some((x) => x.checked) ? done("no-payout", "이번 금요일에 나갈 건이 없습니다.")
    : pd < t ? done("pay-past", "출금일이 지났습니다.") : leftPay === null ? unsure("pay-unread", "거래처 계좌를 아직 읽지 못해 이체 파일에 빠진 지급이 있는지 모릅니다.") : leftPay ? ask("pay-left", `이체 파일을 만들었지만 파일에 없는 지급이 ${cnt(leftPay)}건 있습니다.`) : madePay ? done("pay-made", "파일에 넣을 수 있는 지급은 모두 이체 파일에 있습니다.") : ask("pay-file", "이체 파일을 아직 만들지 않았습니다."),
    () => ({ id: "pay", kind: "자금", title: `${mdKo(pd)} 출금 대량이체 파일`, sub: leftPay ? `이체 파일을 만들었지만 파일에 없는 지급이 ${cnt(leftPay)}건 있습니다. 나중에 더해졌거나 금액이 바뀐 지급, 또는 나누기·기본 계좌를 정해야 하거나 파일에서 뺀 지급입니다.` : "출금할 건을 확인하고 이체 파일을 만듭니다.", due: pd, acts: [{ label: "대량이체 파일", hash: "#money/pay" }] }));

  put("세법 기준", "law", "법인세 세율·한도", !cl ? noClosing : cl.lawNeeds ? ask("law-needs", `확인할 기준이 ${cnt(cl.lawNeeds)}개 있습니다.`) : done("law-ok", "모두 확인했습니다."),
    () => ({ id: "law", kind: "세금", title: `세법 기준 ${cnt(cl!.lawNeeds)}개 확인`, sub: "법인세 계산에 사용하는 세율·한도 값입니다. 숫자 항목으로 바로 수정합니다.", level: "확인", acts: [{ label: "확인하기", hash: "#closing/law" }] }));

  if (!inp.taxes) put("세금 납부", "taxes", "세금 납부", noClosing);
  for (const x of inp.taxes ?? []) put("세금 납부", x.id, x.label, ask("tax-soon", "30일 안에 내야 합니다."),
    () => ({ id: `tax${x.id}`, kind: "세금", title: `${x.label} 납부`, sub: `${x.amount == null ? "금액 미확인" : "30일 안에 낼 세금"} · ${x.state}`, due: toIso(x.date), ...(x.amount == null ? {} : { amt: x.amount }), acts: [{ label: "세금 납부 보기", hash: "#closing/pay" }] }));

  items.push(...fromChecks);

  // 기다리는 입력(제안 9): 팀 목표·차입금 만기일·내년 예산 확정. 넣으면 내려간다. 최소 보유현금은 모델의 판단(ref mincash)에서 온다.
  put("팀 목표", "team-goal", "올해 팀 목표", !m ? noModel : !m.teams?.length ? done("no-team", "팀이 없습니다.") : Object.values(inp.targets ?? {}).some((v) => Number(v) > 0) ? done("goal-set", "입력했습니다.") : ask("goal-missing", "팀별 매출 목표가 없습니다."),
    () => ({ id: "need-team-goal", kind: "손익·프로젝트", grp: "입력 대기", title: `${m!.asOf.slice(0, 4)}년 팀 목표 입력`, sub: "팀별 매출 목표가 없어 대표 월간 보고의 목표·달성률이 비어 있습니다.", level: "확인", acts: [{ label: "입력", hash: "#own/team-goal" }] }));
  const loanHeld = heldBy("loan", m?.holds ?? []).length > 0;
  for (const x of m?.loans ?? []) {
    const v = judgeLoan(x, t, loanHeld);
    put("차입금 만기", x.key ?? x.name, x.name, v, () => ({ id: `need-loan-${x.key ?? x.name}`, kind: "자금", title: `${x.name} 차입금 만기일 입력`, sub: v.why, level: "확인", acts: [{ label: "입력", hash: "#own/loans" }] }));
  }
  for (const x of m?.manualPast ?? []) put("직접 입력 출금", x.id, x.label, ask("manual-past", "넣어 둔 날짜가 지나 출금 예상에서 빠졌습니다."),
    () => ({ id: `need-manual-${x.id}`, kind: "자금", grp: "입력 대기", title: `${Number(x.date.slice(4, 6))}월 ${Number(x.date.slice(6))}일 ${x.label}, 냈나요?`, sub: "날짜가 지나 출금 예상에서 빠졌습니다. 냈으면 그 줄을 삭제하고, 아직이면 새 날짜로 다시 넣은 뒤 삭제해 주세요.", amt: x.amount, level: "확인", acts: [{ label: "열기", hash: "#own/manual" }] }));
  put("내년 예산", "budget", "내년 예산 확정", !cl ? noClosing : cl.planConfirmed ? done("budget-set", "확정했습니다.") : ask("budget-open", "아직 확정하지 않았습니다."),
    () => ({ id: "need-budget", kind: "보고", title: `${cl!.planYear}년 예산 확정`, sub: "팀 성장률·늘릴 인원을 넣고 「이 예산으로 확정」을 누르면 실적과 비교할 수 있습니다.", level: "참고", acts: [{ label: "입력", hash: `#closing/budget/${encodeURIComponent("기준 입력·확정")}` }] }));

  // 프로젝트 차이(첫 묶음): 판단은 모델이 한 것 그대로, 여기서는 줄로 옮긴다. 계산서 원인뿐이고 「계산서 미발행」에 오른 것은 그 줄 하나로 둔다.
  const gap = gapToJudge(m), all = projectGapTodos(gap).length, gapItems = projectGapTodos(gap, adv.invoiced);
  items.push(...gapItems);

  for (const x of inp.todos) put("업무일지", x.id, x.title, ask("todo-open", "아직 끝내지 않은 할 일입니다."),
    () => ({ id: x.id, kind: "일지", title: x.title, sub: x.fromRoutine ? "반복 업무" : x.fromEntry ? "일지의 다음 할 일" : "업무일지 할 일", ...(x.due ? { due: x.due } : { level: "참고" as const }), acts: [{ label: "완료 처리", todo: x.id }, ...(x.fromRoutine ? [{ label: "일부 처리", todo: x.id, todoHow: "part" as const }] : [])] }));
  // 기한 지난 일지의 다음 조치(할 일로 올라 있지 않은 것, 제안서 2차 6-2 8번): 누르면 그 일을 이어서 적는다.
  for (const n of inp.lateNexts) { const key = nextTodoKey(n.entryId, n.idx); put("업무일지", `late:${key}`, n.what, ask("next-late", "다음 조치의 기한이 지났습니다."),
    () => ({ id: `late:${key}`, kind: "일지", title: n.what, sub: `지난 다음 조치 · ${n.title}`, due: n.due, acts: [{ label: "완료 처리", todo: key, todoHow: "cont" }] })); }

  return { judged, items: uniqueIds(items), notes: { "프로젝트 차이": gapNote(gap, all - gapItems.length, !!m && heldBy("gap", m.holds ?? []).length > 0) } };
}
