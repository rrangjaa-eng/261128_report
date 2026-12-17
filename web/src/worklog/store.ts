// 업무일지 저장: 서버(/api/worklog → 본인 버킷). 휴대폰·PC가 같은 일지를 본다.
// 동시에 고치면 서버가 409 + 최신본을 준다 → 항목 id 별로 나중에 고친 것을 남겨 합친 뒤 다시 보낸다.
// 서버에 못 보낸 것은 이 브라우저에 "안 보낸 일지"로 남겨 두고 다음에 다시 보낸다.
import type { Backend } from "../localstore";
import { emptyWorklog, readWorklog as readRaw, type Report, type Worklog } from "./model";
import { migrateAreas } from "./area";
import { fixImportedTimes } from "./importFile";
import { keepEarlier } from "./payreview";
/** 읽으면서 예전 분야 이름을 새 목록으로 옮긴다(2026-11-30 분야 9개+기타). 2026 일괄 입력분 작성 시각도 바로잡는다(2026-12-11). */
const readWorklog = (v: unknown) => { const w = readRaw(v); return w ? fixImportedTimes(migrateAreas(w)) : null; };

type Stamped = { id: string; updatedAt: string };
function byId<T extends Stamped>(a: T[], b: T[]): T[] {
  const m = new Map(a.map((x) => [x.id, x]));
  for (const x of b) { const y = m.get(x.id); if (!y || x.updatedAt >= y.updatedAt) m.set(x.id, x); }
  return [...m.values()];
}
/** 보고서는 마지막으로 만든·고친·확정한 때로 비교. */
const stamp = (r: Report) => ({ ...r, updatedAt: [r.generatedAt, r.confirmed?.at ?? "", ...Object.values(r.edits).map((e) => e.at)].sort().at(-1)! });
/** 보고서: 확정본은 늘 이긴다(다른 기기의 늦은 초안 고침이 확정을 풀지 않게, 검토 2026-11-30). 둘 다 확정이면 먼저 확정한 것. */
function mergeReports(a: Report[], b: Report[]): Report[] {
  const m = new Map(a.map((x) => [x.id, x]));
  for (const x of b) {
    const y = m.get(x.id);
    if (!y) { m.set(x.id, x); continue; }
    if (x.confirmed && y.confirmed) { if (x.confirmed.at < y.confirmed.at) m.set(x.id, x); continue; }
    if (x.confirmed || y.confirmed) { m.set(x.id, x.confirmed ? x : y); continue; }
    if (stamp(x).updatedAt >= stamp(y).updatedAt) m.set(x.id, x);
  }
  return [...m.values()];
}
/** 서버본(theirs)과 내 것(mine)을 합친다. 지운 것도 updatedAt 으로 비교(지움 표시가 남음). */
export function mergeWorklog(theirs: Worklog, mine: Worklog): Worklog {
  const events = [...new Map([...(theirs.events ?? []), ...(mine.events ?? [])].map((e) => [e.id, e])).values()];
  const checks = { ...(theirs.checks ?? {}) };
  for (const [k, v] of Object.entries(mine.checks ?? {})) checks[k] = { title: v.title, days: { ...(checks[k]?.days ?? {}), ...v.days } };
  const dismissed = [...new Set([...(theirs.dismissed ?? []), ...(mine.dismissed ?? [])])];
  const later = (a: Worklog["evOff"], b: Worklog["evOff"]) => {   // 나중에 누른 것이 이김
    const m = { ...(a ?? {}) };
    for (const [k, v] of Object.entries(b ?? {})) if (!m[k] || v.at >= m[k]!.at) m[k] = v;
    return m;
  };
  const evOff = later(theirs.evOff, mine.evOff);
  const ledgerEdits = [...new Map([...(theirs.ledgerEdits ?? []), ...(mine.ledgerEdits ?? [])].map((e) => [e.at, e])).values()].sort((a, b) => (a.at < b.at ? -1 : 1));
  const routines = byId(theirs.routines ?? [], mine.routines ?? []);
  const months = { ...(theirs.months ?? {}) };
  for (const [k, v] of Object.entries(mine.months ?? {})) if (!months[k] || v.updatedAt >= months[k]!.updatedAt) months[k] = v;
  const areaLearn = { ...(theirs.areaLearn ?? {}) };
  for (const [k, v] of Object.entries(mine.areaLearn ?? {})) if (!areaLearn[k] || v.at >= areaLearn[k]!.at) areaLearn[k] = v;
  const payApproved = { ...(theirs.payApproved ?? {}) };   // 먼저 확인한 날이 이김
  for (const [k, v] of Object.entries(mine.payApproved ?? {})) keepEarlier(payApproved, k, v);
  return { version: 1, entries: byId(theirs.entries, mine.entries), cases: byId(theirs.cases, mine.cases), reports: mergeReports(theirs.reports, mine.reports),
    todos: byId(theirs.todos, mine.todos), ...(Object.keys(checks).length ? { checks } : {}), ...(events.length ? { events } : {}), ...(dismissed.length ? { dismissed } : {}), ...(routines.length ? { routines } : {}), ...(Object.keys(months).length ? { months } : {}), ...(Object.keys(areaLearn).length ? { areaLearn } : {}), ...(Object.keys(payApproved).length ? { payApproved } : {}), ...(Object.keys(evOff).length ? { evOff } : {}), ...(ledgerEdits.length ? { ledgerEdits } : {}) };
}

export interface WorklogStore {
  /** read = 서버에서 읽었는가(못 읽으면 false — 보이는 일지는 이 브라우저에 남은 것뿐). */
  load(): Promise<{ wl: Worklog; note: string; read: boolean }>;
  save(next: Worklog): Promise<{ wl: Worklog; note: string }>;
  current(): Worklog;
}
const KEY = "worklogUnsent";
/** 모양이 이상해 읽지 못한 안 보낸 일지를 지우지 않고 옮겨 두는 곳(목록). */
const ASIDE = "worklogUnsentUnreadable";

export function makeWorklogStore(backend: Backend, fetchFn: typeof fetch = fetch): WorklogStore {
  let wl = emptyWorklog(), gen = "0", chain: Promise<unknown> = Promise.resolve();
  // 이 브라우저에 남긴 안 보낸 일지. 못 읽었으면(읽기 실패·모양 이상) 지우지 않는다 — 저장이 성공해도 그대로 두어 일지를 잃지 않게(사후 검토 2026-12-17).
  let unsentUnread = false;
  const unsent = async (): Promise<Worklog | null> => {
    try {
      const v = (await backend.get(KEY)) as { wl: unknown } | undefined;
      if (!v) return null;
      const w = readWorklog(v.wl);
      if (!w) unsentUnread = true;
      return w;
    } catch { unsentUnread = true; return null; }
  };
  /** 못 읽은 안 보낸 일지를 이 자리에 다시 쓰기 전에 정리한다. 다시 읽히면 지금 일지에 합치고, 모양이 이상하면 따로(ASIDE) 옮겨 둔다.
   *  여전히 못 읽으면 false — 그 자리를 덮어쓰지 않는다(검토 2026-12-17: 서버 저장 실패 때 지금 일지로 덮어써 잃던 것). */
  let movedNote = "";
  const settleUnread = async (): Promise<boolean> => {
    if (!unsentUnread) return true;
    try {
      const v = (await backend.get(KEY)) as { wl: unknown } | undefined;
      const w = v ? readWorklog(v.wl) : null;
      if (w) wl = mergeWorklog(wl, w);
      else if (v) { const prev = await backend.get(ASIDE); await backend.set(ASIDE, [...(Array.isArray(prev) ? prev : []), v]); movedNote = " 모양이 이상해 읽지 못한 옛 안 보낸 일지는 지우지 않고 따로 옮겨 두었습니다."; }
      unsentUnread = false;
      return true;
    } catch { return false; }
  };
  const UNREAD_NOTE = " 이 브라우저에 남은 안 보낸 일지를 읽지 못했습니다(지우지 않고 둡니다).";
  async function get(): Promise<{ wl: Worklog; gen: string }> {
    const r = await fetchFn("/api/worklog", { headers: { accept: "application/json" } });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error ?? `일지를 못 읽음(${r.status})`);
    const v = j.data == null ? emptyWorklog() : readWorklog(j.data);
    if (!v) throw new Error("서버의 일지 모양이 이상합니다");
    return { wl: v, gen: String(j.generation) };
  }
  async function put(v: Worklog, tries = 2): Promise<string> {
    const r = await fetchFn("/api/worklog", { method: "PUT", headers: { "content-type": "application/json", "x-report-save": "1", "x-worklog-generation": gen }, body: JSON.stringify(v) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 409 && tries > 0) {
      // 서버 일지를 못 읽으면(모양 이상) 합치지 않는다 — 빈 일지와 합쳐 서버 것을 덮어쓰지 않게(검토 2026-11-30).
      const theirs = j.data == null ? emptyWorklog() : readWorklog(j.data);
      if (!theirs) throw new Error("서버의 일지 모양이 이상해 합치지 못했습니다");
      gen = String(j.generation);
      // 보내는 동안 새로 적은 것(save 가 바꾼 wl)까지 합친다. 보낸 사본(v)과 합치면 그 사이 적은 일지를 잃는다(코덱스 검토 화면 틀 H07).
      wl = mergeWorklog(theirs, mergeWorklog(v, wl));
      await put(wl, tries - 1);
      return "다른 기기에서 수정 내역과 합쳐 저장했습니다.";
    }
    if (!r.ok) throw new Error(j.error ?? `저장 실패(${r.status})`);
    gen = String(j.generation);
    return j.warn ? `${j.warn}.` : "저장했습니다.";
  }
  async function flush(note: string): Promise<{ wl: Worklog; note: string }> {
    let msg: string;
    try { msg = await put(wl); }
    catch (e) {
      const kept = (await settleUnread()) && (await backend.set(KEY, { wl }).then(() => true, () => false));
      const moved = movedNote; movedNote = "";   // 옮긴 일은 한 번만 알린다
      return { wl, note: `서버에 못 보냈습니다(${(e as Error).message}). ${kept ? "이 브라우저에 두었다가 다음에 다시 보냅니다." : "이 브라우저에도 남기지 못했습니다 — 이 창을 닫기 전에 다시 저장해 주세요."}${moved}` };
    }
    // 보낸 뒤 안 보낸 일지를 비운다. 못 읽은 안 보낸 일지는 비우지 않는다. 비우기에 실패하면 다음에 한 번 더 합쳐질 뿐(같은 일지는 id 로 합쳐짐)이라 저장은 성공으로 본다.
    const cleared = unsentUnread ? true : await backend.set(KEY, undefined).then(() => true, () => false);
    const base = msg === "저장했습니다." ? note : msg;
    return { wl, note: base + (unsentUnread ? UNREAD_NOTE : cleared ? "" : " (이 브라우저의 안 보낸 일지 표시는 다음에 정리합니다.)") };
  }
  return {
    current: () => wl,
    async load() {
      const local = await unsent();
      try {
        const s = await get(); gen = s.gen; wl = s.wl;
        if (local) { wl = mergeWorklog(wl, local); return { ...(await flush("안 보낸 일지를 함께 저장했습니다.")), read: true }; }
        return { wl, note: unsentUnread ? UNREAD_NOTE.trim() : "", read: true };
      } catch (e) {
        if (local) wl = local;
        return { wl, read: false, note: `서버에서 일지를 못 읽었습니다(${(e as Error).message}).${local ? " 이 브라우저에 남은 것을 보입니다." : ""}${unsentUnread ? UNREAD_NOTE : ""}` };
      }
    },
    save(next) {
      wl = next;
      const p = chain.then(() => flush("저장했습니다."));
      chain = p.catch(() => {});
      return p;
    },
  };
}
