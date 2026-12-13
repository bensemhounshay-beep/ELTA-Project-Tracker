// Generates public/icons/icon-192.png and icon-512.png
// Pure Node.js — no external dependencies needed
import { deflateSync } from 'zlib'
import { writeFileSync, mkdirSync } from 'fs'

// ── CRC32 ────────────────────────────────────────────────────────────────
const crcTable = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  crcTable[n] = c
}
function crc32(buf) {
  let crc = 0xffffffff
  for (const byte of buf) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

// ── PNG chunk ────────────────────────────────────────────────────────────
function chunk(type, data) {
  const len   = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const typeB = Buffer.from(type)
  const crcVal = Buffer.alloc(4)
  crcVal.writeUInt32BE(crc32(Buffer.concat([typeB, data])))
  return Buffer.concat([len, typeB, data, crcVal])
}

// ── Rounded rect hit-test ────────────────────────────────────────────────
function inRoundRect(px, py, rx, ry, rw, rh, r) {
  if (px < rx || px >= rx + rw || py < ry || py >= ry + rh) return false
  if (px < rx + r && py < ry + r) {
    const dx = px - (rx + r), dy = py - (ry + r)
    return dx * dx + dy * dy <= r * r
  }
  if (px >= rx + rw - r && py < ry + r) {
    const dx = px - (rx + rw - r), dy = py - (ry + r)
    return dx * dx + dy * dy <= r * r
  }
  if (px < rx + r && py >= ry + rh - r) {
    const dx = px - (rx + r), dy = py - (ry + rh - r)
    return dx * dx + dy * dy <= r * r
  }
  if (px >= rx + rw - r && py >= ry + rh - r) {
    const dx = px - (rx + rw - r), dy = py - (ry + rh - r)
    return dx * dx + dy * dy <= r * r
  }
  return true
}

// ── Building silhouette (relative coords 0–1) ────────────────────────────
function inBuilding(px, py, size) {
  const x = px / size, y = py / size
  // Main body
  if (x >= 0.28 && x <= 0.72 && y >= 0.30 && y <= 0.78) return true
  // Roof triangle
  if (y >= 0.18 && y <= 0.32) {
    const mid = 0.5, hw = 0.5 - y * 0.45
    if (x >= mid - hw && x <= mid + hw) return true
  }
  // Door
  if (x >= 0.43 && x <= 0.57 && y >= 0.60 && y <= 0.78) return false
  // Windows
  if (y >= 0.38 && y <= 0.50) {
    if ((x >= 0.32 && x <= 0.44) || (x >= 0.56 && x <= 0.68)) return false
  }
  return false
}

// ── Draw icon ────────────────────────────────────────────────────────────
function drawIcon(size) {
  const BG     = [17,  24,  39]   // #111827
  const ORANGE = [249, 115, 22]   // #f97316
  const WHITE  = [255, 255, 255]

  const pad = Math.round(size * 0.10)
  const r   = Math.round(size * 0.22)

  const raw = []
  for (let y = 0; y < size; y++) {
    raw.push(0) // PNG filter: None
    for (let x = 0; x < size; x++) {
      const onOrange = inRoundRect(x, y, pad, pad, size - pad * 2, size - pad * 2, r)
      if (!onOrange) { raw.push(...BG); continue }

      // building silhouette inside orange rect
      // remap x,y to orange rect coordinate space
      const lx = x - pad, ly = y - pad
      const bw = size - pad * 2, bh = size - pad * 2
      // simple approach: check if in building region
      const nx = lx / bw, ny = ly / bh

      // door
      const isDoor    = nx >= 0.37 && nx <= 0.63 && ny >= 0.62 && ny <= 0.88
      // windows row 1
      const isWin1    = ny >= 0.34 && ny <= 0.52 &&
                        ((nx >= 0.16 && nx <= 0.38) || (nx >= 0.62 && nx <= 0.84))
      // windows row 2
      const isWin2    = ny >= 0.54 && ny <= 0.60 &&
                        ((nx >= 0.16 && nx <= 0.38) || (nx >= 0.62 && nx <= 0.84))
      // main walls
      const isWall    = nx >= 0.10 && nx <= 0.90 && ny >= 0.28 && ny <= 0.88 && !isDoor
      // roof
      const apex      = 0.50
      const roofBot   = 0.30
      const roofTop   = 0.10
      const slope     = (ny - roofTop) / (roofBot - roofTop)
      const hw        = 0.40 * slope
      const isRoof    = ny >= roofTop && ny <= roofBot && Math.abs(nx - apex) <= hw

      if ((isWall || isRoof) && !isWin1 && !isWin2) {
        raw.push(...WHITE)
      } else {
        raw.push(...ORANGE)
      }
    }
  }

  return raw
}

// ── Write PNG ────────────────────────────────────────────────────────────
function writePNG(size, filename) {
  const pixels = drawIcon(size)
  const compressed = deflateSync(Buffer.from(pixels))

  const ihdrData = Buffer.alloc(13)
  ihdrData.writeUInt32BE(size, 0)
  ihdrData.writeUInt32BE(size, 4)
  ihdrData[8] = 8 // bit depth
  ihdrData[9] = 2 // color type: RGB

  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), // PNG signature
    chunk('IHDR', ihdrData),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0))
  ])

  writeFileSync(filename, png)
  console.log(`✓ ${filename} (${size}×${size})`)
}

// ── Run ──────────────────────────────────────────────────────────────────
mkdirSync('public/icons', { recursive: true })
writePNG(192, 'public/icons/icon-192.png')
writePNG(512, 'public/icons/icon-512.png')
console.log('Icons ready.')
