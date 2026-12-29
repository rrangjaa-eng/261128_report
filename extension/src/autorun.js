// 매시간 자동 수집(사용자 2026-12-29: 「아침 9시부터 저녁 7시까지 한시간에 한번씩 수집되게 해」). 언제 울리고 무엇을 받고 언제 알리는지는 여기 한 곳.
// 크롬 알람은 한 번짜리로 두고 울릴 때마다 다음 정각을 다시 맞춘다(되풀이 알람은 컴퓨터가 잠들었다 깨면 그 시각부터 다시 세어 정각에서 밀린다).
import { collectPlan } from "../../web/src/collectPlan.ts";
import { updatedAtOf } from "../../web/src/profile.ts";
import { seoulClock } from "../../web/src/calc/util.ts";
import { runNotice } from "./runlog.js";

/** 알람 이름이자 저장 자리: { off, last, told }. last = 마지막으로 스스로 시작한 때, told = 이미 알린 못 받은 단계. */
export const AUTO = "autoCollect";
const FIRST = 9, LAST = 19, HOUR = 3_600_000;
const hourOf = (t) => +seoulClock(t).slice(11, 13);

/** 받는 시간 안인가. 잠들었다 깨어 늦게 울린 19시 것은 20시 전까지 받는다. */
export const inHours = (t) => hourOf(t) >= FIRST && hourOf(t) <= LAST;
/** 다음 정각(서울 9시~19시). 한국 시각은 세계 시각과 정각이 같다. */
export function nextSlot(now) {
  let t = (Math.floor(now / HOUR) + 1) * HOUR;
  while (!inHours(t)) t += HOUR;
  return t;
}

/** 인트라넷의 작년·내년 목록: 받는 동안 인트라넷 화면의 연도 칸이 잠시 그 해로 바뀌므로, 자동으로는 하루 한 번만 받는다(손으로 받을 때는 늘). */
const OTHER_YEAR = ["intranet_projects_next", "intranet_projects_prev", "intranet_payments_next", "intranet_payments_prev"];
const dayOf = (t) => seoulClock(t).slice(0, 10);

/** 매일 받는 자료는 매시간, 나머지는 받을 때가 된 것만(collectPlan.ts 한 규칙). 못 받은 것은 아직 받을 때라 다음 시간에 다시 받는다. */
export function autoSteps(captures, now) {
  const last = Object.fromEntries(Object.entries(captures || {}).map(([k, c]) => [k, updatedAtOf(k, c)]));
  return collectPlan(last, new Date(now)).filter((r) => r.every === "day" || r.due).flatMap((r) => r.steps)
    .filter((id) => !(OTHER_YEAR.includes(id) && last[id] && dayOf(Date.parse(last[id])) === dayOf(now)));
}

/** 컴퓨터 알림: 앞서 알리지 않은 단계를 새로 못 받았을 때만. 매시간 같은 알림이 뜨지 않게. 일부만 받은 수집에서 안 받은 단계의 기록은 그대로 둔다. */
export function autoNotice(steps, told) {
  if (!steps.length || steps.some((s) => s.state === "멈춤")) return { told, notice: null };
  const before = told.split(",").filter(Boolean), ran = steps.map((s) => s.id), bad = steps.filter((s) => s.state !== "끝").map((s) => s.id);
  return { told: [...before.filter((id) => !ran.includes(id)), ...bad].join(","), notice: bad.some((id) => !before.includes(id)) ? runNotice(steps) : null };
}
