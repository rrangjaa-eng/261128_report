// 이체 파일을 만들기 직전에 서버의 기록 한 장(/api/transfer-made → 본인 버킷 transfer/made.json)에 먼저 적는다.
// 두 PC가 거의 동시에 눌러도 먼저 적은 쪽만 만들고, 늦은 쪽은 앞선 기록을 받아 다시 견준다(판 번호가 어긋나면 서버가 409).
// 먼저 적을 때는 「만드는 중」(making)이고, 파일을 내려받은 뒤 만든 것으로 바꾼다: 중간에 끊기거나 창을 닫아 남은 기록이 만든 것으로 세어지지 않게.
// 전체 백업(/api/save)은 올라가는 데 몇 초 걸려 이 역할을 하지 못한다. 합치는 규칙은 백업과 같은 server/transfer-ledger.mjs 하나.
import { failed } from "../failNote";
import { askServer, whyFailed } from "../askServer";
import { logId, mergeLogs, readLogs, type LogEntry } from "../../../server/transfer-ledger.mjs";

export interface Claims {
  /** 서버에 적힌 기록(만드는 중인 것도 함께). 못 받으면 throw. */
  load(): Promise<LogEntry[]>;
  /** 만들 파일을 「만드는 중」으로 적는다. 다른 PC가 그 사이 적었으면 적지 않고 그 기록을 돌려준다(적었으면 null). 적혔는지 모르면 거두어들이고 throw. */
  take(e: LogEntry): Promise<LogEntry[] | null>;
  /** 적었지만 파일을 만들지 못한 기록을 거두어들인다. */
  drop(e: LogEntry): Promise<void>;
  /** 이 브라우저에서 만든 기록 모두(log)를 서버에도 맞춘다: 만드는 중이던 것은 만든 것으로, 서버를 못 본 채 만든 것은 더한다. 못 하면 남겨 두고 settle 이 다시 한다. */
  made(log: LogEntry[]): Promise<void>;
  /** 아직 서버에 맞추지 못한 기록이 있나. */
  behind(): boolean;
  settle(): Promise<void>;
}

export function makeClaims(fetchFn: typeof fetch = askServer): Claims {
  let log: LogEntry[] = [], gen = "0", owed: LogEntry[] | null = null;
  const orphans = new Set<string>();   // 적혔을 수 있지만 파일은 만들지 않은 기록
  /** 서버가 준 판을 받는다. 거두어들일 기록이 섞여 있으면 true. */
  const take = (j: { data?: { log?: unknown } | null; generation?: unknown }) => {
    const all = readLogs(j.data?.log);
    log = all.filter((e) => !orphans.has(logId(e)));
    gen = String(j.generation);
    return log.length < all.length;
  };
  async function get() {
    const r = await fetchFn("/api/transfer-made", { headers: { accept: "application/json" } });
    const j = await r.json().catch((e) => { if (r.ok) throw e; return {}; });
    if (!r.ok) throw new Error(j.error ?? `만든 기록을 못 읽음(${r.status})`);
    return take(j);
  }
  /** 적었으면 true, 다른 PC가 먼저 적었으면 그 판을 받고 false. */
  async function put(next: LogEntry[]) {
    const r = await fetchFn("/api/transfer-made", { method: "PUT", headers: { "content-type": "application/json", "x-report-save": "1", "x-store-generation": gen }, body: JSON.stringify({ version: 1, log: next }) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 409) { take(j); return false; }
    if (!r.ok) throw new Error(j.error ?? `저장 실패(${r.status})`);
    log = next;
    gen = String(j.generation);
    return true;
  }
  async function drop(e: LogEntry) {
    orphans.add(logId(e));
    // 지금 못 거두면 다음에 만들 때 새 기록과 함께 빠진다.
    try { for (let i = 0; i < 3 && await get(); i++) if (await put(log)) return; }
    catch (err) { failed("만들지 않은 이체 파일의 기록을 서버에서 거두지 못했습니다")(err); }
  }
  async function settle() {
    for (let i = 0; i < 3 && owed; i++) {
      const mine = owed;
      await get();
      const next = mergeLogs(log, mine).merged;
      if ((JSON.stringify(next) === JSON.stringify(log) || await put(next)) && owed === mine) owed = null;
    }
  }
  return {
    async load() { await get(); return log; },
    async take(e) {
      try { return await put(mergeLogs(log, [{ ...e, making: true }]).merged) ? null : log; }
      catch (err) { void drop(e); throw new Error(whyFailed(err)); }
    },
    drop, settle,
    behind: () => !!owed,
    // 못 맞춰도 파일은 이미 만들어졌고 이 브라우저와 전체 백업에 남는다. 다시 보내기(keepTrying)가 이어서 한다.
    async made(l) { owed = l; try { await settle(); } catch (err) { console.error("만든 이체 파일 기록을 서버에 맞추지 못했습니다", err); } },
  };
}
