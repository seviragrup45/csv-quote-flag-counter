'use strict';

const fs = require('node:fs');

const INPUT_DIR = '/input';
const OUTPUT_DIR = '/output';

const BYTE_LF = 0x0a;
const BYTE_QUOTE = 0x22;
const BYTE_COMMA = 0x2c;

const OUT_CAP = 262144;
const OUT_FLUSH_AT = OUT_CAP - 16;

// Packed 2-bit token table: bit 0 = quote (0x22), bit 1 = comma (0x2C).
// LF (0x0A) is handled separately so line resets stay exact.
const TOKEN = new Uint8Array(256);
TOKEN[BYTE_QUOTE] = 1;
TOKEN[BYTE_COMMA] = 2;

const IS_LE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

function writeAll(fd, buf, length) {
  let offset = 0;
  while (offset < length) {
    offset += fs.writeSync(fd, buf, offset, length - offset);
  }
}

function writeFieldCount(out, pos, n) {
  if (n < 10) {
    out[pos] = 0x30 + n;
    out[pos + 1] = BYTE_LF;
    return pos + 2;
  }
  if (n < 100) {
    const tens = (n / 10) | 0;
    out[pos] = 0x30 + tens;
    out[pos + 1] = 0x30 + (n - tens * 10);
    out[pos + 2] = BYTE_LF;
    return pos + 3;
  }
  const start = pos;
  let value = n;
  while (value > 0) {
    const next = (value / 10) | 0;
    out[pos++] = 0x30 + (value - next * 10);
    value = next;
  }
  for (let l = start, r = pos - 1; l < r; l++, r--) {
    const tmp = out[l];
    out[l] = out[r];
    out[r] = tmp;
  }
  out[pos++] = BYTE_LF;
  return pos;
}

// Equivalence note:
// For a two-state quote flag q in {0, 1}, consuming a doubled quote "" while
// inside quotes (q = 1) leaves q = 1 and consumes no comma or LF in between.
// Toggling q ^= 1 on every 0x22 byte produces the identical transition
// (1 -> 0 -> 1 = 1) for every possible byte sequence without lookahead.
//
// UTF-8 safety note:
// Bytes 0x0A, 0x22, and 0x2C are all ASCII (< 0x80) and never occur inside
// any multibyte UTF-8 sequence.
function processBuffer(buf, fd) {
  const len = buf.length;
  if (len === 0) return;

  const outSize = len < 131000 ? Math.max(len * 2 + 16, 64) : OUT_CAP;
  const out = Buffer.allocUnsafe(outSize);
  const flushLimit = outSize > OUT_CAP ? OUT_FLUSH_AT : outSize - 16;

  let outPos = 0;
  let inQuote = 0;
  let fields = 1;
  let i = 0;

  // Align to a 4-byte boundary on little-endian hosts before Uint32Array word scan.
  const headEnd = IS_LE ? Math.min((4 - (buf.byteOffset & 3)) & 3, len) : len;
  for (; i < headEnd; i++) {
    const b = buf[i];
    if (b === BYTE_LF) {
      if (outPos > flushLimit) {
        writeAll(fd, out, outPos);
        outPos = 0;
      }
      outPos = writeFieldCount(out, outPos, fields);
      inQuote = 0;
      fields = 1;
    } else {
      const m = TOKEN[b];
      inQuote ^= m & 1;
      fields += (m >> 1) & (inQuote ^ 1);
    }
  }

  // SWAR 4-byte scan: skip words containing no LF/quote/comma, and run a
  // branchless LUT pass over words containing quote/comma but no LF.
  if (IS_LE && len - i >= 4) {
    const wordCount = (len - i) >> 2;
    const words = new Uint32Array(buf.buffer, buf.byteOffset + i, wordCount);
    const wordBase = i;

    for (let w = 0; w < wordCount; w++) {
      const v = words[w];
      const xl = v ^ 0x0a0a0a0a;
      if (((xl - 0x01010101) & ~xl & 0x80808080) === 0) {
        const xq = v ^ 0x22222222;
        const xc = v ^ 0x2c2c2c2c;
        if (((((xq - 0x01010101) & ~xq) | ((xc - 0x01010101) & ~xc)) & 0x80808080) === 0) {
          continue;
        }
        let m = TOKEN[v & 0xff];
        inQuote ^= m & 1;
        fields += (m >> 1) & (inQuote ^ 1);
        m = TOKEN[(v >>> 8) & 0xff];
        inQuote ^= m & 1;
        fields += (m >> 1) & (inQuote ^ 1);
        m = TOKEN[(v >>> 16) & 0xff];
        inQuote ^= m & 1;
        fields += (m >> 1) & (inQuote ^ 1);
        m = TOKEN[v >>> 24];
        inQuote ^= m & 1;
        fields += (m >> 1) & (inQuote ^ 1);
        continue;
      }

      const pos = wordBase + (w << 2);
      for (let j = 0; j < 4; j++) {
        const b = buf[pos + j];
        if (b === BYTE_LF) {
          if (outPos > flushLimit) {
            writeAll(fd, out, outPos);
            outPos = 0;
          }
          outPos = writeFieldCount(out, outPos, fields);
          inQuote = 0;
          fields = 1;
        } else {
          const m = TOKEN[b];
          inQuote ^= m & 1;
          fields += (m >> 1) & (inQuote ^ 1);
        }
      }
    }

    i += wordCount << 2;
  }

  // Trailing 0..3 bytes.
  for (; i < len; i++) {
    const b = buf[i];
    if (b === BYTE_LF) {
      if (outPos > flushLimit) {
        writeAll(fd, out, outPos);
        outPos = 0;
      }
      outPos = writeFieldCount(out, outPos, fields);
      inQuote = 0;
      fields = 1;
    } else {
      const m = TOKEN[b];
      inQuote ^= m & 1;
      fields += (m >> 1) & (inQuote ^ 1);
    }
  }

  // Defensive handling if an input ever omitted its trailing LF.
  if (buf[len - 1] !== BYTE_LF) {
    if (outPos > flushLimit) {
      writeAll(fd, out, outPos);
      outPos = 0;
    }
    outPos = writeFieldCount(out, outPos, fields);
  }

  if (outPos > 0) {
    writeAll(fd, out, outPos);
  }
}

function main() {
  const entries = fs.readdirSync(INPUT_DIR);
  const inputFiles = entries.filter((name) => name.endsWith('.in'));
  if (inputFiles.length !== 1) {
    throw new Error(`Expected exactly one .in file in /input, found ${inputFiles.length}`);
  }

  const inputFile = inputFiles[0];
  const id = inputFile.slice(0, -3);
  const data = fs.readFileSync(`${INPUT_DIR}/${inputFile}`);
  const fd = fs.openSync(`${OUTPUT_DIR}/${id}.out`, 'w');
  try {
    processBuffer(data, fd);
  } finally {
    fs.closeSync(fd);
  }
}

main();
