// 수집 기록(문제 분석 2026-12-29 묶음 8): 단계마다 언제 어떻게 끝났는지를 이 브라우저에 남긴다.
// 예전에는 확장 메모리에만 있어, 새로고침하거나 크롬이 확장을 다시 시작하면 무엇을 왜 못 받았는지 알 길이 없었다.
import { keptParts } from "./auto-lib.js";
import { cnt } from "../../web/src/calc/money.ts";

/** 저장 자리: { run: {startedAt, finishedAt, steps}, last: {단계 이름: {at, state, note, label}} }. 자료 값은 넣지 않는다. */
export const COLLECT_LOG = "collectLog";
/** 받아 보려고 한 결과인 상태. 멈춘 것은 받아 본 것이 아니라 마지막 결과를 바꾸지 않는다. */
const TRIED = ["끝", "일부 못 함", "못 함"];
const CUT = "받던 중 확장이 다시 시작되어 끊겼습니다 · 예전 자료는 그대로 둠";

/** 끝난 단계의 결과를 last 에 더한다. */
export const withLast = (last, s, at) => (s.id && TRIED.includes(s.state) ? { ...last, [s.id]: { at, state: s.state, note: s.note, label: s.label } } : last);

/** 저장해 둔 기록 읽기. 끝나지 않은 채 남은 수집은 확장이 꺼져 끊긴 것이다(부르는 쪽이 지금 모으는 중이 아님을 안다). */
export function savedRun(log, now) {
  const last = log?.last || {}, run = log?.run;
  if (!run) return { cut: false, log: { run: null, last } };
  if (run.finishedAt) return { cut: false, log: { run, last } };
  const steps = run.steps.map((s) => (s.state === "받는 중" || s.state === "기다림" ? { ...s, state: "못 함", note: CUT } : s));
  return { cut: true, log: { run: { ...run, finishedAt: now, steps }, last: steps.filter((s) => s.note === CUT).reduce((l, s) => withLast(l, s, now), last) } };
}

const ZERO = "0줄로 왔습니다";
/** 0줄을 저장해도 되나: 그 줄의 「받기」를 직접 눌렀고(asked) 바로 앞에도 0줄이라 거절했을 때만. 한 번 우연히 빈 답이 온 것으로 옛 자료를 지우지 않는다. */
export const emptyOk = (last, id, asked) => !!asked && String(last?.[id]?.note).includes(ZERO);
/** 전에 줄이 있던 자료가 0줄로 왔으면 까닭(바꾸지 않음), 괜찮으면 빈 글자. ok = emptyOk. */
export function emptyProblem(label, oldParts, rows, ok) {
  if (rows > 0 || ok) return "";
  const had = Object.values(keptParts(oldParts)).reduce((n, p) => n + p.rows.length, 0);
  return had ? `${label} 자료가 ${ZERO}(전에는 ${cnt(had)}줄). 정말 비었으면 그 줄의 「받기」로 다시 받아 주세요` : "";
}

/** 화면이 답하지 않아 실패한 것인가(로그인 풀림·연결 끊김). 내용이 이상해 받지 않은 것은 사이트가 답한 것이라 세지 않는다. */
export const noAnswer = (note) => /로그인|오지 않|열리지 않|연결하지 못/.test(String(note)) && !/찾지 못/.test(String(note));

/** 수집이 끝났을 때 컴퓨터 알림에 적을 글(다른 창에서 일하는 동안 끝나도 알게). 본인이 멈췄으면 null. 금액·거래처는 적지 않는다. */
export function runNotice(steps) {
  if (!steps.length || steps.some((s) => s.state === "멈춤")) return null;
  const bad = steps.filter((s) => s.state === "못 함"), part = steps.filter((s) => s.state === "일부 못 함");
  if (!bad.length && !part.length) return { title: "자료 수집이 끝났습니다", message: `${cnt(steps.length)}가지를 모두 받았습니다.` };
  const names = [...bad, ...part].map((s) => s.label), more = names.length > 3 ? ` 외 ${cnt(names.length - 3)}가지` : "";
  return { title: bad.length ? `자료 ${cnt(bad.length)}가지를 받지 못했습니다` : `자료 ${cnt(part.length)}가지를 일부만 받았습니다`, message: `${names.slice(0, 3).join(", ")}${more}. 사이트의 자료 화면에서 까닭을 볼 수 있습니다.` };
}
/** 알림에 꼭 있어야 하는 그림(글 줄 모양). */
export const NOTICE_ICON = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAIAAABt+uBvAAAAmElEQVR42u3YQQkAAAgEQXPYv6c2EH+CzEaY13GRGgsEgAABAgQIECBAAgQIECBAgAABEiBAgAABAgQIkAABAgToI1BdBAgQIECAAAECZCgCAgQIECBAsoMAAQIECBAgQHaQAAECBAgQIDsIECBAgAABAuTuMBQBCRAgQIAAAQIECJAAAQIECBAgQIAECBAgQIAAAQIkQIsauClgXCWiCEUAAAAASUVORK5CYII=";
