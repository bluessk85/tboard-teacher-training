/** The renderer owns archive content validation; server checks bounded ZIP structure before storing. */
export const WHITEBOARD_MAX_BYTES = 8 * 1024 * 1024;
export const WHITEBOARD_STORAGE_PREFIX = "tboard-private-whiteboard/";
export const WHITEBOARD_MIME = "application/x-ieumoffice-whiteboard";

export function isWhiteboardArchiveShape(bytes: Uint8Array): boolean {
  if (bytes.length < 22 || bytes.length > WHITEBOARD_MAX_BYTES) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (i: number) => view.getUint16(i, true), u32 = (i: number) => view.getUint32(i, true);
  if (u32(0) !== 0x04034b50) return false;
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) &&
    (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
  if (end < Math.max(0, bytes.length - 65557) || u16(end + 4) || u16(end + 6)) return false;
  const count = u16(end + 10), central = u32(end + 16);
  if (count < 1 || count > 2048 || u16(end + 8) !== count || central + u32(end + 12) !== end) return false;
  let at = central, size = 0;
  const intervals: [number, number][] = [];
  const names = new Set<string>(), decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    for (let i = 0; i < count; i++) {
      if (at + 46 > end || u32(at) !== 0x02014b50 || (u16(at + 8) & 1) !== 0) return false;
      const n = u16(at + 28), local = u32(at + 42), length = u32(at + 24), compressed = u32(at + 20);
      const method = u16(at + 10), flags = u16(at + 8);
      if (![0, 8].includes(method) || (method === 0 && compressed !== length)) return false;
      const next = at + 46 + n + u16(at + 30) + u16(at + 32);
      if (!n || next > end || local + 30 + n > central || u32(local) !== 0x04034b50 || u16(local + 26) !== n) return false;
      const start = local + 30 + n + u16(local + 28);
      const stop = start + compressed;
      if (stop > central || u16(local + 6) !== flags || u16(local + 8) !== method) return false;
      if (!(flags & 8) && (u32(local + 14) !== u32(at + 16) || u32(local + 18) !== compressed || u32(local + 22) !== length)) return false;
      intervals.push([local, stop]);
      const nameBytes = bytes.subarray(at + 46, at + 46 + n);
      if (nameBytes.some((v,j) => v !== bytes[local + 30 + j])) return false;
      const name = decoder.decode(nameBytes);
      if (!name || /(^\/|\\|:|\x00|(?:^|\/)\.\.(?:\/|$))/.test(name) || names.has(name.toLowerCase())) return false;
      if (length > 16 * 1024 * 1024 || (size += length) > 64 * 1024 * 1024) return false;
      names.add(name.toLowerCase()); at = next;
    }
  } catch { return false; }
  intervals.sort((a,b)=>a[0]-b[0]);
  return at === end && names.has("board.json") && intervals.every(([start],i)=>i===0 || start>=intervals[i-1][1]);
}
