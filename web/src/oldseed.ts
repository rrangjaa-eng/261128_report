// 예전 프로그램 저장소(CEO_REPORT 입력양식/설정.csv·대출만기.csv)에 남아 있던 본인이 정한 값을 한 번 옮긴다(사용자 2026-12-01:
// "예전 프로그램에서 가져올 수 있는 자료는 다 가져오라"). 파일을 고르지 않아도 되게 여기 적어 두고, 사이트에 값이 없을 때만 넣는다.
// 차입처는 위하고 거래처코드로만 잇는다(이름 없음). 카드 결제일(카드결제일.csv)은 calc/recurring.ts CARD_PAY_DAY 에 이미 있다.
import type { Backend } from "./localstore";
import { LOAN_DUE_KEY, readLoanDue } from "./calc/loans";
import { tradeKey } from "./calc/keys";

/** 한 번 넣었다는 표시. 넣은 뒤 본인이 지우거나 바꾼 값은 다시 덮지 않는다. */
export const OLD_SEED_KEY = "oldSeed";
export const OLD_SEED = {
  /** 설정.csv 위험_최소보유현금 */
  minCash: 100_000_000,
  /** 대출만기.csv 새만기일(거래처코드 → YYYYMMDD). 2026-11-14 본인 입력: 연장함. 새만기일이 빈 차입처는 위하고 값 그대로라 넣지 않는다. */
  loanDue: { "256": "20270417" } as Record<string, string>,
};

/** 값이 없는 칸에만 넣고, 넣은 열쇠 이름을 돌려준다. 이미 한 번 돌았으면 아무것도 하지 않는다. */
export async function seedOld(b: Backend, today: string): Promise<string[]> {
  const mark = await b.get(OLD_SEED_KEY).catch(() => null);
  if (mark && typeof mark === "object") return [];
  const done: string[] = [];
  const min = await b.get("minCash").catch(() => null);
  if (min === null || min === undefined || min === "") { await b.set("minCash", OLD_SEED.minCash); done.push("minCash"); }
  const cur = readLoanDue(await b.get(LOAN_DUE_KEY).catch(() => null));
  const add = Object.entries(OLD_SEED.loanDue).filter(([code]) => !cur[tradeKey(code)]);
  if (add.length) { await b.set(LOAN_DUE_KEY, { ...cur, ...Object.fromEntries(add.map(([code, d]) => [tradeKey(code), d])) }); done.push(LOAN_DUE_KEY); }
  await b.set(OLD_SEED_KEY, { v: 1, at: today, done });
  return done;
}
