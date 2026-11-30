// 모은 자료를 이 PC 브라우저(chrome.storage.local)에만 둔다. 밖으로 보내는 곳은 없다.
// 허용한 사이트 한 곳(manifest externally_connectable)이 물으면 모은 자료를 넘긴다.
import { SOURCES } from "./lib.js";

const STORE = "captures";

async function load() {
  return (await chrome.storage.local.get(STORE))[STORE] || {};
}

// 저장은 한 번에 하나씩(두 응답이 겹쳐도 앞의 것이 지워지지 않게).
let queue = Promise.resolve();
function save(source, key, rows) {
  queue = queue.then(() => saveNow(source, key, rows)).catch(() => {});
  return queue;
}

async function saveNow(source, key, rows) {
  if (!SOURCES[source] || !Array.isArray(rows)) return;
  const all = await load();
  const s = all[source] || { label: SOURCES[source].label, parts: {} };
  s.parts[key] = { at: new Date().toISOString(), rows };
  all[source] = s;
  await chrome.storage.local.set({ [STORE]: all });
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m?.type === "captured" && sender.tab) { save(m.source, m.key, m.rows).then(() => reply({ ok: true })); return true; }
  if (m?.type === "summary") { load().then((all) => reply(Object.fromEntries(Object.entries(all).map(([k, s]) => [k, { label: s.label, parts: Object.keys(s.parts).length, rows: Object.values(s.parts).reduce((n, p) => n + p.rows.length, 0) }])))); return true; }
  if (m?.type === "clear") { chrome.storage.local.remove(STORE).then(() => reply({ ok: true })); return true; }
  return false;
});

chrome.runtime.onMessageExternal.addListener((m, sender, reply) => {
  if (m?.type === "ping") { reply({ ok: true, version: chrome.runtime.getManifest().version }); return false; }
  if (m?.type === "getAll") { load().then((all) => reply({ ok: true, captures: all })); return true; }
  return false;
});
