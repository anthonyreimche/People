// People, a Safelight extension (GPL-3.0-or-later).
// The maths around the two models: turning YuNet's raw outputs into faces,
// aligning a face's five landmarks to the template SFace was trained on, and
// cutting the 112 x 112 face and the small picture kept for the panel.
//
// Pixel buffers are 8-bit RGBA rows from the top. Landmarks are ten numbers,
// x then y for: the eye on the image's left, the eye on its right, the nose
// tip, the mouth corner on the left and the mouth corner on the right.

export const ALIGNED_SIZE = 112;
export const EMBEDDING_SIZE = 128;

/** Where SFace expects the five landmarks of an aligned 112 x 112 face. */
export const FACE_TEMPLATE: readonly number[] = [
  38.2946, 51.6963, 73.5318, 51.5014, 56.0252, 71.7366, 41.5493, 92.3655, 70.7299, 92.2041,
];

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Candidate {
  box: Box;
  landmarks: number[];
  score: number;
}

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** x' = a x - b y + tx, y' = b x + a y + ty: a turn, one scale and a move. */
export interface Similarity {
  a: number;
  b: number;
  tx: number;
  ty: number;
}

/** The turn, scale and move that bring `from` closest to `to` (least squares
 *  over the points; the points are pairs, ten numbers for five). */
export function similarityTransform(from: readonly number[], to: readonly number[]): Similarity {
  const n = from.length / 2;
  let fx = 0;
  let fy = 0;
  let tx = 0;
  let ty = 0;
  for (let i = 0; i < n; i++) {
    fx += from[2 * i];
    fy += from[2 * i + 1];
    tx += to[2 * i];
    ty += to[2 * i + 1];
  }
  fx /= n;
  fy /= n;
  tx /= n;
  ty /= n;
  let dot = 0;
  let cross = 0;
  let norm = 0;
  for (let i = 0; i < n; i++) {
    const sx = from[2 * i] - fx;
    const sy = from[2 * i + 1] - fy;
    const dx = to[2 * i] - tx;
    const dy = to[2 * i + 1] - ty;
    dot += sx * dx + sy * dy;
    cross += sx * dy - sy * dx;
    norm += sx * sx + sy * sy;
  }
  if (norm === 0) return { a: 1, b: 0, tx: tx - fx, ty: ty - fy };
  const a = dot / norm;
  const b = cross / norm;
  return { a, b, tx: tx - (a * fx - b * fy), ty: ty - (b * fx + a * fy) };
}

export function applySimilarity(t: Similarity, x: number, y: number): [number, number] {
  return [t.a * x - t.b * y + t.tx, t.b * x + t.a * y + t.ty];
}

function invert(t: Similarity): Similarity {
  const d = t.a * t.a + t.b * t.b;
  const a = t.a / d;
  const b = -t.b / d;
  return { a, b, tx: -(a * t.tx - b * t.ty), ty: -(b * t.tx + a * t.ty) };
}

/** One bilinear sample of the pixel buffer's channel; 0 outside the picture. */
function sample(p: Pixels, x: number, y: number, channel: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const at = (xi: number, yi: number) => (xi < 0 || yi < 0 || xi >= p.width || yi >= p.height ? 0 : p.data[(yi * p.width + xi) * 4 + channel]);
  return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
}

/** The face cut and turned so its landmarks sit on SFace's template: planar
 *  floats 0..255, red plane first, 3 x 112 x 112. */
export function alignFace(p: Pixels, landmarks: readonly number[]): Float32Array {
  const back = invert(similarityTransform(landmarks, FACE_TEMPLATE));
  const plane = ALIGNED_SIZE * ALIGNED_SIZE;
  const out = new Float32Array(3 * plane);
  for (let y = 0; y < ALIGNED_SIZE; y++) {
    for (let x = 0; x < ALIGNED_SIZE; x++) {
      const [sx, sy] = applySimilarity(back, x, y);
      for (let c = 0; c < 3; c++) out[c * plane + y * ALIGNED_SIZE + x] = sample(p, sx, sy, c);
    }
  }
  return out;
}

/** A square around a face, `margin` times the box's longer side, cut at
 *  `size` x `size` as RGBA: the picture the panel shows. Outside the photo it is
 *  the photo's nearest edge, not black. */
export function cropFace(p: Pixels, box: Box, margin: number, size: number): Uint8ClampedArray {
  const side = Math.max(box.w, box.h) * margin;
  const left = box.x + box.w / 2 - side / 2;
  const top = box.y + box.h / 2 - side / 2;
  const out = new Uint8ClampedArray(size * size * 4);
  const clamp = (v: number, hi: number) => Math.min(hi, Math.max(0, v));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx = clamp(left + ((x + 0.5) / size) * side - 0.5, p.width - 1);
      const sy = clamp(top + ((y + 0.5) / size) * side - 0.5, p.height - 1);
      const o = (y * size + x) * 4;
      for (let c = 0; c < 3; c++) out[o + c] = sample(p, sx, sy, c);
      out[o + 3] = 255;
    }
  }
  return out;
}

/** The picture at `width` x `height`, by bilinear sampling (area-averaged when
 *  it shrinks by more than half, so a small copy isn't aliased). */
export function resize(p: Pixels, width: number, height: number): Pixels {
  if (width === p.width && height === p.height) return p;
  const out = new Uint8ClampedArray(width * height * 4);
  const sx = p.width / width;
  const sy = p.height / height;
  const taps = Math.max(1, Math.min(4, Math.floor(Math.min(sx, sy))));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let j = 0; j < taps; j++) {
          for (let i = 0; i < taps; i++) {
            sum += sample(p, (x + (i + 0.5) / taps) * sx - 0.5, (y + (j + 0.5) / taps) * sy - 0.5, c);
          }
        }
        out[o + c] = sum / (taps * taps);
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width, height };
}

const STRIDES = [8, 16, 32] as const;

export interface DetectorOutputs {
  readonly [name: string]: Float32Array;
}

/** YuNet's outputs, for an input `width` x `height` (each a multiple of 32), as
 *  candidates in the input's pixels with a score of at least `minScore`. Each
 *  stride has one cell per `stride` pixels: class and object scores, the box as
 *  an offset and a log size, and five landmark offsets. */
export function decodeDetector(out: DetectorOutputs, width: number, height: number, minScore: number): Candidate[] {
  const found: Candidate[] = [];
  for (const stride of STRIDES) {
    const cols = Math.ceil(width / stride);
    const rows = Math.ceil(height / stride);
    const cls = out[`cls_${stride}`];
    const obj = out[`obj_${stride}`];
    const bbox = out[`bbox_${stride}`];
    const kps = out[`kps_${stride}`];
    if (!cls || !obj || !bbox || !kps) throw new Error(`The face model gave no answer for stride ${stride}.`);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const score = Math.sqrt(Math.min(1, Math.max(0, cls[i])) * Math.min(1, Math.max(0, obj[i])));
        if (score < minScore) continue;
        const cx = (c + bbox[i * 4]) * stride;
        const cy = (r + bbox[i * 4 + 1]) * stride;
        const w = Math.exp(bbox[i * 4 + 2]) * stride;
        const h = Math.exp(bbox[i * 4 + 3]) * stride;
        const landmarks: number[] = [];
        for (let n = 0; n < 5; n++) landmarks.push((kps[i * 10 + 2 * n] + c) * stride, (kps[i * 10 + 2 * n + 1] + r) * stride);
        found.push({ box: { x: cx - w / 2, y: cy - h / 2, w, h }, landmarks, score });
      }
    }
  }
  return found;
}

export function iou(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / (a.w * a.h + b.w * b.h - inter);
}

/** The best-scoring candidates, dropping any that overlaps a better one by
 *  more than `overlap` (intersection over union). */
export function suppress(candidates: readonly Candidate[], overlap: number): Candidate[] {
  const kept: Candidate[] = [];
  for (const c of [...candidates].sort((x, y) => y.score - x.score)) {
    if (kept.every((k) => iou(k.box, c.box) <= overlap)) kept.push(c);
  }
  return kept;
}

/** Sizes the picture is looked at in, longest side first: `edges` capped at the
 *  picture's own, without repeats (YuNet finds faces of about 10 to 300 px, so
 *  a small copy finds the large ones). */
export function pyramid(width: number, height: number, edges: readonly number[]): { width: number; height: number }[] {
  const long = Math.max(width, height);
  const sizes: { width: number; height: number }[] = [];
  for (const edge of edges) {
    const scale = Math.min(1, edge / long);
    const size = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
    if (!sizes.some((s) => s.width === size.width && s.height === size.height)) sizes.push(size);
  }
  return sizes;
}

/** A picture as YuNet takes it: planar floats 0..255 in blue, green, red order,
 *  padded with black on the right and bottom to a multiple of 32. */
export function detectorInput(p: Pixels): { data: Float32Array; width: number; height: number } {
  const width = Math.ceil(p.width / 32) * 32;
  const height = Math.ceil(p.height / 32) * 32;
  const plane = width * height;
  const data = new Float32Array(3 * plane);
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      const s = (y * p.width + x) * 4;
      const o = y * width + x;
      data[o] = p.data[s + 2];
      data[plane + o] = p.data[s + 1];
      data[2 * plane + o] = p.data[s];
    }
  }
  return { data, width, height };
}

/** Scales a vector to length 1, so two compare by their dot product. */
export function normalize(v: Float32Array): Float32Array {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i] * v[i];
  const length = Math.sqrt(sum);
  const out = new Float32Array(v.length);
  if (length > 0) for (let i = 0; i < v.length; i++) out[i] = v[i] / length;
  return out;
}

const SRGB_STEPS = 4096;
let srgbTable: Uint8ClampedArray | null = null;

/** Linear light (RGBA floats, alpha ignored) as 8-bit sRGB: values past 0..1 are clipped. */
export function linearToSrgb8(data: Float32Array, width: number, height: number): Uint8ClampedArray {
  if (!srgbTable) {
    srgbTable = new Uint8ClampedArray(SRGB_STEPS + 1);
    for (let i = 0; i <= SRGB_STEPS; i++) {
      const v = i / SRGB_STEPS;
      srgbTable[i] = Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
    }
  }
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    for (let c = 0; c < 3; c++) {
      const v = data[i * 4 + c];
      out[i * 4 + c] = srgbTable[v <= 0 ? 0 : v >= 1 ? SRGB_STEPS : Math.round(v * SRGB_STEPS)];
    }
    out[i * 4 + 3] = 255;
  }
  return out;
}
