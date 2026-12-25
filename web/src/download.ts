// 만든 자료를 파일로 내려받기 한 곳(비용표 엑셀·대량이체 엑셀·백업 파일).
export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
/** 파일 이름은 영문으로: 한글 이름은 크롬이 blob 내려받기에서 "download"로 바꾸는 일이 있다. */
export function downloadFile(name: string, data: BlobPart, type: string): void {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([data], { type })), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
