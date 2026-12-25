// 대표 보고 막기(예전 프로그램 gate.py, 사용자 2026-11-12: "자금계획서 없이 계산한 보고가 다시는 나오면 안 됨").
// 자금계획이 없거나, 자금계획·분개장이 오래됐으면 대표 보고 대신 이유를 보이고 인쇄하지 않는다. 본인 확인표는 그대로 본다.
// 팀장 보고는 자금 숫자가 없어 분개장만 본다. 오래됨 판정·글은 calc/freshness.ts 한 곳(첫 화면 「판단 보류」와 같음).
import type { Captures } from "../localstore";
import { heldFor, receivedOn, sourceHolds } from "../calc/freshness";

/** 자금계획(상세)을 받은 날(YYYYMMDD). 받은 자료 조각이 없으면 null, 날짜를 모르면 "". */
export const planReceivedOn = (c: Captures): string | null => receivedOn(c, "wehago_plan_detail");

/** 막을 이유 목록(비면 통과). bookDate = 장부일 YYYY-MM-DD(분개장 마지막 날), today = YYYYMMDD. */
export function reportBlocks(c: Captures, bookDate: string, today: string, screen: "ceo" | "team"): string[] {
  const holds = sourceHolds({ today, book: bookDate || today, plan: planReceivedOn(c), requests: null, projects: null });
  return heldFor(screen === "team" ? ["book"] : ["book", "plan"], holds).map((h) => h.why);
}
