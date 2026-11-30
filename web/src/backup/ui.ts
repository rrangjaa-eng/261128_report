// 백업·복원 화면. 백업은 이 PC에 파일로 내려받고, 복원은 고른 파일을 읽는다. 네트워크로 보내지 않는다.
import "./backup.css";
import { makeStore, indexedDbBackend, type Captures } from "../localstore";
import { makeBackup, readBackup, backupFileName, describeBackup, type Backup } from "./format";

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

/** 확장 자료 + 올린 자료로 백업을 만든다. 확장이 답하지 않으면 만들지 않는다. */
export async function collectBackup(d: { ask: Ask; store: Store; now: Date }): Promise<Backup> {
  const v = extReply(await d.ask({ type: "getAll" }), "자료 요청");
  return makeBackup({ extension: (v.captures ?? {}) as Captures, uploads: await d.store.loadUploads(), now: d.now });
}

/** 확장 자료를 먼저 바꾸고, 된 뒤에 올린 자료를 바꾼다. */
export async function restoreBackup(b: Backup, d: { ask: Ask; store: Store }): Promise<void> {
  extReply(await d.ask({ type: "restore", captures: b.extension }), "되살리기");
  await d.store.replaceAll(b.uploads);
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

export function mountBackup(root: HTMLElement, deps: { ask: Ask; onRestored: () => void; store?: Store }) {
  const store = deps.store ?? makeStore(indexedDbBackend());
  const box = el("section", "backup");
  const save = el("button", "backup-btn", "백업 파일 받기");
  save.type = "button";
  const pick = el("label", "backup-btn", "백업에서 되살리기");
  const file = document.createElement("input");
  file.type = "file";
  file.accept = ".json,application/json";
  pick.append(file);
  const msg = el("p", "backup-msg");
  msg.setAttribute("role", "status");
  const list = el("ul", "backup-list");
  const row = el("div", "backup-row");
  row.append(save, pick);
  box.append(
    el("h2", "", "백업·복원"),
    el("p", "backup-warn", "백업 파일에는 회사 재무 자료가 들어 있습니다. 이 PC 밖으로 옮기지 마세요."),
    row, msg, list,
  );
  root.append(box);

  const say = (t: string, lines: string[] = []) => {
    msg.textContent = t;
    list.replaceChildren(...lines.map((l) => el("li", "", l)));
  };

  save.addEventListener("click", async () => {
    save.disabled = true;
    try {
      const now = new Date();
      const b = await collectBackup({ ask: deps.ask, store, now });
      download(backupFileName(now), JSON.stringify(b));
      say("백업 파일을 내려받았습니다.", describeBackup(b));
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
    const r = readBackup(await f.text());
    if (!r.ok) return say(r.error);
    const lines = describeBackup(r.backup);
    say(`이 백업에 든 것(${new Date(r.backup.madeAt).toLocaleString("ko-KR")} 만듦):`, lines);
    if (!confirm(`지금 자료를 이 백업으로 바꿉니다.\n\n${lines.join("\n")}`)) return say("되살리기를 그만두었습니다.");
    try {
      await restoreBackup(r.backup, { ask: deps.ask, store });
      say("백업에서 되살렸습니다.", lines);
      deps.onRestored();
    } catch (e) {
      say(`되살리지 못했습니다: ${(e as Error).message}`);
    }
  });
}
