// 백업에서 되살리거나 클라우드 최신본에서 채울 자료의 모양을 살핀다(순수 함수, 시험 가능).
import { SOURCES, scrub } from "./lib.js";
import { goodCapture } from "../../web/src/localstore.ts";
import { isObj } from "../../server/worklog.mjs";


// 자료 하나의 모양(조각 at·rows·info)은 화면 백업 읽기와 같은 함수(web/src/localstore.ts goodCapture, 중복 계산 묶음 12-다).

/** 되살릴 자료 전체를 살핀다. 아는 자료 이름(SOURCES)만 받고, 이름표는 확장 것을 쓰며, 줄은 다시 개인정보를 걸러 낸다. */
export function checkRestore(captures) {
  if (!isObj(captures)) return { ok: false, error: "되살릴 자료가 없습니다." };
  const out = {};
  for (const [k, c] of Object.entries(captures)) {
    if (!Object.hasOwn(SOURCES, k)) return { ok: false, error: `모르는 자료 이름: ${k}` };
    if (!goodCapture(c)) return { ok: false, error: `자료 모양이 맞지 않습니다: ${k}` };
    const parts = {};
    for (const [pk, p] of Object.entries(c.parts)) parts[pk] = { at: p.at, ...(typeof p.put === "string" ? { put: p.put } : {}), rows: scrub(p.rows), ...(p.info ? { info: { ...p.info } } : {}) };
    // 자료를 통째로 바꾼 시각(at)·뺀 조각 기록(removed)도 그대로 — 서버가 뺀 조각을 되살리지 않게(lib.js replacedSource).
    const removed = isObj(c.removed) ? Object.fromEntries(Object.entries(c.removed).filter(([, v]) => typeof v === "string")) : {};
    out[k] = { label: SOURCES[k].label, ...(typeof c.at === "string" ? { at: c.at } : {}), parts, ...(Object.keys(removed).length ? { removed } : {}) };
  }
  return { ok: true, captures: out };
}
