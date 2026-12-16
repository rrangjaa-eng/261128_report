// 금요일 출금 체크 한 곳(사용자 2026-12-01: 값이 바뀌면 다른 화면도 같이 바뀌어야).
// 본인 확인표·대표 보고·지급(대량이체)이 같은 체크를 쓴다. 지급일(YYYYMMDD)마다 「뺀 자금계획 줄」과 「더한 지급 요청」만 저장한다(기본은 자금계획 줄 모두 체크).
// 자금계획 줄 열쇠는 calc/fixes.ts planKey(원전표, 없으면 예정일·거래처코드·금액·자금항목). 줄 번호처럼 다시 모으면 바뀌는 값은 쓰지 않는다.
import { failed } from "../failNote";
import { updateStored, type Backend } from "../localstore";

export const PAYOUT_CHECKS = "payoutChecks";
export type PayoutChecks = Record<string, { off: string[]; add: string[] }>;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const strs = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && !!x))] : []);

/** 저장소·백업에서 읽은 값을 형태가 맞는 것만 남긴다. */
export function readPayoutChecks(v: unknown): PayoutChecks {
  const out: PayoutChecks = {};
  if (!isObj(v)) return out;
  for (const [d, x] of Object.entries(v)) if (/^\d{8}$/.test(d) && isObj(x)) {
    const off = strs(x.off), add = strs(x.add);
    if (off.length || add.length) out[d] = { off, add };
  }
  return out;
}

/** 한 건을 켜거나 끈 새 묶음. kind=off: 자금계획 줄(켜면 off 에서 뺌), add: 자금계획에 없는 지급 요청(켜면 add 에 넣음). */
export function setPayoutCheck(c: PayoutChecks, payDate: string, kind: "off" | "add", key: string, on: boolean): PayoutChecks {
  const cur = c[payDate] ?? { off: [], add: [] };
  const list = new Set(cur[kind]);
  const inList = kind === "off" ? !on : on;
  if (inList) list.add(key); else list.delete(key);
  const next = { ...cur, [kind]: [...list] };
  const out = { ...c };
  if (next.off.length || next.add.length) out[payDate] = next; else delete out[payDate];
  return out;
}

/** 두 화면이 함께 쓰는 체크 저장소. 바꾸면 저장한 뒤 onChange(다시 계산)를 부른다. */
export function makePayoutChecks(backend: Backend, onChange: () => void = () => {}) {
  let c: PayoutChecks = {};
  let loaded = false;
  return {
    async load() { if (loaded) return; c = readPayoutChecks(await backend.get(PAYOUT_CHECKS).catch((e) => { failed("금요일 출금 체크를 읽지 못했습니다")(e); return null; })); loaded = true; },
    get: () => c,
    off: (payDate: string) => new Set(c[payDate]?.off ?? []),
    added: (payDate: string) => new Set(c[payDate]?.add ?? []),
    async set(payDate: string, kind: "off" | "add", key: string, on: boolean) {
      // 저장 직전 다시 읽어 그 위에 바꾼다: 다른 탭이 저장한 체크를 덮어 지우지 않게.
      c = await updateStored(backend, PAYOUT_CHECKS, readPayoutChecks, (cur) => setPayoutCheck(cur, payDate, kind, key, on), c);
      onChange();
    },
    async restore(v: unknown) { c = readPayoutChecks(v); loaded = true; await backend.set(PAYOUT_CHECKS, c).catch(failed("금요일 출금 체크를 저장하지 못했습니다")); },
  };
}
export type PayoutCheckStore = ReturnType<typeof makePayoutChecks>;
