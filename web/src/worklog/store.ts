// 업무일지 저장: 서버(/api/worklog → 본인 버킷). 휴대폰·PC가 같은 일지를 본다.
// 동시에 고치면 서버가 409 + 최신본을 준다 → 항목 id 별로 나중에 고친 것을 남겨 합친 뒤 다시 보낸다.
// 서버에 못 보낸 것은 이 브라우저에 "안 보낸 일지"로 남겨 두고 다음에 다시 보낸다.
import { askServer, whyFailed } from "../askServer";
import { WORKLOG_FORMAT } from "../../../server/worklog-format.mjs";
import { changeStored, type Backend } from "../localstore";
import { mergeDrafts } from "./reportMerge";
import { emptyWorklog, mergeTodo, newer, readWorklog as readRaw, type Entry, type Report, type Worklog } from "./model";
import { migrateAreas } from "./area";
import { FILE_IDS, fixImportedTimes, keepTied, type FileIds, type PendingLog } from "./importFile";
import { keepEarlier } from "./payreview";
/** 읽으면서 예전 분야 이름을 새 목록으로 옮긴다(2026-11-30 분야 9개+기타). 2026 일괄 입력분 작성 시각도 바로잡는다(2026-12-11). */
export const readWorklog = (v: unknown): Worklog | null => { const w = readRaw(v); return w ? fixImportedTimes(migrateAreas(w)) : null; };

function byId<T extends { id: string; updatedAt: string; putAt?: string }>(a: T[], b: T[], one: (x: T, y: T) => T = newer): T[] {
  const m = new Map(a.map((x) => [x.id, x]));
  for (const x of b) { const y = m.get(x.id); m.set(x.id, y ? one(y, x) : x); }
  return [...m.values()];
}
/** 고친 시각이 같은데 끝낸 날이 한쪽에만 있으면 그 날을 남긴다(예전 사안의 끝낸 날은 일지로 옮길 때 고친 시각을 바꾸지 않는다). */
const mergeEntry = (x: Entry, y: Entry): Entry => { const n = newer(x, y), endedOn = n.endedOn ?? x.endedOn ?? y.endedOn; return x.updatedAt === y.updatedAt && endedOn ? { ...n, endedOn } : n; };
/** 보고서: 확정 전이면 고친 칸마다 합친다(reportMerge.ts). 확정본은 늘 이긴다(다른 기기의 늦은 초안 고침이 확정을 풀지 않게, 검토 2026-11-30). 둘 다 확정이면 먼저 확정한 것. */
function mergeReports(a: Report[], b: Report[]): Report[] {
  const m = new Map(a.map((x) => [x.id, x]));
  for (const x of b) {
    const y = m.get(x.id);
    if (!y) { m.set(x.id, x); continue; }
    if (x.confirmed && y.confirmed) { if (x.confirmed.at < y.confirmed.at) m.set(x.id, x); continue; }
    if (x.confirmed || y.confirmed) { m.set(x.id, x.confirmed ? x : y); continue; }
    m.set(x.id, mergeDrafts(x, y));
  }
  return [...m.values()];
}
/** 서버본(theirs)과 내 것(mine)을 합친다. 지운 것도 updatedAt 으로 비교(지움 표시가 남음). */
export function mergeWorklog(theirs: Worklog, mine: Worklog): Worklog {
  const events = [...new Map([...(theirs.events ?? []), ...(mine.events ?? [])].map((e) => [e.id, e])).values()];
  const checks = { ...(mine.checks ?? {}), ...(theirs.checks ?? {}) };
  const dismissed = [...new Set([...(theirs.dismissed ?? []), ...(mine.dismissed ?? [])])];
  const later = <T extends { at: string }>(a: Partial<Record<string, T>> | undefined, b: Partial<Record<string, T>> | undefined): Record<string, T> => {   // 나중에 누른 것이 이김
    const m = { ...(a ?? {}) } as Record<string, T>;
    for (const [k, v] of Object.entries(b ?? {})) if (v && (!m[k] || v.at >= m[k]!.at)) m[k] = v;
    return m;
  };
  // 같은 때 옮긴 표시는 일지에 넣거나 뺀 쪽이 이긴다(이미 답한 줄을 다시 묻지 않게).
  const mergeStages = (a: Worklog["stages"], b: Worklog["stages"]) => {
    const m = later(a, b);
    for (const [k, v] of Object.entries(m)) { const said = [a?.[k], b?.[k]].find((x) => x?.at === v.at && x.log); if (!v.log && said) m[k] = said; }
    return m;
  };
  const evOff = later(theirs.evOff, mine.evOff), dayOff = later(theirs.dayOff, mine.dayOff);
  const ledgerEdits = [...new Map([...(theirs.ledgerEdits ?? []), ...(mine.ledgerEdits ?? [])].map((e) => [e.at, e])).values()].sort((a, b) => (a.at < b.at ? -1 : 1));
  const routines = byId(theirs.routines ?? [], mine.routines ?? []);
  const months = { ...(theirs.months ?? {}) };
  for (const [k, v] of Object.entries(mine.months ?? {})) if (!months[k] || v.updatedAt >= months[k]!.updatedAt) months[k] = v;
  const areaLearn = later(theirs.areaLearn, mine.areaLearn), kindLearn = later(theirs.kindLearn, mine.kindLearn), typeLearn = later(theirs.typeLearn, mine.typeLearn);
  const roleLearn = later(theirs.roleLearn, mine.roleLearn), triggerLearn = later(theirs.triggerLearn, mine.triggerLearn), stages = mergeStages(theirs.stages, mine.stages), routineOff = later(theirs.routineOff, mine.routineOff);
  const firstSeen = (a: Record<string, string> | undefined, b: Record<string, string> | undefined) => {   // 먼저 확인한 날이 이김
    const m = { ...(a ?? {}) };
    for (const [k, v] of Object.entries(b ?? {})) keepEarlier(m, k, v);
    return m;
  };
  const paper = later(theirs.paper, mine.paper);
  const payApproved = firstSeen(theirs.payApproved, mine.payApproved), projSeen = firstSeen(theirs.projSeen, mine.projSeen);
  return keepTied({ version: 1, entries: byId(theirs.entries, mine.entries, mergeEntry), cases: [], reports: mergeReports(theirs.reports, mine.reports),
    todos: byId(theirs.todos, mine.todos, mergeTodo), ...(Object.keys(checks).length ? { checks } : {}), ...(events.length ? { events } : {}), ...(dismissed.length ? { dismissed } : {}), ...(routines.length ? { routines } : {}), ...(Object.keys(months).length ? { months } : {}), ...(Object.keys(paper).length ? { paper } : {}), ...(Object.keys(areaLearn).length ? { areaLearn } : {}), ...(Object.keys(kindLearn).length ? { kindLearn } : {}), ...(Object.keys(typeLearn).length ? { typeLearn } : {}), ...(Object.keys(roleLearn).length ? { roleLearn } : {}), ...(Object.keys(triggerLearn).length ? { triggerLearn } : {}), ...(Object.keys(stages).length ? { stages } : {}), ...(Object.keys(routineOff).length ? { routineOff } : {}), ...(Object.keys(payApproved).length ? { payApproved } : {}), ...(theirs.paidSeen || mine.paidSeen ? { paidSeen: firstSeen(theirs.paidSeen, mine.paidSeen) } : {}), ...(Object.keys(projSeen).length ? { projSeen } : {}), ...(Object.keys(evOff).length ? { evOff } : {}), ...(Object.keys(dayOff).length ? { dayOff } : {}), ...(ledgerEdits.length ? { ledgerEdits } : {}) });
}

/** 최신본의 기존 번호는 가져온 줄보다 우선한다. 일반 편집은 기존 수정 시각 비교를 따른다. */
function mergePending(current: PendingLog, incoming: PendingLog): PendingLog {
  if (!incoming[FILE_IDS] && !current[FILE_IDS]) return mergeWorklog(current, incoming);
  // 전송 실패 후 대기본에 다시 합칠 때는 파일 쪽이 먼저 올 수 있다. 양쪽 모두 기존 글과 겹치는 파일 줄만 뺀다.
  const keep: FileIds = { entries: new Set(), todos: new Set() };
  const filterFile = (side: PendingLog, other: PendingLog): Worklog => {
    const ids = side[FILE_IDS];
    if (!ids) return side;
    const collisions = (k: keyof FileIds) => {
      const skip = new Set(other[k].filter((r) => ids[k].has(r.id) && !other[FILE_IDS]?.[k].has(r.id)).map((r) => r.id));
      for (const id of ids[k]) if (!skip.has(id)) keep[k].add(id);
      return skip;
    };
    const entries = collisions("entries"), todos = collisions("todos");
    return {
      ...side,
      entries: side.entries.filter((e) => !entries.has(e.id)),
      // 건너뛴 일지에서 자동으로 생긴 다음 할 일도 뺀다. 파일에 직접 있는 할 일은 자체 번호로 가린다.
      todos: side.todos.filter((t) => !todos.has(t.id) && !(t.fromEntry && entries.has(t.fromEntry) && !ids.todos.has(t.id))),
    };
  };
  const base: PendingLog = mergeWorklog(filterFile(current, incoming), filterFile(incoming, current));
  base[FILE_IDS] = keep;
  return base;
}

export interface WorklogStore {
  /** read = 서버 것을 아는가(못 읽으면 false — 보이는 일지는 이 브라우저에 남은 것뿐). 저장하며 서버 것과 합쳐지면 그때부터 true. */
  load(): Promise<{ wl: Worklog; note: string; read: boolean; /** 이번에 서버 것을 새로 받았나. read 는 한 번 읽으면 끊겨도 그대로다. */ fresh: boolean }>;
  save(next: Worklog): Promise<{ wl: Worklog; note: string; read: boolean }>;
  current(): Worklog;
  /** 서버 것을 못 읽었거나 못 보낸 일지가 남았나(저절로 다시 할 것). 한 번 읽어 본 뒤부터. */
  behind(): boolean;
  /** 지금 보내는 중인가. 이때 창을 닫으면 방금 적은 것이 아직 어디에도 남지 않았을 수 있다. */
  sending(): boolean;
}
const KEY = "worklogUnsent";
/** 모양이 이상해 읽지 못한 안 보낸 일지를 지우지 않고 옮겨 두는 곳(목록). */
const ASIDE = "worklogUnsentUnreadable";

interface Pending { wl: unknown; rev?: string; imports?: FileIds }
function readPending(v: Pending): PendingLog | null {
  const w: PendingLog | null = readWorklog(v.wl);
  if (w && v.imports) w[FILE_IDS] = v.imports;
  return w;
}

export function makeWorklogStore(backend: Backend, fetchFn: typeof fetch = askServer): WorklogStore {
  let wl: PendingLog = emptyWorklog(), gen = "0", read = false, tried = false, left = false, jobs = 0, chain: Promise<unknown> = Promise.resolve();
  // 받아서(서버·이 브라우저의 안 보낸 일지) 합쳤지만 화면에는 아직 돌려주지 않은 일지. 받은 것은 모두 receive 를 거친다. 그 사이 화면이 저장하는 것(next)에는 이것이 없으므로 save 가 합친다: 그대로 두면 판 번호만 새것이라 다른 PC에서 적은 것이 서버에서 사라진다(2026-12-28).
  let unshown: PendingLog | null = null;
  const receive = (got: PendingLog, merged: PendingLog) => { unshown = unshown ? mergePending(unshown, got) : got; wl = merged; };
  /** 화면에 돌려줄 것. 여기서부터 화면의 일지에 모두 들어 있다. */
  const shown = (note: string) => { unshown = null; return { wl, note, read }; };
  const queue = <T>(f: () => Promise<T>): Promise<T> => {
    const p = chain.then(f);
    chain = p.catch(() => {});
    return p;
  };
  // 이 브라우저에 남긴 안 보낸 일지. 못 읽었으면(읽기 실패·모양 이상) 지우지 않는다 — 저장이 성공해도 그대로 두어 일지를 잃지 않게(사후 검토 2026-12-17).
  let unsentUnread = false;
  // undefined = 읽은 대기본 없음, null = 판 번호 도입 전의 대기본.
  let readRev: string | null | undefined;
  const unsent = async (): Promise<Worklog | null> => {
    try {
      const v = (await backend.get(KEY)) as Pending | undefined;
      if (!v) return null;
      const w = readPending(v);
      if (!w) unsentUnread = true;
      else readRev = v.rev ?? null;
      return w;
    } catch { unsentUnread = true; return null; }
  };
  // 다른 창의 미전송 일지까지 함께 남긴다. 판 번호와 본문은 한 트랜잭션에서 바뀐다.
  async function remember(): Promise<string> {
    const rev = crypto.randomUUID();
    let combined = wl, moved = false;
    await changeStored(backend, [KEY, ASIDE], (values) => {
      const old = values.get(KEY) as Pending | undefined;
      const prior = old && readPending(old);
      combined = prior ? mergePending(prior, wl) : wl;
      const changes = new Map<string, unknown>();
      if (old && !prior) {
        const prev = values.get(ASIDE);
        changes.set(ASIDE, [...(Array.isArray(prev) ? prev : []), old]);
        moved = true;
      }
      const ids = combined[FILE_IDS];
      changes.set(KEY, { wl: combined, rev, imports: ids && { ...ids, cases: new Set<string>() } });   // cases: 아직 새로고침하지 않은 옛 화면이 이 칸을 읽는다
      return changes;
    });
    if (combined !== wl) receive(combined, mergePending(combined, wl));
    readRev = rev;
    unsentUnread = false;
    return "이 브라우저에 두었다가 연결되면 저절로 다시 보냅니다." + (moved ? "\n모양이 이상해 읽지 못한 옛 안 보낸 일지는 지우지 않고 따로 옮겨 두었습니다." : "");
  }
  const UNREAD_NOTE = "\n이 브라우저에 남은 안 보낸 일지를 읽지 못했습니다(지우지 않고 둡니다).";
  async function get(): Promise<{ wl: Worklog; gen: string }> {
    const r = await fetchFn("/api/worklog", { headers: { accept: "application/json" } });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error ?? `일지를 못 읽음(${r.status})`);
    const v = j.data == null ? emptyWorklog() : readWorklog(j.data);
    if (!v) throw new Error("서버의 일지 모양이 이상합니다");
    return { wl: v, gen: String(j.generation) };
  }
  async function put(v: PendingLog, conflicts = 0): Promise<string> {
    const r = await fetchFn("/api/worklog", { method: "PUT", headers: { "content-type": "application/json", "x-report-save": "1", "x-worklog-generation": gen, "x-worklog-format": String(WORKLOG_FORMAT) }, body: JSON.stringify(v) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 409 && conflicts < 2) {
      // 서버 일지를 못 읽으면(모양 이상) 합치지 않는다 — 빈 일지와 합쳐 서버 것을 덮어쓰지 않게(검토 2026-11-30).
      const theirs = j.data == null ? emptyWorklog() : readWorklog(j.data);
      if (!theirs) throw new Error("서버의 일지 모양이 이상해 합치지 못했습니다");
      gen = String(j.generation);
      // 보내는 동안 새로 적은 것(save 가 바꾼 wl)까지 합친다. 보낸 사본(v)과 합치면 그 사이 적은 일지를 잃는다(코덱스 검토 화면 틀 H07).
      const next: PendingLog = mergeWorklog(v, wl);
      if (wl[FILE_IDS]) next[FILE_IDS] = wl[FILE_IDS];
      receive(theirs, mergePending(theirs, next));
      return put(wl, conflicts + 1);
    }
    if (!r.ok) throw new Error(j.error ?? `저장 실패(${r.status})`);
    gen = String(j.generation); read = true;   // 서버 판과 맞아 저장됐다 = 서버 것이 모두 들어 있다
    if (wl[FILE_IDS] === v[FILE_IDS]) delete wl[FILE_IDS];
    const warn = j.warn ? `${j.warn}.` : "";
    return conflicts ? ("다른 기기에서 수정 내역과 합쳐 저장했습니다. " + warn).trim() : warn || "저장했습니다.";
  }
  const flush = async (note: string) => { jobs++; try { return await sendAll(note); } finally { jobs--; } };
  async function sendAll(note: string): Promise<{ wl: Worklog; note: string; read: boolean }> {
    let msg: string;
    const sentRev = readRev;
    try { msg = await put(wl); left = false; }
    catch (e) {
      left = true;
      const note = await remember().catch(() => "이 브라우저에도 남기지 못했습니다 — 이 창을 닫기 전에 다시 저장해 주세요.");
      return shown(`서버에 못 보냈습니다(${whyFailed(e)}). ${note}`);
    }
    // 전송 중에 다른 창이 보탠 기록은 새 판이다. 내가 보낸 판만 지운다.
    const cleared = unsentUnread || sentRev === undefined || await changeStored(backend, [KEY], (values) => {
      const old = values.get(KEY) as Pending | undefined;
      return old && (old.rev ?? null) === sentRev ? new Map([[KEY, undefined]]) : new Map();
    }).then(() => true, () => false);
    if (cleared && sentRev === readRev) readRev = undefined;
    const base = msg === "저장했습니다." ? note : msg;
    return shown(base + (unsentUnread ? UNREAD_NOTE : cleared ? "" : " (이 브라우저의 안 보낸 일지 표시는 다음에 정리합니다.)"));
  }
  return {
    current: () => wl,
    behind: () => tried && (left || !read),
    sending: () => jobs > 0,
    // 저장과 한 줄로 선다: 보내는 중에 읽으면 보내기 전의 서버 것을 받아 방금 적은 것이 사라진다. 읽는 사이 화면이 저장한 것은 받은 것과 합친다.
    load() {
      const before = wl;
      return queue(async () => {
        const local = await unsent(), mine = left;   // mine = 못 보낸 것이 이 창에만 남았을 수 있다(브라우저에도 못 남겼을 때): 서버 것으로 갈아 끼우지 않고 합쳐 보낸다
        try {
          const s = await get(); gen = s.gen; read = true;
          receive(s.wl, wl === before && !mine ? s.wl : mergePending(s.wl, wl));
          if (local) receive(local, mergePending(wl, local));
          if (local || mine) return { ...await flush("안 보낸 일지를 함께 저장했습니다."), fresh: true };
          return { ...shown(unsentUnread ? UNREAD_NOTE.trim() : ""), fresh: true };
        } catch (e) {
          if (local) left = true;
          if (local) receive(local, wl === before && !mine ? local : mergePending(local, wl));
          return { ...shown(`서버에서 일지를 못 읽었습니다(${whyFailed(e)}).${local ? "\n이 브라우저에 남은 것을 보입니다." : ""}${unsentUnread ? UNREAD_NOTE : ""}`), fresh: false };
        } finally { tried = true; }
      });
    },
    save(next) {
      wl = unshown ? mergePending(unshown, next) : next;
      jobs++;   // 차례를 기다리는 동안도 보내는 중으로 센다
      return queue(() => flush("저장했습니다.")).finally(() => { jobs--; });
    },
  };
}
