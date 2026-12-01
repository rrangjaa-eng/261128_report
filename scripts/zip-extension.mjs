// dist-ext/ (확장 빌드 결과)를 사이트 산출물 dist/download/ 아래 zip 으로 묶는다. 새 의존성 없이 node:zlib 으로 직접 쓴다.
// 순서: vite build(dist 비움) → node extension/build.mjs(dist-ext) → 이 스크립트. package.json 의 build 가 잇는다.
import { deflateRawSync } from "node:zlib";
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** zip 파일 이름. 화면(web/src/extversion.ts 의 extZipName)과 같아야 한다(테스트가 비교). */
export const zipFileName = (version) => `report-extension-${version}.zip`;

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d) {
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

/** entries: [{ name: "폴더/파일", data: Buffer }] → 표준 zip(deflate, UTF-8 이름) Buffer. when: 파일 시각(기본 지금). */
export function makeZip(entries, when = new Date()) {
  const { time, date } = dosTime(when);
  const parts = [], central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8"), comp = deflateRawSync(data), crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(time, 10); local.writeUInt16LE(date, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    parts.push(local, nameBuf, comp);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
    c.writeUInt16LE(time, 12); c.writeUInt16LE(date, 14); c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE(0o100644 << 16 >>> 0, 38); c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cdSize = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}

// 개인 키·환경 변수 파일이 확장 꾸러미에 섞이면 실패한다.
const FORBIDDEN_NAME = /(^|\/)(\.env[^/]*|[^/]*\.(pem|key|p12|pfx|crt)|id_rsa[^/]*|\.git[^/]*)$/i;
const FORBIDDEN_TEXT = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:ghp_|gho_|AKIA)[A-Za-z0-9]{12,}/;
export function assertNoSecrets(entries) {
  for (const { name, data } of entries) {
    if (FORBIDDEN_NAME.test(name)) throw new Error(`확장 꾸러미에 넣으면 안 되는 파일: ${name}`);
    if (FORBIDDEN_TEXT.test(data.toString("latin1"))) throw new Error(`확장 꾸러미 파일에 키·토큰으로 보이는 내용: ${name}`);
  }
}

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p)); else if (e.isFile()) out.push(p);
  }
  return out;
}

/** dir 안 파일만 모은다(폴더 구조 유지). */
export async function readDirEntries(dir) {
  const files = (await walk(dir)).sort();
  return Promise.all(files.map(async (f) => ({ name: relative(dir, f).split(sep).join("/"), data: await readFile(f) })));
}

async function main() {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const extDir = join(root, "dist-ext"), outDir = join(root, "dist", "download");
  const { version } = JSON.parse(await readFile(join(extDir, "manifest.json"), "utf8"));
  const entries = await readDirEntries(extDir);
  assertNoSecrets(entries);
  await mkdir(outDir, { recursive: true });
  const out = join(outDir, zipFileName(version));
  await writeFile(out, makeZip(entries));
  console.log(`${relative(root, out)} 만듦 (${entries.length}개 파일)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
