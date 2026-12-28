// 부르는 것만으로 이 프로세스의 시계를 옮긴다. 가짜 자료(fixtures.mjs)가 불리는 때에도 날짜를 쓰므로 그보다 먼저 불러야 한다.
import { installClock, noonOffset } from "./clock.mjs";

export const OFFSET = noonOffset(Date.now());
installClock(OFFSET);
