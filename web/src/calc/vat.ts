/**
 * 부가세 한 곳(부가가치세법 30조, 세율 10%). 지급요청서·견적은 부가세 포함, 장부 원가·매출은 공급가라
 * 둘을 견줄 때는 여기 값만 쓴다(맞추기·추정 원인·남은 예산·결산 남은 예산이 함께 씀).
 */
export const VAT_RATE = 0.1;
/** 부가세 포함 금액 = 공급가 × VAT_IN. */
export const VAT_IN = 1 + VAT_RATE;
/** 부가세 포함 금액에서 공급가(÷1.1). */
export const netOfGross = (gross: number): number => gross / VAT_IN;
/** 부가세 포함 금액 중 부가세 몫(÷11). */
export const vatOfGross = (gross: number): number => gross - gross / VAT_IN;
