// 모은 자료 + 답 → 결산 칸에 보일 모든 숫자. 계산은 이 브라우저 안에서만 한다.
import type { Captures } from "../localstore";
import { inputsFromCaptures } from "../calc/fromCaptures";
import { normalizeJournal } from "../calc/journal";
import { normalizeOpening } from "../calc/ledger";
import { statementsFrom } from "./statements";
import { taxAdjustments, estimateTax, type TaxAnswers } from "./corptax";
import { judgeCredits, type Answers } from "./credits";
import { badDebtHint } from "./baddebt";
import { corpTax } from "./rules";

export type ClosingAnswers = Answers & TaxAnswers & { carryLoss?: number | null };

export function buildClosing(c: Captures, answers: ClosingAnswers, asOf: string) {
  const inp = inputsFromCaptures(c);
  if (!inp.journalRows.length) return null;
  const { lines } = normalizeJournal(inp.journalRows);
  const opening = inp.opening ? normalizeOpening(inp.opening.rows).entries : [];
  const st = statementsFrom(opening, lines, asOf);
  const taxA: TaxAnswers = { sme: answers.independent === "예" ? false : null, officerLoan: answers.officerLoan ?? null };
  const carryLoss = typeof answers.carryLoss === "number" ? answers.carryLoss : null;

  const adjNow = taxAdjustments(st, lines, taxA);
  const adjYear = taxAdjustments(st, lines, taxA, { yearEnd: true });
  const plainYear = estimateTax(st, adjYear, { yearEnd: true, carryLoss });
  // 감면·공제는 연말 어림 산출세액으로 판정·계산한다(법인세는 한 해 단위).
  const credits = judgeCredits({ st, lines, answers, computedTax: corpTax(plainYear.base, st.year) });
  const yearEnd = estimateTax(st, adjYear, { yearEnd: true, carryLoss, credits: credits.chosen });
  const now = estimateTax(st, adjNow, { carryLoss });
  return {
    asOf, st, now, yearEnd, adjNow, adjYear, credits,
    badDebt: badDebtHint(st, yearEnd.base),
    hasOpening: !!inp.opening,
  };
}
export type ClosingModel = NonNullable<ReturnType<typeof buildClosing>>;
