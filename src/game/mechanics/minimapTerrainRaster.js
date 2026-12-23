import { CELL_TYPES } from '../generation/mazeConfig';
import { MINIMAP_COLORS } from './minimap';

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_DEFLATE_BLOCK_SIZE = 65535;
const ADLER_MOD = 65521;
const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function parseHexColorRgb(hex, fallbackR, fallbackG, fallbackB) {
  if (typeof hex !== 'string') {
    return [fallbackR, fallbackG, fallbackB];
  }
  const normalized = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) {
    return [fallbackR, fallbackG, fallbackB];
  }
  return [
    parseInt(normalized.slice(0, 2), 16),
    parseInt(normalized.slice(2, 4), 16),
    parseInt(normalized.slice(4, 6), 16),
  ];
}

const PALETTE_BYTES = (() => {
  const fog = parseHexColorRgb(MINIMAP_COLORS.fogBg, 6, 10, 17);
  const wall = parseHexColorRgb(MINIMAP_COLORS.wall, 38, 53, 77);
  const corridor = parseHexColorRgb(MINIMAP_COLORS.corridor, 17, 26, 43);
  return new Uint8Array([
    fog[0], fog[1], fog[2],
    wall[0], wall[1], wall[2],
    corridor[0], corridor[1], corridor[2],
  ]);
})();

function computeCrc32(bytes, start, length) {
  let crc = 0xffffffff;
  const end = start + length;
  for (let i = start; i < end; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function computeAdler32(bytes, length) {
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < length; i += 1) {
    s1 += bytes[i];
    if (s1 >= ADLER_MOD) s1 -= ADLER_MOD;
    s2 += s1;
    if (s2 >= ADLER_MOD) s2 -= ADLER_MOD;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function writeUint32BE(target, offset, value) {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function writeChunk(target, offset, typeA, typeB, typeC, typeD, dataLength) {
  writeUint32BE(target, offset, dataLength);
  target[offset + 4] = typeA;
  target[offset + 5] = typeB;
  target[offset + 6] = typeC;
  target[offset + 7] = typeD;
  const crc = computeCrc32(target, offset + 4, 4 + dataLength);
  writeUint32BE(target, offset + 8 + dataLength, crc);
  return offset + 12 + dataLength;
}

function uint8ToBase64(bytes, length = bytes.length) {
  let output = '';
  let i = 0;
  const mainEnd = length - (length % 3);

  while (i < mainEnd) {
    const chunk =
      (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    output +=
      BASE64_CHARS[(chunk >>> 18) & 63] +
      BASE64_CHARS[(chunk >>> 12) & 63] +
      BASE64_CHARS[(chunk >>> 6) & 63] +
      BASE64_CHARS[chunk & 63];
    i += 3;
  }

  const remaining = length - mainEnd;
  if (remaining === 1) {
    const chunk = bytes[i] << 16;
    output +=
      BASE64_CHARS[(chunk >>> 18) & 63] +
      BASE64_CHARS[(chunk >>> 12) & 63] +
      '==';
  } else if (remaining === 2) {
    const chunk = (bytes[i] << 16) | (bytes[i + 1] << 8);
    output +=
      BASE64_CHARS[(chunk >>> 18) & 63] +
      BASE64_CHARS[(chunk >>> 12) & 63] +
      BASE64_CHARS[(chunk >>> 6) & 63] +
      '=';
  }

  return output;
}

/**
 * Selects a small integer pixel scale per maze cell so terrain edges stay sharp
 * across Android Fresco and web without inflating PNG size on large mazes.
 */
export function resolveTerrainRasterCellPx(rows, cols) {
  const maxDim = Math.max(1, Number(rows) || 0, Number(cols) || 0);
  if (maxDim <= 25) return 4;
  if (maxDim <= 45) return 3;
  if (maxDim <= 65) return 2;
  return 1;
}

/**
 * Allocates reusable typed-array scratch buffers owned by a single Minimap3D
 * instance so progressive exploration does not allocate fresh buffers per tile.
 */
export function createTerrainRasterScratch() {
  return {
    raw: null,
    png: null,
  };
}

/**
 * Encodes explored minimap terrain (fog, wall, corridor) into a compact,
 * zero-dependency 8-bit indexed PNG data URI (RFC 2083 / stored DEFLATE).
 *
 * Keeps minimap terrain rendering at O(1) React Native element complexity
 * (a single `<Image>` node) regardless of maze size or explored run count.
 */
export function buildMinimapTerrainRaster(maze, exploration, scratch = null) {
  const grid = maze?.grid;
  if (
    !Array.isArray(grid) ||
    grid.length === 0 ||
    !Array.isArray(grid[0]) ||
    !exploration ||
    !exploration.discovered ||
    exploration.discoveredCount <= 0
  ) {
    return null;
  }

  const rows = grid.length;
  const cols = grid[0].length;
  if (
    rows <= 0 ||
    cols <= 0 ||
    exploration.rows !== rows ||
    exploration.cols !== cols
  ) {
    return null;
  }

  const cellPx = resolveTerrainRasterCellPx(rows, cols);
  const imgWidth = cols * cellPx;
  const imgHeight = rows * cellPx;
  const stride = 1 + imgWidth;
  const rawLength = stride * imgHeight;
  const blockCount = Math.ceil(rawLength / MAX_DEFLATE_BLOCK_SIZE);
  const idatLength = 2 + blockCount * 5 + rawLength + 4;
  // 8 (sig) + 25 (IHDR) + 21 (PLTE: 12 + 9) + (12 + idatLength) (IDAT) + 12 (IEND)
  const pngLength = 8 + 25 + 21 + 12 + idatLength + 12;

  let raw = scratch?.raw || null;
  if (!raw || raw.length < rawLength) {
    raw = new Uint8Array(rawLength);
    if (scratch) scratch.raw = raw;
  } else {
    raw.fill(0, 0, rawLength);
  }

  let png = scratch?.png || null;
  if (!png || png.length < pngLength) {
    png = new Uint8Array(pngLength);
    if (scratch) scratch.png = png;
  }

  const discovered = exploration.discovered;
  const wallCode = CELL_TYPES.WALL;

  // Populate 8-bit indexed scanlines (filter byte 0 = None, index 0=fog, 1=wall, 2=corridor)
  for (let r = 0; r < rows; r += 1) {
    const gridRow = grid[r];
    const discRowOffset = r * cols;
    const baseScanlineOffset = r * cellPx * stride;

    // Write first pixel row of this maze cell row
    raw[baseScanlineOffset] = 0;
    let writePos = baseScanlineOffset + 1;
    for (let c = 0; c < cols; c += 1) {
      let colorIndex = 0;
      if (discovered[discRowOffset + c] === 1) {
        colorIndex = gridRow[c] === wallCode ? 1 : 2;
      }
      if (cellPx === 1) {
        raw[writePos] = colorIndex;
        writePos += 1;
      } else {
        for (let px = 0; px < cellPx; px += 1) {
          raw[writePos + px] = colorIndex;
        }
        writePos += cellPx;
      }
    }

    // Duplicate the scanline vertically for integer cellPx > 1
    for (let py = 1; py < cellPx; py += 1) {
      const dstOffset = baseScanlineOffset + py * stride;
      raw.copyWithin(dstOffset, baseScanlineOffset, baseScanlineOffset + stride);
    }
  }

  // Write PNG signature
  png.set(PNG_SIGNATURE, 0);
  let offset = 8;

  // IHDR chunk (13 bytes)
  const ihdrDataStart = offset + 8;
  writeUint32BE(png, ihdrDataStart, imgWidth);
  writeUint32BE(png, ihdrDataStart + 4, imgHeight);
  png[ihdrDataStart + 8] = 8; // bit depth: 8-bit indexed
  png[ihdrDataStart + 9] = 3; // color type: palette
  png[ihdrDataStart + 10] = 0; // compression: deflate
  png[ihdrDataStart + 11] = 0; // filter: adaptive
  png[ihdrDataStart + 12] = 0; // interlace: none
  offset = writeChunk(png, offset, 73, 72, 68, 82, 13); // 'IHDR'

  // PLTE chunk (3 RGB entries = 9 bytes)
  const plteDataStart = offset + 8;
  png.set(PALETTE_BYTES, plteDataStart);
  offset = writeChunk(png, offset, 80, 76, 84, 69, PALETTE_BYTES.length); // 'PLTE'

  // IDAT chunk (zlib header + stored DEFLATE blocks + Adler-32)
  let idatPos = offset + 8;
  png[idatPos] = 0x78;
  png[idatPos + 1] = 0x01;
  idatPos += 2;

  let rawReadPos = 0;
  for (let b = 0; b < blockCount; b += 1) {
    const isFinal = b === blockCount - 1;
    const blockLen = Math.min(MAX_DEFLATE_BLOCK_SIZE, rawLength - rawReadPos);
    const nlen = (~blockLen) & 0xffff;
    png[idatPos] = isFinal ? 0x01 : 0x00;
    png[idatPos + 1] = blockLen & 0xff;
    png[idatPos + 2] = (blockLen >>> 8) & 0xff;
    png[idatPos + 3] = nlen & 0xff;
    png[idatPos + 4] = (nlen >>> 8) & 0xff;
    idatPos += 5;
    png.set(raw.subarray(rawReadPos, rawReadPos + blockLen), idatPos);
    idatPos += blockLen;
    rawReadPos += blockLen;
  }

  writeUint32BE(png, idatPos, computeAdler32(raw, rawLength));
  offset = writeChunk(png, offset, 73, 68, 65, 84, idatLength); // 'IDAT'

  // IEND chunk (0 bytes)
  writeChunk(png, offset, 73, 69, 78, 68, 0); // 'IEND'

  const uri = `data:image/png;base64,${uint8ToBase64(png, pngLength)}`;
  return {
    uri,
    source: { uri },
    rows,
    cols,
    cellPx,
    width: imgWidth,
    height: imgHeight,
  };
}
