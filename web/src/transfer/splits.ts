// 지급 화면 「나누기」를 지급일·거래처코드마다 남긴다(사용자 2026-12-04: 파일을 만든 뒤에도 나눈 정보가 그대로 남게, 같은 지급일만).
// 계좌번호는 남기지 않고 거래처 계좌 id와 금액만. 다른 지급일에는 이어 쓰지 않는다.
// 지급액이 바뀌거나 계좌가 지워지면 build.ts 가 「나눈 합계가 다름」 등으로 막는다(짐작해 넣지 않음).
import type { Splits } from "./build";
import { failed } from "../failNote";
import { updateStored, type Backend } from "../localstore";
import { addDays } from "../calc/util";
import { isObj } from "../../../server/worklog.mjs";

export const TRANSFER_SPLITS = "transferSplits";
/** 지급일(YYYYMMDD) → 거래처코드(tradeKey) → 계좌별 금액. */
export type SavedSplits = Record<string, Record<string, { id: string; amount: number }[]>>;
export const SPLIT_KEEP_DAYS = 90;


/** 저장소·백업에서 읽은 값을 모양이 맞는 것만 남긴다. */
export function readSavedSplits(v: unknown): SavedSplits {
  const out: SavedSplits = {};
  if (!isObj(v)) return out;
  for (const [d, day] of Object.entries(v)) {
    if (!/^\d{8}$/.test(d) || !isObj(day)) continue;
    const keep: Record<string, { id: string; amount: number }[]> = {};
    for (const [k, parts] of Object.entries(day)) {
      if (!k || !Array.isArray(parts)) continue;
      const ok = parts.filter((p): p is { id: string; amount: number } => isObj(p) && typeof p.id === "string" && !!p.id && typeof p.amount === "number" && Number.isFinite(p.amount))
        .map((p) => ({ id: p.id, amount: p.amount }));
      if (ok.length) keep[k] = ok;
    }
    if (Object.keys(keep).length) out[d] = keep;
  }
  return out;
}

/** 그 지급일의 나누기. */
export function splitsOn(all: SavedSplits, payDate: string): Splits {
  return new Map(Object.entries(all[payDate] ?? {}).map(([k, p]) => [k, p.map((x) => ({ ...x }))]));
}

/** 그 지급일에서 바꾼 거래처(changes, 빈 줄 = 나누지 않음)만 고친 새 묶음. 나머지 거래처는 all 그대로. today(YYYYMMDD)보다 SPLIT_KEEP_DAYS 넘게 지난 지급일은 뺀다. */
export function withSplits(all: SavedSplits, payDate: string, changes: Splits, today: string): SavedSplits {
  const out: SavedSplits = {};
  const cut = addDays(today, -SPLIT_KEEP_DAYS);
  for (const [d, v] of Object.entries(all)) if (d >= cut && d !== payDate) out[d] = v;
  const day = { ...all[payDate] };
  for (const [k, p] of changes) if (p.length) day[k] = p.map((x) => ({ id: x.id, amount: x.amount })); else delete day[k];
  if (Object.keys(day).length) out[payDate] = day;
  return out;
}

/** 바꾼 거래처의 나누기를 저장한다. 저장 직전 저장소를 다시 읽어 그 거래처만 바꾼다(다른 지급일·다른 탭에서 나눈 거래처를 지우지 않게).
 *  못 읽으면 알리고 저장하지 않은 채 오류를 넘긴다(코덱스 검토 2026-12-16). */
export function saveSplits(b: Backend, payDate: string, changes: Splits, today: string): Promise<SavedSplits> {
  return updateStored(b, TRANSFER_SPLITS, readSavedSplits, (cur) => withSplits(cur, payDate, changes, today));
}

/** 화면이 들고 쓰는 나누기 한 벌: 저장된 값 + 아직 저장하지 못한 바꿈. 다시 읽어도 저장하지 못한 바꿈은 남고, 다음 저장 때 함께 저장한다. */
export function makeSplitBook(b: Backend, today: () => string) {
  let saved: SavedSplits = {}, ok = false;
  const waiting = new Map<string, Splits>();   // 지급일 → 거래처 → 바꾼 줄(빈 줄 = 나누지 않음)
  return {
    /** 저장소를 읽었는지(못 읽었으면 파일을 만들지 않는다). */
    ok: () => ok,
    on(payDate: string): Splits {
      const out = splitsOn(saved, payDate);
      for (const [k, p] of waiting.get(payDate) ?? []) if (p.length) out.set(k, p); else out.delete(k);
      return out;
    },
    /** 저장소에서 다시 읽는다. 못 읽으면 알리고 false. */
    async reload(): Promise<boolean> {
      try { saved = readSavedSplits(await b.get(TRANSFER_SPLITS)); ok = true; }
      catch (e) { ok = false; failed("나눠 보내기 설정을 읽지 못했습니다")(e); }
      return ok;
    },
    /** 거래처 하나의 나누기를 바꾼다. 저장하지 못해도(알림은 saveSplits) 이 화면에는 남는다. */
    async put(payDate: string, key: string, parts: { id: string; amount: number }[]): Promise<void> {
      const day = waiting.get(payDate) ?? new Map() as Splits;
      waiting.set(payDate, day.set(key, parts));
      const sent = new Map(day);
      try { saved = await saveSplits(b, payDate, sent, today()); ok = true; } catch { return; }
      for (const [k, p] of sent) if (day.get(k) === p) day.delete(k);
    },
  };
}
