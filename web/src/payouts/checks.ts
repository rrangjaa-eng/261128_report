// 금요일 출금 체크 한 곳(사용자 2026-12-01: 값이 바뀌면 다른 화면도 같이 바뀌어야).
// 본인 확인표·대표 보고·지급(대량이체)이 같은 체크를 쓴다. 지급일(YYYYMMDD)마다 「뺀 자금계획 줄」과 「더한 지급 요청」만 저장한다(기본은 자금계획 줄 모두 체크).
// 자금계획 줄은 payouts/keys.ts에서 원전표·금액·항목별로 구별한다.
import { updateStored, type Backend } from "../localstore";
import { failed } from "../failNote";
import { migrateRidList } from "../calc/payreq";
import { isObj } from "../../../server/worklog.mjs";

export const PAYOUT_CHECKS = "payoutChecks";
export type PayoutChecks = Record<string, { off: string[]; add: string[] }>;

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
export function setPayoutCheck(c: PayoutChecks, payDate: string, kind: "off" | "add", key: string, on: boolean, group?: { legacy: string; keys: string[] }): PayoutChecks {
  const cur = c[payDate] ?? { off: [], add: [] };
  const list = new Set(cur[kind]);
  // 전표 전체를 뺀 예전 저장값은 이번에 바꾼 한 건 외 나머지도 계속 제외한다.
  if (kind === "off" && group && list.delete(group.legacy)) {
    for (const k of group.keys) list.add(k);
  }
  const inList = kind === "off" ? !on : on;
  if (inList) list.add(key); else list.delete(key);
  const next = { ...cur, [kind]: [...list] };
  const out = { ...c };
  if (next.off.length || next.add.length) out[payDate] = next; else delete out[payDate];
  return out;
}

/** 「더한 지급 요청」의 예전 열쇠(목록 번호 pay_12)를 요청 고유번호 열쇠로(calc/payreq.ts). idx = 2026년 목록 번호 → 열쇠. 바뀐 게 없으면 같은 객체. */
export function migratePayoutAdds(c: PayoutChecks, idx: Record<string, string>): PayoutChecks {
  let moved = 0;
  const out: PayoutChecks = {};
  for (const [d, x] of Object.entries(c)) { const m = migrateRidList(x.add, idx); moved += m.moved; out[d] = { off: x.off, add: m.ids }; }
  return moved ? out : c;
}

/** 두 화면이 함께 쓰는 체크 저장소. 바꾸면 저장한 뒤 onChange(다시 계산)를 부른다. */
export function makePayoutChecks(backend: Backend, onChange: () => void = () => {}) {
  let c: PayoutChecks = {};
  let loaded = false;
  async function reload() {
    c = readPayoutChecks(await backend.get(PAYOUT_CHECKS));
    loaded = true;
  }
  return {
    /** 못 읽으면 오류를 그대로 넘기고(부른 쪽이 알림) 읽은 것으로 치지 않는다: 빈 체크로 보이거나 덮지 않게. */
    async load() { if (!loaded) await reload(); },
    /** 저장소에서 다시 읽는다(백업·클라우드 값을 더한 뒤). 저장하지 않는다. 못 읽으면 들고 있던 체크를 그대로 둔다. */
    reload,
    get: () => c,
    /** 저장된 체크를 읽었는지(못 읽었으면 지급 파일을 만들지 않는다). */
    ready: () => loaded,
    off: (payDate: string) => new Set(c[payDate]?.off ?? []),
    added: (payDate: string) => new Set(c[payDate]?.add ?? []),
    /** 예전 열쇠가 있으면 한 번 옮겨 저장한다. 못 읽으면 화면 아래 알리고 오류를 넘긴다(저장 실패 알림은 updateStored). */
    async movePayKeys(idx: Record<string, string>) {
      if (!loaded) await this.load().catch((e) => { failed("금요일 출금 체크를 읽지 못해 예전 열쇠를 옮기지 않았습니다")(e); throw e; });
      if (migratePayoutAdds(c, idx) === c) return;
      c = await updateStored(backend, PAYOUT_CHECKS, readPayoutChecks, (cur) => migratePayoutAdds(cur, idx));
      onChange();
    },
    async set(payDate: string, kind: "off" | "add", key: string, on: boolean, group?: { legacy: string; keys: string[] }) {
      // 저장 직전 다시 읽어 그 위에 바꾼다: 다른 탭이 저장한 체크를 덮어 지우지 않게.
      if (!loaded) await this.load();   // 못 읽었으면 여기서 멈춘다(빈 체크 위에 저장하지 않음)
      c = await updateStored(backend, PAYOUT_CHECKS, readPayoutChecks, (cur) => setPayoutCheck(cur, payDate, kind, key, on, group));
      onChange();
    },
  };
}
export type PayoutCheckStore = ReturnType<typeof makePayoutChecks>;
