// 대표 보고 막기(예전 프로그램 gate.py, 사용자 2026-11-12: "자금계획서 없이 계산한 보고가 다시는 나오면 안 됨").
// 자금계획이 없거나, 자금계획·분개장이 오래됐으면 대표 보고 대신 이유를 보이고 인쇄하지 않는다. 본인 확인표는 그대로 본다.
// 팀장 보고는 자금 숫자가 없어 분개장만 본다.
import type { Captures } from "../localstore";
import { daysBetween, seoulDayOf } from "../calc/util";

/** 자료가 이만큼(날) 넘게 오래되면 막는다. 예전 프로그램 '위험_자료경과일' 기본값과 같다. */
export const STALE_DAYS = 7;

const ymd = (s: string) => s.replace(/\D/g, "").slice(0, 8);

/** 자금계획(상세)을 가장 늦게 받은 날(YYYYMMDD). 없으면 null. */
export function planReceivedOn(c: Captures): string | null {
  const parts = Object.values(c.wehago_plan_detail?.parts ?? {}).filter((p) => p.rows?.length);
  const at = parts.map((p) => ymd(seoulDayOf(String(p.at ?? "")))).filter((d) => d.length === 8).sort().at(-1);   // 서울 날짜로
  return at ?? (parts.length ? "" : null);
}

/** 막을 이유 목록(비면 통과). bookDate = 장부일 YYYY-MM-DD(분개장 마지막 날), today = YYYYMMDD. */
export function reportBlocks(c: Captures, bookDate: string, today: string, screen: "ceo" | "team"): string[] {
  const out: string[] = [];
  const b = ymd(bookDate);
  if (b && daysBetween(b, today) > STALE_DAYS) out.push(`분개장 마지막 날(${+b.slice(4, 6)}월 ${+b.slice(6, 8)}일)이 오늘보다 ${daysBetween(b, today)}일 앞입니다. 위하고 분개장을 다시 모으세요.`);
  if (screen === "team") return out;
  const p = planReceivedOn(c);
  if (p === null) out.push("자금계획이 없습니다. 위하고 자금계획을 모으세요.");
  else if (p === "") out.push("자금계획을 언제 받았는지 알 수 없습니다. 위하고 자금계획을 다시 모으세요.");
  else if (daysBetween(p, today) > STALE_DAYS) out.push(`자금계획을 받은 지 ${daysBetween(p, today)}일 지났습니다(${+p.slice(4, 6)}월 ${+p.slice(6, 8)}일). 다시 모으세요.`);
  return out;
}
