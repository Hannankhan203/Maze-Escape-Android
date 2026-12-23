import zlib from 'zlib';
import { CELL_TYPES } from '../../src/game/generation/mazeConfig';
import {
  MINIMAP_COLORS,
  buildDiscoveredTerrainRuns,
  createExplorationState,
} from '../../src/game/mechanics/minimap';
import {
  buildMinimapTerrainRaster,
  createTerrainRasterScratch,
  resolveTerrainRasterCellPx,
} from '../../src/game/mechanics/minimapTerrainRaster';

const PNG_MAGIC = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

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

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function adler32(buf) {
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < buf.length; i += 1) {
    s1 = (s1 + buf[i]) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function hexToRgb(hex) {
  const clean = hex.trim().replace(/^#/, '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function parseAndValidatePngDataUri(uri) {
  const prefix = 'data:image/png;base64,';
  expect(typeof uri).toBe('string');
  expect(uri.startsWith(prefix)).toBe(true);

  const bytes = Buffer.from(uri.slice(prefix.length), 'base64');
  expect(bytes.length).toBeGreaterThanOrEqual(8 + 25 + 12);
  expect(bytes.subarray(0, 8).equals(PNG_MAGIC)).toBe(true);

  const chunks = [];
  let offset = 8;
  while (offset < bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const crcStored = bytes.readUInt32BE(dataEnd);
    const crcActual = crc32(bytes.subarray(offset + 4, dataEnd));
    expect(crcActual).toBe(crcStored);
    chunks.push({ type, data: bytes.subarray(dataStart, dataEnd) });
    offset = dataEnd + 4;
  }

  expect(offset).toBe(bytes.length);
  expect(chunks[0].type).toBe('IHDR');
  expect(chunks[chunks.length - 1].type).toBe('IEND');
  expect(chunks[chunks.length - 1].data.length).toBe(0);

  const ihdr = chunks[0].data;
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const bitDepth = ihdr[8];
  const colorType = ihdr[9];
  const compression = ihdr[10];
  const filter = ihdr[11];
  const interlace = ihdr[12];

  const plteChunk = chunks.find((c) => c.type === 'PLTE');
  expect(plteChunk).toBeDefined();

  const idatData = Buffer.concat(
    chunks.filter((c) => c.type === 'IDAT').map((c) => c.data)
  );
  // Validate zlib Adler-32 trailer manually as well as via zlib.inflateSync
  const inflated = zlib.inflateSync(idatData);
  const storedAdler = idatData.readUInt32BE(idatData.length - 4);
  expect(adler32(inflated)).toBe(storedAdler);

  return {
    bytes,
    width,
    height,
    bitDepth,
    colorType,
    compression,
    filter,
    interlace,
    palette: plteChunk.data,
    idatData,
    raw: inflated,
  };
}

function makePatternMaze(rows, cols) {
  const grid = [];
  for (let r = 0; r < rows; r += 1) {
    const row = [];
    for (let c = 0; c < cols; c += 1) {
      const isBorder = r === 0 || c === 0 || r === rows - 1 || c === cols - 1;
      const isPillar = r % 2 === 0 && c % 2 === 0;
      const isAltWall = (r + c * 3) % 5 === 0 && r % 2 === 1;
      row.push(
        isBorder || isPillar || isAltWall
          ? CELL_TYPES.WALL
          : CELL_TYPES.PATH
      );
    }
    grid.push(row);
  }
  grid[1][1] = CELL_TYPES.PATH;
  grid[rows - 2][cols - 2] = CELL_TYPES.PATH;
  return {
    id: `maze-${rows}x${cols}`,
    seed: 42,
    rows,
    cols,
    grid,
    start: { row: 1, col: 1 },
    exit: { row: rows - 2, col: cols - 2 },
  };
}

function discoverCells(exp, cells) {
  for (const { row, col } of cells) {
    const idx = row * exp.cols + col;
    if (exp.discovered[idx] !== 1) {
      exp.discovered[idx] = 1;
      exp.discoveredCount += 1;
      if (row < exp.minRow) exp.minRow = row;
      if (row > exp.maxRow) exp.maxRow = row;
      if (col < exp.minCol) exp.minCol = col;
      if (col > exp.maxCol) exp.maxCol = col;
    }
  }
}

describe('minimapTerrainRaster (Prompt 07 — O(1) indexed PNG terrain)', () => {
  test('selects integer pixel scale tiers by largest maze dimension', () => {
    expect(resolveTerrainRasterCellPx(11, 11)).toBe(4);
    expect(resolveTerrainRasterCellPx(25, 21)).toBe(4);
    expect(resolveTerrainRasterCellPx(26, 20)).toBe(3);
    expect(resolveTerrainRasterCellPx(45, 45)).toBe(3);
    expect(resolveTerrainRasterCellPx(46, 30)).toBe(2);
    expect(resolveTerrainRasterCellPx(65, 51)).toBe(2);
    expect(resolveTerrainRasterCellPx(66, 66)).toBe(1);
    expect(resolveTerrainRasterCellPx(120, 120)).toBe(1);
  });

  test('returns null for missing maze, empty grid, zero discovery, or dimension mismatch', () => {
    const maze = makePatternMaze(7, 7);
    const exp = createExplorationState(maze);

    expect(buildMinimapTerrainRaster(null, exp)).toBeNull();
    expect(buildMinimapTerrainRaster({ grid: [] }, exp)).toBeNull();
    expect(buildMinimapTerrainRaster(maze, null)).toBeNull();

    // zero discovered cells (createExplorationState reveals start area by default)
    exp.discovered.fill(0);
    exp.discoveredCount = 0;
    expect(buildMinimapTerrainRaster(maze, exp)).toBeNull();

    const otherExp = createExplorationState(makePatternMaze(9, 9));
    otherExp.discoveredCount = 5;
    expect(buildMinimapTerrainRaster(maze, otherExp)).toBeNull();
  });

  test('encodes RFC-valid 8-bit indexed PNG matching MINIMAP_COLORS and pixel grid', () => {
    const maze = makePatternMaze(15, 13);
    const exp = createExplorationState(maze);

    // Reveal a partial checkerboard of cells so fog, wall, and corridor are all present
    const cells = [];
    for (let r = 0; r < maze.rows; r += 1) {
      for (let c = 0; c < maze.cols; c += 1) {
        if ((r + c) % 2 === 0 || r === 1) {
          cells.push({ row: r, col: c });
        }
      }
    }
    discoverCells(exp, cells);

    const raster = buildMinimapTerrainRaster(maze, exp);
    expect(raster).not.toBeNull();
    expect(raster.rows).toBe(15);
    expect(raster.cols).toBe(13);
    expect(raster.cellPx).toBe(4);
    expect(raster.width).toBe(52);
    expect(raster.height).toBe(60);
    expect(raster.source).toEqual({ uri: raster.uri });

    const parsed = parseAndValidatePngDataUri(raster.uri);
    expect(parsed.width).toBe(52);
    expect(parsed.height).toBe(60);
    expect(parsed.bitDepth).toBe(8);
    expect(parsed.colorType).toBe(3); // palette indexed
    expect(parsed.compression).toBe(0);
    expect(parsed.filter).toBe(0);
    expect(parsed.interlace).toBe(0);

    // Verify PLTE exactly matches MINIMAP_COLORS
    expect(Array.from(parsed.palette)).toEqual([
      ...hexToRgb(MINIMAP_COLORS.fogBg),
      ...hexToRgb(MINIMAP_COLORS.wall),
      ...hexToRgb(MINIMAP_COLORS.corridor),
    ]);

    // Pixel-by-pixel verification of every scaled cellPx x cellPx block
    const stride = 1 + parsed.width;
    expect(parsed.raw.length).toBe(stride * parsed.height);
    for (let r = 0; r < maze.rows; r += 1) {
      for (let c = 0; c < maze.cols; c += 1) {
        const expectedIdx =
          exp.discovered[r * maze.cols + c] === 1
            ? maze.grid[r][c] === CELL_TYPES.WALL
              ? 1
              : 2
            : 0;
        for (let py = 0; py < raster.cellPx; py += 1) {
          const scanStart = (r * raster.cellPx + py) * stride;
          expect(parsed.raw[scanStart]).toBe(0); // filter byte None
          for (let px = 0; px < raster.cellPx; px += 1) {
            expect(
              parsed.raw[scanStart + 1 + c * raster.cellPx + px]
            ).toBe(expectedIdx);
          }
        }
      }
    }
  });

  test('supports multi-block stored DEFLATE when raw scanline payload exceeds 65535 bytes', () => {
    // 260x260 with cellPx=1 => stride=261, rawLength = 67860 > 65535 (2 stored DEFLATE blocks)
    const maze = makePatternMaze(260, 260);
    const exp = createExplorationState(maze);
    exp.discovered.fill(1);
    exp.discoveredCount = 260 * 260;

    const raster = buildMinimapTerrainRaster(maze, exp);
    expect(raster.cellPx).toBe(1);
    expect(raster.width).toBe(260);
    expect(raster.height).toBe(260);

    const parsed = parseAndValidatePngDataUri(raster.uri);
    expect(parsed.raw.length).toBe(261 * 260);
    // Spot-check corners and interior
    expect(parsed.raw[1]).toBe(1); // border wall (0,0)
    expect(parsed.raw[261 + 1 + 1]).toBe(2); // start corridor (1,1)
    expect(parsed.raw[258 * 261 + 1 + 258]).toBe(2); // exit corridor (258,258)
  });

  test('reuses scratch typed arrays across progressive exploration without output drift', () => {
    const scratch = createTerrainRasterScratch();
    const smallMaze = makePatternMaze(15, 15);
    const exp = createExplorationState(smallMaze);

    discoverCells(exp, [{ row: 1, col: 1 }]);
    const r1 = buildMinimapTerrainRaster(smallMaze, exp, scratch);
    const rawRef1 = scratch.raw;
    const pngRef1 = scratch.png;
    expect(rawRef1).toBeInstanceOf(Uint8Array);
    expect(pngRef1).toBeInstanceOf(Uint8Array);

    // Reveal more cells on the same maze — exact same buffers reused
    discoverCells(exp, [
      { row: 1, col: 2 },
      { row: 2, col: 1 },
      { row: 2, col: 2 },
      { row: 7, col: 7 },
    ]);
    const r2 = buildMinimapTerrainRaster(smallMaze, exp, scratch);
    expect(scratch.raw).toBe(rawRef1);
    expect(scratch.png).toBe(pngRef1);

    const unScratched = buildMinimapTerrainRaster(smallMaze, exp, null);
    expect(r2.uri).toBe(unScratched.uri);
    expect(r2.uri).not.toBe(r1.uri);

    // Growing to a larger maze safely reallocates larger buffers
    const largeMaze = makePatternMaze(51, 51);
    const largeExp = createExplorationState(largeMaze);
    largeExp.discovered.fill(1);
    largeExp.discoveredCount = 51 * 51;
    const rLarge = buildMinimapTerrainRaster(largeMaze, largeExp, scratch);
    expect(scratch.raw.length).toBeGreaterThan(rawRef1.length);
    expect(scratch.png.length).toBeGreaterThan(pngRef1.length);
    expect(rLarge.uri).toBe(buildMinimapTerrainRaster(largeMaze, largeExp).uri);
    parseAndValidatePngDataUri(rLarge.uri);
  });

  test('keeps buildDiscoveredTerrainRuns intact while raster stays O(1) vs growing run count', () => {
    const maze = makePatternMaze(51, 51);
    const exp = createExplorationState(maze);

    // Progressive exploration snapshots: 5 rows -> 25 rows -> full maze
    const stages = [5, 25, 51];
    const runCounts = [];
    for (const rowLimit of stages) {
      const batch = [];
      for (let r = 0; r < rowLimit; r += 1) {
        for (let c = 0; c < maze.cols; c += 1) {
          batch.push({ row: r, col: c });
        }
      }
      discoverCells(exp, batch);
      const runs = buildDiscoveredTerrainRuns(maze, exp);
      const raster = buildMinimapTerrainRaster(maze, exp);
      runCounts.push(runs.length);
      // Raster always represents the entire explored grid as a single image source
      expect(raster.source).toEqual({ uri: raster.uri });
      expect(typeof raster.uri).toBe('string');
      expect(raster.width).toBe(102);
      expect(raster.height).toBe(102);
      parseAndValidatePngDataUri(raster.uri);
    }

    // Legacy run-based representation grows sharply with explored area
    expect(runCounts[0]).toBeGreaterThan(50);
    expect(runCounts[1]).toBeGreaterThan(runCounts[0] * 3);
    expect(runCounts[2]).toBeGreaterThan(1000);
  });
});
