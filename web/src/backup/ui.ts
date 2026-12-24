// 백업·복원 화면. 백업은 이 PC에 파일로 내려받고, 복원은 고른 파일을 읽는다. 네트워크로 보내지 않는다.
import { changeStored, makeStore, type Backend } from "../localstore";
import { readBackupSnapshot } from "./snapshot";
import { goodCaptures, makeBackup, readBackup, backupFileName, describeBackup, type Backup } from "./format";
import { readSavedAt, restoredStamps, SAVED_AT_KEY, TRACKED_KEYS } from "./savedAt";
import { FIXES_KEY, readFixes } from "../calc/fixes";
import { EDITS_KEY, readEdits } from "../report/edits";
import { TRANSFER_KEY, mergeLogs, readLogs } from "../transfer/history";
import { describePoint, fetchPoints, type MergeResult } from "./saved";
import { cnt } from "../calc/money";
import { seoulWhen } from "../calc/util";

export type Answer = { ok: true; value: unknown } | { ok: false; error: string };
export type Ask = (msg: unknown) => Promise<Answer>;
type Store = Pick<ReturnType<typeof makeStore>, "loadUploads" | "replaceAll">;

/** 확장의 답에서 ok 가 아니면 오류 글을 꺼낸다. */
function extReply(r: Answer, what: string): Record<string, unknown> {
  if (!r.ok) throw new Error(`확장 프로그램에 닿지 못했습니다(${r.error}).`);
  const v = r.value as Record<string, unknown> | undefined;
  if (!v?.ok) throw new Error(typeof v?.error === "string" ? v.error : `확장 프로그램이 ${what}에 답하지 않았습니다.`);
  return v;
}

/** 확장 자료 + 올린 자료로 백업을 만든다.
 *  확장에 닿지 못하면(설치 안 됨) 올린 자료만 담고 표시한다. 확장이 오류로 답하면 만들지 않는다. */
export async function collectBackup(d: { ask: Ask; store: Store; backend?: Backend; now: Date; reportEdits?: Record<string, unknown>; checkFixes?: Record<string, unknown>; settings?: Record<string, unknown> }): Promise<Backup> {
  const r = await d.ask({ type: "getAll" });
  const extension = r.ok ? extReply(r, "자료 요청").captures : {};
  if (!goodCaptures(extension)) throw new Error("확장 자료를 온전히 받지 못했습니다");
  const data = d.backend ? await readBackupSnapshot(d.backend) : {
    uploads: await d.store.loadUploads(), reportEdits: d.reportEdits, checkFixes: d.checkFixes, settings: d.settings,
  };
  return makeBackup({ ...data, extension, now: d.now, extensionSkipped: !r.ok });
}

export type RestoreResult = { extension: "restored" | "notInBackup" | "unreachable" };

/** 올린 자료를 먼저 바꾸고(실패하면 아무것도 안 바뀜), 그다음 확장 자료를 바꾼다.
 *  확장이 거절하면 올린 자료를 원래대로 돌린다. 확장에 닿지 못하면 올린 자료만 되살린다. */
async function restoreCaptures(b: Backup, d: { ask: Ask; store: Store }): Promise<RestoreResult> {
  const before = await d.store.loadUploads();
  await d.store.replaceAll(b.uploads);
  if (b.extensionSkipped) return { extension: "notInBackup" };
  const r = await d.ask({ type: "restore", captures: b.extension });
  if (!r.ok) return { extension: "unreachable" };
  try {
    extReply(r, "복원");
  } catch (e) {
    await d.store.replaceAll(before);
    throw e;
  }
  return { extension: "restored" };
}

type RestoreDeps = { ask: Ask; store: Store; backend?: Backend; now?: () => Date;
  edits?: { restore(v: unknown): Promise<void> }; fixes?: { restore(v: unknown): Promise<void> }; settings?: { restore(v: unknown): Promise<void> } };

export async function restoreBackup(b: Backup, d: RestoreDeps): Promise<RestoreResult> {
  const result = await restoreCaptures(b, d);
  if (b.reportEdits) await d.edits?.restore(b.reportEdits);
  if (b.checkFixes) await d.fixes?.restore(b.checkFixes);
  if (b.settings) await d.settings?.restore(b.settings);
  // 이체 기록은 기존 경고를 잃지 않게 합치고, 복원한 칸에는 복원한 시각을 적는다.
  if (d.backend) {
    const at = (d.now?.() ?? new Date()).toISOString();
    const value = (k: string) => k === FIXES_KEY ? b.checkFixes && readFixes(b.checkFixes) : k === EDITS_KEY ? b.reportEdits && readEdits(b.reportEdits) : b.settings?.[k];
    await changeStored(d.backend, [TRANSFER_KEY, SAVED_AT_KEY, ...TRACKED_KEYS], old => {
      const next = new Map<string, unknown>();
      if (b.transferLog?.length) {
        const { merged, added } = mergeLogs(readLogs(old.get(TRANSFER_KEY)), b.transferLog);
        if (added) next.set(TRANSFER_KEY, merged);
      }
      next.set(SAVED_AT_KEY, restoredStamps(readSavedAt(old.get(SAVED_AT_KEY)), k => old.get(k), { value, savedAt: b.savedAt }, at));
      return next;
    });
  }
  return result;
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = "") => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.textContent = text;
  return e;
};

export function mountBackup(root: HTMLElement, deps: { ask: Ask; backend: Backend; onRestored: () => void; store?: Store; edits?: { restore: (v: unknown) => Promise<void> }; fixes?: { restore: (v: unknown) => Promise<void> }; settings?: { restore: (v: unknown) => Promise<void> }; saved?: { apply: (name: string, madeAt: string | null) => Promise<MergeResult | null> } }) {
  const store = deps.store ?? makeStore(deps.backend);
  const box = el("section", "tool");
  const save = el("button", "tool-btn", "백업 파일 받기");
  save.type = "button";
  const pick = el("label", "tool-btn", "백업에서 복원");
  const file = document.createElement("input");
  file.type = "file";
  file.accept = ".json,application/json";
  pick.append(file);
  const msg = el("p", "tool-msg");
  msg.setAttribute("role", "status");
  const list = el("ul", "tool-list");
  const row = el("div", "tool-row");
  row.append(save, pick);
  box.append(
    el("h2", "", "백업·복원"),
    el("p", "tool-hint tool-warn", "백업 파일에는 회사 재무 자료가 들어 있습니다. 이 PC 밖으로 옮기지 마세요."),
    row, msg, list,
  );
  root.append(box);
  if (deps.saved) mountSavedPoints(root, deps.saved);

  const say = (t: string, lines: string[] = []) => {
    msg.textContent = t;
    list.replaceChildren(...lines.map((l) => el("li", "", l)));
  };

  save.addEventListener("click", async () => {
    save.disabled = true;
    try {
      const now = new Date();
      const b = await collectBackup({ ask: deps.ask, store, backend: deps.backend, now });
      download(backupFileName(now), JSON.stringify(b));
      say(b.extensionSkipped ? "백업 파일을 내려받았습니다. 확장 프로그램이 없어 확장 자료는 빠졌습니다." : "백업 파일을 내려받았습니다.", describeBackup(b));
    } catch (e) {
      say(`백업하지 못했습니다: ${(e as Error).message}`);
    } finally {
      save.disabled = false;
    }
  });

  file.addEventListener("change", async () => {
    const f = file.files?.[0];
    file.value = "";
    if (!f) return;
    file.disabled = true;
    pick.classList.add("is-busy");
    try {
      const r = readBackup(await f.text());
      if (!r.ok) return say(r.error);
      const lines = describeBackup(r.backup);
      say(`이 백업에 든 것(${seoulWhen(r.backup.madeAt) ?? r.backup.madeAt} 만듦):`, lines);
      if (!confirm(`지금 자료를 이 백업으로 바꿉니다.\n\n${lines.join("\n")}`)) return say("복원을 그만두었습니다.");
      const done = await restoreBackup(r.backup, { ...deps, store });
      say({
        restored: "백업에서 되살렸습니다.",
        notInBackup: "백업을 복원했습니다. 이 백업에 없는 확장 자료는 그대로 두었습니다.",
        unreachable: "확장 자료 외의 백업 내용을 되살렸습니다. 확장 프로그램이 없어 확장 자료는 되살리지 못했습니다.",
      }[done.extension], lines);
      deps.onRestored();
    } catch (e) {
      say(`되살리지 못했습니다: ${(e as Error).message}`);
    } finally {
      file.disabled = false;
      pick.classList.remove("is-busy");
    }
  });
}

/** 백업 시각 → 「12월 17일 09:30」(서울, calc/util seoulWhen 과 같은 꼴). 시각이 없으면 파일 이름의 시각. */
const when = (iso: string | null, name: string) => {
  const w = iso ? seoulWhen(iso) : null;
  if (w) return w;
  const m = name.match(/(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})/); return m ? `${+m[2]}월 ${+m[3]}일 ${m[4]}:${m[5]}` : name;
};

/** 클라우드 기록에서 직접 정한 값 되살리기(사용자 2026-12-01: 브라우저를 지워 거래처 잇기가 사라짐).
 *  고른 시점의 값을 지금 값에 더한다. 지금 값은 지우지 않고, 받은 자료는 건드리지 않는다. */
function mountSavedPoints(root: HTMLElement, saved: { apply: (name: string, madeAt: string | null) => Promise<MergeResult | null> }) {
  const box = el("section", "tool");
  const look = el("button", "tool-btn", "클라우드 기록 보기");
  look.type = "button";
  const msg = el("p", "tool-msg"); msg.setAttribute("role", "status");
  const tbl = el("div", "saved-points");
  box.append(el("h2", "", "직접 설정값 복원"),
    el("p", "tool-hint", "거래처 연결·결산 답·최소 보유현금처럼 직접 설정값은 저장할 때마다 본인 클라우드에 기록이 남습니다. 시점을 선택하면 그때 값을 지금 값에 더합니다(지금 값은 그대로, 수집 자료는 안 변경)."),
    look, msg, tbl);
  root.append(box);
  look.addEventListener("click", async () => {
    look.disabled = true; tbl.replaceChildren(); msg.textContent = "기록을 읽는 중입니다(처음엔 조금 걸립니다)…";
    const got = await fetchPoints();
    look.disabled = false;
    if (typeof got === "string") { msg.textContent = `기록을 읽지 못했습니다: ${got}`; return; }
    const ps = got.points;
    msg.textContent = (ps.length ? `값이 바뀐 시점 ${cnt(ps.length)}곳(최근 것부터).` : "기록이 없습니다.") + (got.warn ? ` ${got.warn}.` : "");
    const t = document.createElement("table");
    t.innerHTML = `<thead><tr><th>시점</th><th>그때 직접 설정값</th><th></th></tr></thead>`;
    const tb = document.createElement("tbody");
    for (const p of ps) {
      const tr = document.createElement("tr");
      const b = el("button", "tool-btn is-small", "이 값 더하기"); b.type = "button";
      tr.append(el("td", "", when(p.madeAt, p.name)), el("td", "", describePoint(p)), el("td", ""));
      tr.lastElementChild!.append(b);
      b.addEventListener("click", async () => {
        b.disabled = true; msg.textContent = "되살리는 중…";
        const r = await saved.apply(p.name, p.madeAt).catch(() => null);
        if (!r) { msg.textContent = "기록이 바뀌었거나 읽지 못했습니다. 목록을 다시 조회해 주세요."; return; }
        const parts = [r.fixes ? `직접 정한 것 ${cnt(r.fixes)}건` : "", ...r.settings, r.edits ? `대표 보고 수정값 ${r.edits}항목` : ""].filter(Boolean);
        msg.textContent = parts.length ? `되살렸습니다: ${parts.join(" · ")}. 화면을 다시 계산했습니다.` : "더할 값이 없습니다(이미 다 있음).";
      });
      tb.append(tr);
    }
    t.append(tb);
    tbl.replaceChildren(t);
  });
}
