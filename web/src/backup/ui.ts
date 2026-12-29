// 백업·복원. 화면은 upload/ui.ts(자료 › 엑셀 업로드·백업). 백업은 이 PC에 파일로 내려받고, 복원은 고른 파일을 읽는다. 네트워크로 보내지 않는다.
import { downloadFile } from "../download";
import { changeStored, makeStore, type Backend, type Captures } from "../localstore";
import { readBackupSnapshot } from "./snapshot";
import { goodCaptures, makeBackup, readBackup, backupFileName, describeBackup, type Backup } from "./format";
import { readSavedAt, restoredStamps, SAVED_AT_KEY, TRACKED_KEYS } from "./savedAt";
import { FIXES_KEY, readFixes } from "../calc/fixes";
import { EDITS_KEY, readEdits } from "../report/edits";
import { TRANSFER_KEY, mergeLogs, readLogs } from "../transfer/history";
import { seoulWhen } from "../calc/util";
import { FILL_EXT_VERSION, isOlder } from "../extversion";
import { restoredSources } from "../../../server/source-merge.mjs";
import type { Fresh } from "../cloudFresh";
import { restoredArchive } from "../../../server/submissions.mjs";
import { isObj } from "../../../server/worklog.mjs";
import { cnt } from "../calc/money";
import { linesOf } from "../calc/how";
import type { Worklog } from "../worklog/model";

export type Answer = { ok: true; value: unknown } | { ok: false; error: string };
export type Ask = (msg: unknown) => Promise<Answer>;
/** 업무일지와 주고받기(worklog/ui.ts backup). read·fill 이 null 이면 서버의 일지를 읽지 못한 것. */
export interface WorklogBackup { read(): Promise<Worklog | null>; fill(w: Worklog): Promise<Filled | null> }
/** added = 채운 일지·할 일·업무 보고 수, sent = 클라우드까지 저장했나. */
export interface Filled { added: number; /** 일지·할 일·업무 보고가 아닌 값(작성 이름, 결산 소요일 등)도 채움 */ rest?: boolean; sent: boolean }
type Store = Pick<ReturnType<typeof makeStore>, "loadUploads" | "loadAll" | "replaceAll">;

/** 확장의 답에서 ok 가 아니면 오류 글을 꺼낸다. */
function extReply(r: Answer, what: string): Record<string, unknown> {
  if (!r.ok) throw new Error(`확장 프로그램에 닿지 못했습니다(${r.error}).`);
  const v = r.value as Record<string, unknown> | undefined;
  if (!v?.ok) throw new Error(typeof v?.error === "string" ? v.error : `확장 프로그램이 ${what}에 답하지 않았습니다.`);
  return v;
}

/** 확장 자료 + 올린 자료로 백업을 만든다.
 *  확장에 닿지 못하면(설치 안 됨) 올린 자료만 담고 표시한다. 확장이 오류로 답하면 만들지 않는다. */
export async function collectBackup(d: { ask: Ask; store: Store; backend?: Backend; now: Date; reportEdits?: Record<string, unknown>; checkFixes?: Record<string, unknown>; settings?: Record<string, unknown>; worklog?: WorklogBackup }): Promise<Backup> {
  const r = await d.ask({ type: "getAll" });
  const extension = r.ok ? extReply(r, "자료 요청").captures : {};
  if (!goodCaptures(extension)) throw new Error("확장 자료를 온전히 받지 못했습니다");
  const data = d.backend ? await readBackupSnapshot(d.backend) : {
    uploads: await d.store.loadUploads(), reportEdits: d.reportEdits, checkFixes: d.checkFixes, settings: d.settings,
  };
  const worklog = d.worklog && await d.worklog.read().catch((e) => { console.error("백업에 담을 업무일지를 읽지 못했습니다", e); return null; });
  const b = makeBackup({ ...data, extension, now: d.now, extensionSkipped: !r.ok, worklog });
  return d.worklog && !worklog ? { ...b, worklogSkipped: true } : b;
}

/** worklog: 채운 결과. null = 채우지 못함, 없음 = 백업에 업무일지가 없음. */
export type RestoreResult = { extension: "restored" | "notInBackup" | "unreachable"; worklog?: Filled | null };

/** 올린 자료를 먼저 바꾸고(실패하면 아무것도 안 바뀜), 그다음 확장 자료를 바꾼다.
 *  확장이 거절하면 올린 자료를 원래대로 돌린다. 확장에 닿지 못하면 올린 자료만 되살린다.
 *  되돌린 때를 조각마다 적고 이 PC와 클라우드 최신본에 있던 다른 조각은 뺀 기록으로 남겨, 다음에 열 때 되돌리기 전 자료로 도로 바뀌지 않게 한다.
 *  클라우드를 확인하지 못하면 무엇을 빼야 하는지 모르므로 시작하지 않는다. */
async function restoreCaptures(b: Backup, d: Pick<RestoreDeps, "ask" | "store" | "fresh">, at: string): Promise<RestoreResult> {
  const before = await d.store.loadAll();
  let held: Captures = {};
  if (!b.extensionSkipped) {
    const ping = await d.ask({ type: "ping" }), version = ping.ok ? (ping.value as { version?: string } | undefined)?.version : undefined;
    if (ping.ok && (!version || isOlder(version, FILL_EXT_VERSION))) throw new Error(`수집 확장을 ${FILL_EXT_VERSION} 이상으로 바꾼 뒤 되돌려 주세요(설치 ${version ?? "판 모름"}). 아무것도 바꾸지 않았습니다.`);
    const now = await d.ask({ type: "getAll" }), cur = now.ok ? (now.value as { captures?: unknown } | undefined)?.captures : undefined;
    if (goodCaptures(cur)) held = cur;
  }
  const all = await d.fresh?.({ extension: held, uploads: before });
  if (all?.state === "failed") throw new Error(`내 구글 클라우드의 최신 자료를 확인하지 못했습니다(${all.error}). 잠시 뒤 다시 되돌려 주세요. 아무것도 바꾸지 않았습니다.`);
  const extension = b.extensionSkipped ? null : restoredSources(b.extension, all?.extension ?? held, at, "extension");
  await d.store.replaceAll(restoredSources(b.uploads, all?.uploads ?? before, at, "uploads"));
  if (!extension) return { extension: "notInBackup" };
  const r = await d.ask({ type: "restore", captures: extension });
  if (!r.ok) return { extension: "unreachable" };
  try {
    extReply(r, "복원");
  } catch (e) {
    await d.store.replaceAll(before);
    throw e;
  }
  return { extension: "restored" };
}

type RestoreDeps = { ask: Ask; store: Store; /** 이 PC 자료를 클라우드 최신본과 견주기(cloudFresh.ts). */ fresh?: (mine: { extension: Captures; uploads: Captures }) => Promise<Fresh>; backend?: Backend; now?: () => Date;
  edits?: { restore(v: unknown): Promise<void> }; fixes?: { restore(v: unknown): Promise<void> }; settings?: { restore(v: unknown): Promise<void> };
  /** 다 되돌린 뒤 저장된 값을 들고 있는 화면이 다시 읽게 한다(이체 기록까지 쓴 맨 뒤에 한 번). */ reread?: () => Promise<unknown>;
  worklog?: WorklogBackup };

export async function restoreBackup(b: Backup, d: RestoreDeps): Promise<RestoreResult> {
  const at = (d.now?.() ?? new Date()).toISOString();
  const archive = b.settings?.reportArchive, settings = b.settings && (isObj(archive) ? { ...b.settings, reportArchive: restoredArchive(archive, at) } : b.settings);
  const result = await restoreCaptures(b, d, at);
  if (b.reportEdits) await d.edits?.restore(b.reportEdits);
  if (b.checkFixes) await d.fixes?.restore(b.checkFixes);
  if (settings) await d.settings?.restore(settings);
  // 이체 기록은 기존 경고를 잃지 않게 합치고, 복원한 칸에는 복원한 시각을 적는다.
  if (d.backend) {
    const value = (k: string) => k === FIXES_KEY ? b.checkFixes && readFixes(b.checkFixes) : k === EDITS_KEY ? b.reportEdits && readEdits(b.reportEdits) : settings?.[k];
    await changeStored(d.backend, [TRANSFER_KEY, SAVED_AT_KEY, ...TRACKED_KEYS], old => {
      const next = new Map<string, unknown>();
      if (b.transferLog?.length) {
        const { merged, changed } = mergeLogs(readLogs(old.get(TRANSFER_KEY)), b.transferLog);
        if (changed) next.set(TRANSFER_KEY, merged);
      }
      next.set(SAVED_AT_KEY, restoredStamps(readSavedAt(old.get(SAVED_AT_KEY)), k => old.get(k), { value, savedAt: b.savedAt }, at));
      return next;
    });
  }
  await d.reread?.();
  if (!b.worklog || !d.worklog) return result;
  // 업무일지는 서버에 있어 따로 채운다. 못 채워도 위에서 되돌린 것은 그대로다.
  return { ...result, worklog: await d.worklog.fill(b.worklog).catch((e) => { console.error("백업의 업무일지를 채우지 못했습니다", e); return null; }) };
}

/** 업무일지를 채운 결과 글. */
export const worklogText = (f: Filled | null | undefined): string => f === undefined ? "" : !f ? linesOf("업무일지는 채우지 못했습니다(서버의 일지를 읽지 못함).", "연결된 뒤 같은 파일로 다시 되돌리면 채웁니다.")
  : !f.added && !f.rest ? "업무일지는 빠진 것이 없어 그대로 두었습니다."
  : linesOf(f.added ? `업무일지에 없던 ${cnt(f.added)}건을 채웠습니다.` : "일지는 빠진 것이 없고, 작성 이름·결산 소요일 같은 나머지 값을 채웠습니다.", !f.sent && "클라우드에는 아직 못 보냈습니다.", !f.sent && "연결되면 저절로 다시 보냅니다.");
/** 백업을 받은 결과 글: 빠진 것이 있으면 함께 말한다. */
export const savedText = (b: Backup): string => linesOf("백업 파일을 내려받았습니다.", b.extensionSkipped && "확장 프로그램이 없어 확장 자료는 빠졌습니다.", b.worklogSkipped && "업무일지를 읽지 못해 업무일지는 빠졌습니다.", b.worklogSkipped && "업무일지가 열리는지 보고 다시 받아 주세요.");

/** 결과 글: 한 줄과 그 아래 목록(upload/ui.ts 가 보여 준다). */
export type Say = (text: string, lines?: string[]) => void;
export type BackupDeps = Omit<RestoreDeps, "store" | "backend" | "fresh"> & { fresh: NonNullable<RestoreDeps["fresh"]>; store: ReturnType<typeof makeStore>; backend: Backend };

/** 백업 파일을 이 PC에 내려받는다. 받았으면 true. */
export async function saveBackupFile(d: BackupDeps, say: Say): Promise<boolean> {
  try {
    const now = new Date(), b = await collectBackup({ ask: d.ask, store: d.store, backend: d.backend, now, worklog: d.worklog });
    downloadFile(backupFileName(now), JSON.stringify(b), "application/json");
    say(savedText(b), describeBackup(b));
    return true;
  } catch (e) { say(`백업하지 못했습니다: ${(e as Error).message}`); return false; }
}

/** 되돌린 확장 자료는 다음 수집이 새로 받은 것으로 바꾼다. */
const HOURLY = "위하고·인트라넷 자료는 다음에 수집할 때 새로 받은 것으로 바뀝니다. 되돌린 자료를 그대로 두고 보려면 자료 화면 맨 위 줄에서 「자동 수집」을 꺼 두세요.";
/** 고른 백업 파일로 되돌린다. 무엇이 들었는지 보여 주고 먼저 묻는다. 되돌렸으면 true. */
export async function restoreBackupFile(f: { text(): Promise<string> }, d: BackupDeps, say: Say, sure: (t: string) => boolean = (t) => confirm(t)): Promise<boolean> {
  try {
    const r = readBackup(await f.text());
    if (!r.ok) { say(r.error); return false; }
    const lines = describeBackup(r.backup), made = seoulWhen(r.backup.madeAt) ?? r.backup.madeAt;
    say(`이 백업에 든 것(${made} 만듦):`, lines);
    if (!sure(`지금 자료를 이 백업(${made} 만듦)으로 바꿉니다.\n\n${lines.join("\n")}`)) { say("되돌리지 않았습니다."); return false; }
    const done = await restoreBackup(r.backup, d);
    say(linesOf({
      restored: linesOf("백업에서 되살렸습니다.", HOURLY),
      notInBackup: linesOf("백업을 복원했습니다.", "이 백업에 없는 확장 자료는 그대로 두었습니다.", HOURLY),
      unreachable: linesOf("확장 자료 외의 백업 내용을 되살렸습니다.", "확장 프로그램이 없어 확장 자료는 되살리지 못했습니다."),
    }[done.extension], worklogText(done.worklog)), lines);
    return true;
  } catch (e) { say(`되살리지 못했습니다: ${(e as Error).message}`); return false; }
}
