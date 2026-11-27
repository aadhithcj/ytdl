/* Generates the SIDECAR toolbar marks without any image dependencies. */
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const OUT = path.join(__dirname, "..", "extension", "assets", "icons");
const SIZES = [16, 32, 48, 128];
const SCALE = 4;

const COLORS = {
  ink: [23, 19, 10, 255],
  amber: [232, 178, 58, 255],
};

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuffer = Buffer.from(type, "ascii");
  const body = Buffer.concat([typeBuffer, data]);
  const out = Buffer.alloc(4 + body.length + 4);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), out.length - 4);
  return out;
}

function png(width, height, pixels) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    pixels.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function insideTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function draw(size) {
  const w = size * SCALE;
  const pixels = Buffer.alloc(w * w * 4);
  const border = Math.max(1, Math.round(w * 0.07));
  const barH = Math.max(2, Math.round(w * 0.055));
  const barTop = Math.round(w * 0.13);
  const barBottom = w - barTop - barH;

  for (let y = 0; y < w; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let color = COLORS.amber;
      if (x < border || x >= w - border || y < border || y >= w - border) {
        color = COLORS.ink;
      } else if (
        (y >= barTop && y < barTop + barH) ||
        (y >= barBottom && y < barBottom + barH)
      ) {
        color = COLORS.ink;
      } else if (
        insideTriangle(
          x,
          y,
          w * 0.38,
          w * 0.32,
          w * 0.38,
          w * 0.68,
          w * 0.69,
          w * 0.5
        )
      ) {
        color = COLORS.ink;
      }
      pixels.set(color, i);
    }
  }

  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sums = [0, 0, 0, 0];
      for (let sy = 0; sy < SCALE; sy++) {
        for (let sx = 0; sx < SCALE; sx++) {
          const i = ((y * SCALE + sy) * w + x * SCALE + sx) * 4;
          for (let c = 0; c < 4; c++) sums[c] += pixels[i + c];
        }
      }
      out.set(
        sums.map((v) => Math.round(v / (SCALE * SCALE))),
        (y * size + x) * 4
      );
    }
  }
  return png(size, size, out);
}

fs.mkdirSync(OUT, { recursive: true });
for (const size of SIZES) {
  fs.writeFileSync(path.join(OUT, `icon${size}.png`), draw(size));
}
console.log(`Wrote ${SIZES.length} icons to ${OUT}`);
