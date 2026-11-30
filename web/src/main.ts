// 확장에서 모은 자료를 이 브라우저 안에서만 받아 요약해 보인다. 서버로 보내지 않는다.
import { profile, type Capture } from "./profile";
import { renderOverview, renderRun, type RunStatus } from "./view";

/** 확장 프로그램 ID(extension/manifest.json 의 key 로 고정됨). */
export const EXTENSION_ID = "dbmdngfeakficegopiglhdhhlkdmcajc";

declare const chrome: { runtime?: { sendMessage?: (id: string, msg: unknown, cb: (r: unknown) => void) => void; lastError?: unknown } } | undefined;

const $ = (id: string) => document.getElementById(id)!;

type Answer<T> = { ok: true; value: T } | { ok: false; error: string };

function ask<T>(msg: unknown): Promise<Answer<T>> {
  return new Promise((resolve) => {
    const rt = typeof chrome !== "undefined" ? chrome.runtime : undefined;
    if (!rt?.sendMessage) return resolve({ ok: false, error: "없음" });
    rt.sendMessage(EXTENSION_ID, msg, (r) => {
      const e = rt.lastError as { message?: string } | undefined;
      resolve(e ? { ok: false, error: e.message || "알 수 없는 오류" } : { ok: true, value: r as T });
    });
  });
}

fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then((me) => { if (me) $("who").textContent = me.email; }).catch(() => {});

async function showOverview() {
  const r = await ask<{ ok: boolean; captures: Record<string, Capture> }>({ type: "getAll" });
  if (!r.ok || !r.value?.ok) {
    $("status").textContent = `확장 프로그램에서 자료를 받지 못했습니다(${r.ok ? "응답 없음" : r.error}). 새로고침해 보세요.`;
    return false;
  }
  $("overview").innerHTML = renderOverview(profile(r.value.captures));
  return true;
}

// 진행 상황을 1초마다 묻고, 끝나면 살펴보기를 다시 그린다.
async function watchRun() {
  const btn = $("collect") as HTMLButtonElement;
  for (;;) {
    const r = await ask<RunStatus & { ok: boolean }>({ type: "status" });
    if (!r.ok || !r.value?.ok) { btn.disabled = false; return; }
    $("run").innerHTML = renderRun(r.value);
    btn.disabled = r.value.running;
    btn.textContent = r.value.running ? "모으는 중…" : "지금 모으기";
    if (!r.value.running) { await showOverview(); return; }
    await new Promise((res) => setTimeout(res, 1000));
  }
}

async function collect() {
  const btn = $("collect") as HTMLButtonElement;
  btn.disabled = true;
  const r = await ask<{ ok: boolean; started: boolean }>({ type: "collect" });
  if (!r.ok || !r.value?.ok) {
    $("status").textContent = "확장 프로그램이 예전 것입니다. 새 확장 파일로 바꾼 뒤 새로고침하세요.";
    btn.disabled = false;
    return;
  }
  watchRun();
}

async function start() {
  const ping = await ask<{ ok: boolean }>({ type: "ping" });
  if (!ping.ok || !ping.value?.ok) {
    $("status").textContent = "확장 프로그램이 없습니다. 크롬에 「대표 보고 자료 모으기」를 설치한 뒤 새로고침하세요.";
    $("overview").innerHTML = renderOverview([]);
    return;
  }
  $("status").textContent = "위하고와 인트라넷에 로그인해 둔 뒤 누르세요. 금액은 보이지 않습니다.";
  if (!(await showOverview())) { $("overview").innerHTML = renderOverview([]); return; }
  $("collect").addEventListener("click", collect);
  watchRun();   // 이미 모으는 중이면 이어서 보여 준다
}

start();
