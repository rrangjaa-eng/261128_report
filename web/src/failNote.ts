// 저장·읽기·다시 계산이 실패했을 때 조용히 버리지 않고 화면 아래 한 줄로 알린다(점검 7단계, 2026-12-16).
// 예전: .catch(() => {}) 로 버려, 직접 넣은 값이 저장되지 않아도 모름. 알림 칸은 main.ts 가 정한다(toast).
import { whyFailed } from "./askServer";
let sink: (msg: string) => void = () => {};
const recent = new Map<string, number>();

export function setFailSink(f: (msg: string) => void) { sink = f; recent.clear(); }

const why = (e: unknown) => (whyFailed(e) || (e as Error).name).slice(0, 80);

/** .catch(failed("최소 보유현금을 저장하지 못했습니다")) 꼴로 쓴다. 같은 알림은 10초 안에 한 번만(되풀이 저장이 화면을 덮지 않게). */
export function failed(what: string) {
  return (e: unknown): void => {
    console.error(what, e);
    const now = Date.now();
    if (now - (recent.get(what) ?? -Infinity) < 10_000) return;
    recent.set(what, now);
    sink(`${what}(${why(e)}).`);
  };
}

/** 못 읽는 입력: 저장하지 않고 그 칸에 까닭을 띄운다. 칸을 고치면 알림이 풀린다(금액 칸 등). */
export function refuseInput(i: HTMLInputElement | null, why: string): void {
  if (!i) return;
  i.setCustomValidity(why); i.reportValidity();
  i.addEventListener("input", () => i.setCustomValidity(""), { once: true });
}
