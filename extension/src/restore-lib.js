// 백업에서 되살릴 자료의 모양을 살핀다(순수 함수, 시험 가능).
import { SOURCES, scrub } from "./lib.js";

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** 조각 설명(info, 0.4.0: 기준일·받은 시각·줄 수 등)은 없거나, 글자·숫자 값만 든 객체. */
const goodInfo = (i) => i === undefined || (isObj(i) && Object.values(i).every((v) => typeof v === "string" || typeof v === "number"));

/** 자료 하나({label, parts:{열쇠:{at, rows:[], info?}}})가 맞는 모양인지. */
const goodCapture = (c) => isObj(c) && typeof c.label === "string" && isObj(c.parts)
  && Object.values(c.parts).every((p) => isObj(p) && typeof p.at === "string" && Array.isArray(p.rows) && goodInfo(p.info));

/** 되살릴 자료 전체를 살핀다. 아는 자료 이름(SOURCES)만 받고, 이름표는 확장 것을 쓰며, 줄은 다시 개인정보를 걸러 낸다. */
export function checkRestore(captures) {
  if (!isObj(captures)) return { ok: false, error: "되살릴 자료가 없습니다." };
  const out = {};
  for (const [k, c] of Object.entries(captures)) {
    if (!Object.hasOwn(SOURCES, k)) return { ok: false, error: `모르는 자료 이름: ${k}` };
    if (!goodCapture(c)) return { ok: false, error: `자료 모양이 맞지 않습니다: ${k}` };
    const parts = {};
    for (const [pk, p] of Object.entries(c.parts)) parts[pk] = p.info ? { at: p.at, rows: scrub(p.rows), info: { ...p.info } } : { at: p.at, rows: scrub(p.rows) };
    // 자료를 통째로 바꾼 시각(at)·뺀 조각 기록(removed)도 그대로 — 서버가 뺀 조각을 되살리지 않게(lib.js replacedSource).
    const removed = isObj(c.removed) ? Object.fromEntries(Object.entries(c.removed).filter(([, v]) => typeof v === "string")) : {};
    out[k] = { label: SOURCES[k].label, ...(typeof c.at === "string" ? { at: c.at } : {}), parts, ...(Object.keys(removed).length ? { removed } : {}) };
  }
  return { ok: true, captures: out };
}
