// 같은 브라우저의 다른 탭에 「저장된 값이 바뀌었다」고 알린다(2026-12-28).
// 화면은 저장된 값을 한 번 읽어 들고 있으므로, 알리지 않으면 다른 탭은 새로고침할 때까지 옛 답으로 계산한다.
// 알리는 곳은 저장소에 쓰는 여기 하나다(화면마다 따로 알리면 새 입력 칸에서 빠진다). 받은 탭은 다시 읽기만 한다(main.ts).
import { changeStored, UPLOADS, type Atomic, type Backend } from "./localstore";
import { isTracked } from "./backup/savedAt";
import { TRANSFER_KEY } from "./transfer/history";

/** 화면이 계산하면서 스스로 남기는 기록. 알리면 두 탭이 서로 끝없이 다시 계산한다. */
export const OWN_LOGS = ["closing-estlog", "forecastLog"];
const shared = (k: string) => (isTracked(k) && !OWN_LOGS.includes(k)) || k === TRANSFER_KEY || k === UPLOADS;

export function announcing(inner: Backend, changed: (keys: string[]) => void): Backend {
  const atomic: Atomic = async (keys, change) => {
    let hit: string[] = [];
    await changeStored(inner, keys, (old) => {
      const next = change(old);
      hit = [...next].filter(([k, v]) => shared(k) && JSON.stringify(old.get(k)) !== JSON.stringify(v)).map(([k]) => k);
      return next;
    });
    if (hit.length) changed(hit);
  };
  return {
    get: (k) => inner.get(k), atomic,
    set: (k, v) => (shared(k) ? atomic([k], () => new Map([[k, v]])) : inner.set(k, v)),
  };
}
