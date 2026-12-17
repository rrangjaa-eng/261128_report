// 이익준비금 한 곳(상법 458조): 현금배당의 그해 비율(기준표 「이익준비금비율」) 이상을 자본금의 절반이 찰 때까지 쌓는다(주식배당은 빼고).
// 처분계산서(surplus)와 배당 한도(surplusbook)가 이 함수들만 쓴다. 비율은 만분율 정수로 셈한다(0.1 같은 소수 곱셈은 110 × 0.1 = 11.000…02 처럼 1원 넘침).
import { rule } from "./rules";

/** 그해 이익준비금 비율(만분율 정수, 10% = 1000). */
export const reserveBp = (year: number): number => Math.round(rule<number>("이익준비금비율", year).value * 10_000);
/** 그해 이익준비금 비율(글에 보이는 값, 0.1 = 10%). */
export const reserveRate = (year: number): number => reserveBp(year) / 10_000;
/** 더 쌓을 수 있는 이익준비금: 자본금의 절반 − 이미 쌓은 것(0 아래로 가지 않음). */
export const reserveRoom = (capital: number, reserve: number): number => Math.max(Math.floor(capital / 2) - reserve, 0);
/** 현금배당 cash 에 법이 요구하는 이익준비금(비율만큼, 원 올림). 자본금 한도는 보지 않는다. */
export const reserveNeed = (cash: number, year: number): number => Math.ceil((cash * reserveBp(year)) / 10_000);
/** 현금배당 cash 에 쌓을 이익준비금: reserveNeed 를 자본금의 절반까지. */
export const reserveFor = (cash: number, capital: number, reserve: number, year: number): number =>
  Math.min(reserveNeed(cash, year), reserveRoom(capital, reserve));
