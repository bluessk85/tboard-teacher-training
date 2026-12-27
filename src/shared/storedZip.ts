/**
 * Uncompressed ZIP (method 0). ponytail: no deflate; caller caps file count and bytes.
 * Upgrade path: CompressionStream + method 8 if a board regularly exceeds the cap.
 */

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function u16(view: DataView, offset: number, value: number) {
  view.setUint16(offset, value, true);
}
function u32(view: DataView, offset: number, value: number) {
  view.setUint32(offset, value, true);
}

export function storedZip(files: readonly { name: string; data: Uint8Array }[]): Uint8Array {
  const encoded = files.map((file) => ({
    name: new TextEncoder().encode(file.name),
    data: file.data,
    crc: crc32(file.data),
  }));
  let size = 22;
  for (const file of encoded) size += 30 + file.name.length + file.data.length + 46 + file.name.length;
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let offset = 0;
  const locals: number[] = [];
  for (const file of encoded) {
    locals.push(offset);
    u32(view, offset, 0x04034b50);
    u16(view, offset + 4, 20);
    u16(view, offset + 6, 0x0800);
    u16(view, offset + 8, 0);
    u32(view, offset + 14, file.crc);
    u32(view, offset + 18, file.data.length);
    u32(view, offset + 22, file.data.length);
    u16(view, offset + 26, file.name.length);
    out.set(file.name, offset + 30);
    out.set(file.data, offset + 30 + file.name.length);
    offset += 30 + file.name.length + file.data.length;
  }
  const central = offset;
  encoded.forEach((file, i) => {
    u32(view, offset, 0x02014b50);
    u16(view, offset + 4, 20);
    u16(view, offset + 6, 20);
    u16(view, offset + 8, 0x0800);
    u32(view, offset + 16, file.crc);
    u32(view, offset + 20, file.data.length);
    u32(view, offset + 24, file.data.length);
    u16(view, offset + 28, file.name.length);
    u32(view, offset + 42, locals[i]);
    out.set(file.name, offset + 46);
    offset += 46 + file.name.length;
  });
  const centralSize = offset - central;
  u32(view, offset, 0x06054b50);
  u16(view, offset + 8, encoded.length);
  u16(view, offset + 10, encoded.length);
  u32(view, offset + 12, centralSize);
  u32(view, offset + 16, central);
  return out;
}
