// 엑셀 업로드(비상용): 확장 없이 손으로 내려받은 엑셀과 예전 인트라넷 CSV 를 읽어 저장한다.
// 올린 자료는 확장 자료와 함께 본인 버킷 백업에 들어간다(main.ts saveToCloud).
import { indexedDbBackend, makeStore, readNoted, updateStored } from "../localstore";
import { BACKUP_TIMES, readBackupTimes } from "../backup/settings";
import type { CompareRow } from "../backup/compare";
import { fetchPoints, type MergeResult, type SavedPoint } from "../backup/saved";
import { restoreBackupFile, saveBackupFile, type BackupDeps, type Say } from "../backup/ui";
import { mountSheet } from "../report/sheet";
import { KINDS, mergeUpload, parseSheets, UploadError, type Grid, type UploadKind } from "./parse";
import { pointWhen, swapLabel, renderUpload, UPLOAD_SHEET, type UploadView } from "./sheet";
import { readWorkbook } from "./xlsx";
import { readCsv } from "./csv";
import { say } from "../calc/how";
import { cnt } from "../calc/money";

export interface FileLike { name: string; arrayBuffer(): Promise<ArrayBuffer> }
type Store = ReturnType<typeof makeStore>;
type Reader = (buf: ArrayBuffer, name: string) => Promise<Grid[]>;

/** .csv 는 글자 표로, 나머지는 엑셀로 읽는다. */
const readAny: Reader = (buf, name) => (/\.csv$/i.test(name) ? readCsv(buf) : readWorkbook(buf, name));

/** 파일마다 읽어 그 자료에 한 칸(파일 이름)으로 저장하고, 파일마다 결과 한 줄을 돌려준다. 금액은 담지 않는다. */
export async function uploadFiles(files: FileLike[], store: Store, read: Reader = readAny,
  now: () => string = () => new Date().toISOString()): Promise<string[]> {
  const lines: string[] = [];
  for (const f of files) {
    try {
      const { kind, rows } = parseSheets(await read(await f.arrayBuffer(), f.name), f.name);
      const at = now();
      await store.saveUpload(kind, prev => mergeUpload(prev, kind, f.name, rows, at));
      lines.push(`${f.name}: ${KINDS[kind].short} ${cnt(rows.length)}행 저장`);
    } catch (e) {
      lines.push(e instanceof UploadError ? e.message : `${f.name}: 읽지 못했습니다 (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  return lines;
}

/** el 에 끌어다 놓은 파일을 받는다(파일을 끌 때만). area 를 넓히면 그 안 어디에 놓아도 받고, 표시는 el 에 한다. el 이 안 보이면 받지 않는다. */
export function takeDrop(el: HTMLElement, take: (files: File[]) => unknown, area: HTMLElement = el): void {
  const mine = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files") && el.offsetParent !== null;
  area.addEventListener("dragover", (e) => { if (!mine(e)) return; e.preventDefault(); el.classList.add("is-over"); });
  area.addEventListener("dragleave", (e) => { if (!area.contains(e.relatedTarget as Node | null)) el.classList.remove("is-over"); });
  area.addEventListener("drop", (e) => { if (!mine(e)) return; e.preventDefault(); el.classList.remove("is-over"); void take(Array.from(e.dataTransfer?.files ?? [])); });
}

export const VIEW_ONLY = "읽기 전용 보기라 올리지 않았습니다. 수집 확장이 있는 PC에서 올리세요.";
/** 받은 자료 쪽 끌어 놓기 칸(2026-12-01 시안): 엑셀 업로드와 같은 길(uploadFiles)로 저장한다. */
export function mountDrop(el: HTMLElement, onChange: () => void, store: Store = makeStore(indexedDbBackend()), readOnly: () => boolean = () => false): void {
  const input = el.querySelector<HTMLInputElement>("input[type=file]"), msg = el.querySelector<HTMLElement>(".drop-msg");
  async function take(files: File[]) {
    if (!files.length) return;
    if (readOnly()) { if (msg) msg.textContent = ` · ${VIEW_ONLY}`; return; }
    if (msg) msg.textContent = " · 읽는 중…";
    const lines = await uploadFiles(files, store);
    if (msg) msg.textContent = ` · ${lines.join(" / ")}`;
    onChange();
  }
  input?.addEventListener("change", () => { void take(Array.from(input.files ?? [])).then(() => { input.value = ""; }); });
  takeDrop(el, take);
}

export interface UploadPage { /** 자료가 바뀐 뒤 표를 다시 그린다(결과 글은 그대로). */ draw(): void }
type Deps = BackupDeps & { /** 자료가 바뀜(올리기·지우기·되돌리기). */ onChange: () => void; view: () => Omit<UploadView, "backup" | "points" | "pointsNote" | "compare">; saved: { compare(name: string, madeAt: string | null): Promise<Compared | null | "wait"> } };
/** 고른 기록과 지금 값의 다른 곳. null = 기록을 못 읽음, "wait" = 화면이 아직 자료를 읽는 중이라 이름을 붙일 수 없음. apply = 고른 것만 그때 값으로("moved" = 견준 뒤 지금 값이 바뀌어 바꾸지 않음). */
export interface Compared { rows: CompareRow[]; apply(picked: CompareRow[]): Promise<MergeResult | "moved"> }

/** 자료 › 엑셀 업로드·백업(#data/upload). 결과 글과 파일 고르기는 표 밖에 두어 표를 다시 그려도 남는다. */
export function mountUploadPage(root: HTMLElement, d: Deps): UploadPage {
  root.innerHTML = `<div class="up-say" role="status"><p class="tool-msg"></p><ul class="tool-list"></ul></div><input type="file" id="up-files" hidden multiple accept=".xlsx,.csv"><input type="file" id="up-backup" hidden accept=".json,application/json"><div class="up-slot"></div>`;
  const q = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!, slot = q(".up-slot"), files = q<HTMLInputElement>("#up-files"), back = q<HTMLInputElement>("#up-backup");
  let points: SavedPoint[] | undefined, pointsNote: string | undefined, last: UploadView["backup"], busy = false;
  let compare: (Compared & { point: SavedPoint; picked: Set<string> }) | undefined;
  const post: Say = (t, lines = []) => {
    q(".tool-msg").innerHTML = say(t);
    q(".tool-list").replaceChildren(...lines.map((l) => Object.assign(document.createElement("li"), { textContent: l })));
  };
  const sheet = mountSheet(slot, UPLOAD_SHEET, "uploadSpan", () => renderUpload({ ...d.view(), backup: last, points, pointsNote, compare }));
  const draw = () => {
    if (slot.firstElementChild) sheet.redraw();
    else { const settle = sheet.hold(); slot.innerHTML = sheet.fresh(); settle(); }
  };
  const land = () => {
    const to = goTo; goTo = undefined;
    if (!to || (document.activeElement && document.activeElement !== document.body)) return;
    root.querySelector<HTMLElement>(to)?.focus();
  };
  /** 한 번에 하나만(누른 것이 끝나기 전에 또 누르지 않게). */
  const once = async (run: () => Promise<unknown>) => {
    if (busy) return post(q(".tool-msg").textContent ?? "", ["앞 일이 아직 끝나지 않았습니다. 끝난 뒤 다시 해 주세요."]);
    busy = true; root.setAttribute("aria-busy", "true");
    try { await run(); } catch (e) { post(`하지 못했습니다: ${(e as Error)?.message ?? e}`); } finally { busy = false; root.removeAttribute("aria-busy"); draw(); land(); }
  };
  const readLast = async () => { last = readBackupTimes(await readNoted(d.backend, BACKUP_TIMES, "백업한 때")); };
  const mark = async (k: "save" | "restore") => {
    try { last = await updateStored(d.backend, BACKUP_TIMES, readBackupTimes, (t) => ({ ...t, [k]: new Date().toISOString() })); }
    catch { /* 알림은 updateStored 가 냈다. 때를 못 적어도 백업·되돌리기는 끝난 일이므로 이어 간다. */ }
  };

  const upload = (fs: File[]) => (fs.length ? once(async () => {
    if (d.view().readOnly) return post(VIEW_ONLY);
    post("읽는 중…");
    const lines = await uploadFiles(fs, d.store);
    post(`파일 ${cnt(fs.length)}개를 읽었습니다.`, lines);
    d.onChange();
  }) : undefined);
  const remove = (kind: UploadKind, file?: string) => once(async () => {
    const parts = (await d.store.loadUploads())[kind]?.parts ?? {}, names = Object.keys(parts).filter((f) => file === undefined || f === file), n = names.reduce((s, f) => s + (parts[f]?.rows.length ?? 0), 0);
    if (!names.length) { post("이미 지워졌습니다."); return d.onChange(); }
    if (!confirm(`올린 ${KINDS[kind].short} ${cnt(n)}줄을 지웁니다.\n${names.join("\n")}\n\n자동으로 받은 자료는 그대로입니다. 다시 쓰려면 파일을 다시 올려야 합니다.`)) return post("지우지 않았습니다.");
    const gone = await d.store.removeUpload(kind, names.map((f) => ({ name: f, at: parts[f]!.at })));
    post(gone === names.length ? `올린 ${KINDS[kind].short} ${cnt(n)}줄을 지웠습니다.` : `파일 ${cnt(names.length)}개 가운데 ${cnt(gone)}개를 지웠습니다. 나머지는 그 사이 바뀌어 그대로 두었습니다.`);
    d.onChange();
  });
  const look = () => once(async () => {
    const tell = (t: string, note?: string) => { pointsNote = note; post(t); draw(); };
    tell("기록을 읽는 중입니다…", "기록을 읽는 중입니다…");
    const got = await fetchPoints();
    if (typeof got === "string") return tell(`기록을 읽지 못했습니다: ${got}`, `기록을 읽지 못했습니다(${got}). 「기록 보기」를 다시 눌러 주세요.`);
    points = got; compare = undefined;
    tell(points.length ? `기록 ${cnt(points.length)}곳을 찾았습니다(최근 것부터).` : "기록이 없습니다.");
  });
  const WAIT = "화면에 자료가 아직 없습니다. 자료를 다 읽은 뒤 다시 눌러 주세요. 받은 자료가 없으면 「자료 수집」부터 하세요.";
  const failed = (got: null | "wait") => (got === "wait" ? WAIT : LOST);
  /** 다시 그리며 사라진 단추에 있던 초점을 다음에 볼 곳으로. once 가 끝나며 그린 뒤에 옮긴다. */
  let goTo: string | undefined;
  const LOST = "기록이 바뀌었거나 읽지 못했습니다. 「기록 보기」를 다시 눌러 주세요.";
  const open = async (p: SavedPoint) => {
    const got = await d.saved.compare(p.name, p.madeAt);
    if (got && got !== "wait") compare = { ...got, point: p, picked: new Set(got.rows.filter((r) => r.blank).map((r) => r.path)) };
    return got;
  };
  const look1 = (p: SavedPoint) => once(async () => {
    post("지금 값과 견주는 중…");
    const got = await open(p);
    goTo = got && got !== "wait" ? got.rows.some((r) => !r.stuck) ? "[data-cell]" : '[data-bk="points"]' : undefined;
    post(!got || got === "wait" ? failed(got) : got.rows.length ? `${pointWhen(p)}의 기록과 다른 곳이 ${cnt(got.rows.length)}가지입니다. 바꿀 것을 고르세요.` : `${pointWhen(p)}의 기록에 있는 직접 정한 값이 지금 값과 같습니다.`);
  });
  const swap = () => once(async () => {
    const c = compare, rows = c?.rows.filter((r) => c.picked.has(r.path)) ?? [];
    if (!c || !rows.length) return;
    if (d.view().readOnly) return post("읽기 전용 보기라 바꾸지 않았습니다. 수집 확장이 있는 PC에서 하세요.");
    const over = rows.filter((r) => !r.blank).length;
    if (over && !confirm(`지금 값 ${cnt(over)}가지가 ${pointWhen(c.point)}의 값으로 바뀝니다.`)) return post("바꾸지 않았습니다.");
    post("바꾸는 중…");
    const r = await c.apply(rows);
    if (r === "moved") {
      const again = await open(c.point);
      if (!again || again === "wait") { compare = undefined; return post(`견준 뒤에 지금 값이 바뀌어 아무것도 바꾸지 않았습니다. ${failed(again)}`); }
      goTo = "[data-cell]";
      return post("견준 뒤에 지금 값이 바뀌어 아무것도 바꾸지 않았습니다. 새로 견준 표에서 다시 고르세요.");
    }
    compare = undefined; goTo = '[data-bk="look"]';
    const parts = [r.fixes ? `직접 정한 것 ${cnt(r.fixes)}건` : "", ...r.settings, r.edits ? `대표 보고 수정값 ${cnt(r.edits)}항목` : "", r.transfers ? `이체 파일 기록 ${cnt(r.transfers)}건` : ""].filter(Boolean);
    post(`${pointWhen(c.point)}의 값으로 바꿨습니다: ${parts.join(" · ")}. 화면을 다시 계산했습니다.`);
  });

  files.addEventListener("change", () => { const fs = Array.from(files.files ?? []); files.value = ""; void upload(fs); });
  back.addEventListener("change", () => {
    const f = back.files?.[0]; back.value = "";
    if (f) void once(async () => { if (await restoreBackupFile(f, d, post)) { await mark("restore"); d.onChange(); } });
  });
  root.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b) return;
    const s = b.dataset;
    if (busy && (s.upPick !== undefined || s.upDel || s.bk || s.point)) void once(async () => undefined);   // 알림만
    else if (s.upPick !== undefined) files.click();
    else if (s.upDel) void remove(s.upDel as UploadKind, s.file);
    else if (s.bk === "save") void once(async () => { if (await saveBackupFile(d, post)) await mark("save"); });
    else if (s.bk === "restore") back.click();
    else if (s.bk === "look") void look();
    else if (s.point) { const p = points?.[Number(s.point)]; if (p) void look1(p); }
    else if (s.bk === "points") { const i = points?.indexOf(compare!.point) ?? -1; compare = undefined; draw(); goTo = i < 0 ? '[data-bk="look"]' : `[data-point="${i}"]`; land(); }
    else if (s.bk === "swap") void swap();
  });
  root.addEventListener("change", (e) => {
    const c = e.target as HTMLInputElement, cell = c.dataset?.cell;
    if (!compare || cell === undefined) return;
    if (c.checked) compare.picked.add(cell); else compare.picked.delete(cell);
    const b = q<HTMLButtonElement>('[data-bk="swap"]');
    b.disabled = !compare.picked.size; b.textContent = swapLabel(compare.picked.size);
  });
  takeDrop(root, upload, document.body);   // 제목 줄·표 아래 빈 곳에 놓아도 브라우저가 파일을 열지 않게
  void readLast().then(draw);
  draw();
  return { draw };
}
