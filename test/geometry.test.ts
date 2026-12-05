// The maths around the models: alignment to SFace's template, YuNet's outputs,
// merging overlapping finds and the picture formats the models take.

import { describe, expect, it } from "vitest";
import {
  ALIGNED_SIZE,
  FACE_TEMPLATE,
  alignFace,
  applySimilarity,
  cropFace,
  decodeDetector,
  detectorInput,
  iou,
  linearToSrgb8,
  normalize,
  pyramid,
  resize,
  similarityTransform,
  suppress,
  type Candidate,
  type Pixels,
} from "../src/faces/geometry";

const close = (a: number, b: number, digits = 4) => expect(a).toBeCloseTo(b, digits);

function moved(points: readonly number[], t: { a: number; b: number; tx: number; ty: number }): number[] {
  const out: number[] = [];
  for (let i = 0; i < points.length; i += 2) out.push(...applySimilarity(t, points[i], points[i + 1]));
  return out;
}

describe("similarityTransform", () => {
  it("is the identity for equal points", () => {
    const t = similarityTransform(FACE_TEMPLATE, FACE_TEMPLATE);
    close(t.a, 1);
    close(t.b, 0);
    close(t.tx, 0);
    close(t.ty, 0);
  });

  it("recovers a turn, a scale and a move", () => {
    const truth = { a: 1.2 * Math.cos(0.3), b: 1.2 * Math.sin(0.3), tx: 40, ty: -25 };
    const from = moved(FACE_TEMPLATE, truth);
    const t = similarityTransform(from, FACE_TEMPLATE);
    const back = moved(from, t);
    FACE_TEMPLATE.forEach((v, i) => close(back[i], v, 3));
  });

  it("copes with points that are all one point", () => {
    const t = similarityTransform([5, 5, 5, 5], [9, 7, 9, 7]);
    expect(applySimilarity(t, 5, 5)).toEqual([9, 7]);
  });
});

/** A picture whose red is x, green is y and blue is 0, so any sample says where it came from. */
function gradient(width: number, height: number): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      data[o] = x;
      data[o + 1] = y;
      data[o + 3] = 255;
    }
  }
  return { data, width, height };
}

describe("alignFace", () => {
  it("cuts a 3 x 112 x 112 float array, red plane first", () => {
    const out = alignFace(gradient(224, 224), moved(FACE_TEMPLATE, { a: 2, b: 0, tx: 10, ty: 20 }));
    expect(out).toHaveLength(3 * ALIGNED_SIZE * ALIGNED_SIZE);
  });

  it("samples the picture where the template says each landmark lands", () => {
    // Landmarks at twice the template's size and offset by (10, 20): the aligned
    // pixel (x, y) is the picture's pixel (2x + 10, 2y + 20).
    const out = alignFace(gradient(300, 300), moved(FACE_TEMPLATE, { a: 2, b: 0, tx: 10, ty: 20 }));
    const plane = ALIGNED_SIZE * ALIGNED_SIZE;
    for (const [x, y] of [[0, 0], [50, 30], [111, 111]]) {
      close(out[y * ALIGNED_SIZE + x], 2 * x + 10, 2);
      close(out[plane + y * ALIGNED_SIZE + x], 2 * y + 20, 2);
    }
  });

  it("is black beyond the picture's edge", () => {
    const out = alignFace(gradient(20, 20), moved(FACE_TEMPLATE, { a: 2, b: 0, tx: 0, ty: 0 }));
    expect(out[111 * ALIGNED_SIZE + 111]).toBe(0);
  });
});

describe("cropFace", () => {
  it("is a square of the asked size, opaque", () => {
    const out = cropFace(gradient(100, 100), { x: 40, y: 40, w: 20, h: 20 }, 1.5, 16);
    expect(out).toHaveLength(16 * 16 * 4);
    expect(out[3]).toBe(255);
  });

  it("centres on the box and reaches `margin` times its longer side", () => {
    const out = cropFace(gradient(200, 200), { x: 80, y: 90, w: 40, h: 20 }, 2, 8);
    // Side 80, centred on (100, 100): from 60 to 140.
    // The first sample is at 64.5 and the last at 134.5; a byte holds them as 64 and 134.
    expect(out[0]).toBe(64);
    expect(out[(7 * 8 + 7) * 4]).toBe(134);
  });

  it("keeps to the picture's edge instead of going black", () => {
    const out = cropFace(gradient(50, 50), { x: 0, y: 0, w: 20, h: 20 }, 3, 8);
    expect(out[0]).toBe(0);
    expect(out[1]).toBe(0);
  });
});

describe("resize", () => {
  it("returns the picture when the size is the same", () => {
    const p = gradient(8, 8);
    expect(resize(p, 8, 8)).toBe(p);
  });

  it("averages when it shrinks", () => {
    const p = gradient(64, 64);
    const small = resize(p, 8, 8);
    expect(small.width).toBe(8);
    // Each small pixel is the mean of an 8 x 8 block: red 0..7 is 3.5, a byte's 4.
    expect(small.data[0]).toBe(4);
  });
});

describe("pyramid", () => {
  it("scales the long side to each edge, never up", () => {
    expect(pyramid(2048, 1024, [1600, 640])).toEqual([
      { width: 1600, height: 800 },
      { width: 640, height: 320 },
    ]);
    expect(pyramid(500, 400, [1600, 640])).toEqual([{ width: 500, height: 400 }]);
  });
});

describe("detectorInput", () => {
  it("is blue, green, red planes padded to multiples of 32", () => {
    const p: Pixels = { data: new Uint8ClampedArray([10, 20, 30, 255, 11, 21, 31, 255, 12, 22, 32, 255, 13, 23, 33, 255]), width: 2, height: 2 };
    const input = detectorInput(p);
    expect([input.width, input.height]).toEqual([32, 32]);
    const plane = 32 * 32;
    expect([input.data[0], input.data[plane], input.data[2 * plane]]).toEqual([30, 20, 10]);
    expect(input.data[32 + 1]).toBe(33);
    expect(input.data[2]).toBe(0);
  });
});

describe("decodeDetector", () => {
  // One 32 x 32 input: 4 x 4 cells at stride 8, 2 x 2 at 16, 1 x 1 at 32.
  function outputs(): Record<string, Float32Array> {
    const out: Record<string, Float32Array> = {};
    for (const [stride, cells] of [[8, 16], [16, 4], [32, 1]] as const) {
      out[`cls_${stride}`] = new Float32Array(cells);
      out[`obj_${stride}`] = new Float32Array(cells);
      out[`bbox_${stride}`] = new Float32Array(cells * 4);
      out[`kps_${stride}`] = new Float32Array(cells * 10);
    }
    return out;
  }

  it("turns a cell into a box and five landmarks in input pixels", () => {
    const out = outputs();
    // Stride 8, row 1, column 2: cell 6.
    out.cls_8[6] = 0.81;
    out.obj_8[6] = 1;
    out.bbox_8.set([0.5, 0.25, Math.log(2), Math.log(3)], 6 * 4);
    out.kps_8.set([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0], 6 * 10);
    const [face, ...rest] = decodeDetector(out, 32, 32, 0.5);
    expect(rest).toEqual([]);
    close(face.score, 0.9);
    // Centre ((2 + 0.5) * 8, (1 + 0.25) * 8) = (20, 10); size (16, 24).
    const { x, y, w, h } = face.box;
    expect([x, y, w, h].map((v) => Math.round(v * 1000) / 1000)).toEqual([12, -2, 16, 24]);
    expect(face.landmarks.slice(0, 4).map((v) => Math.round(v * 100) / 100)).toEqual([16.8, 9.6, 18.4, 11.2]);
    expect(face.landmarks).toHaveLength(10);
  });

  it("drops cells under the minimum score and clamps scores to 0..1", () => {
    const out = outputs();
    out.cls_16[1] = 3;
    out.obj_16[1] = 3;
    out.cls_16[2] = 0.2;
    out.obj_16[2] = 0.2;
    const found = decodeDetector(out, 32, 32, 0.5);
    expect(found).toHaveLength(1);
    expect(found[0].score).toBe(1);
  });

  it("names the output it can't find", () => {
    expect(() => decodeDetector({}, 32, 32, 0.5)).toThrow(/stride 8/);
  });
});

describe("suppress", () => {
  const face = (x: number, score: number): Candidate => ({ box: { x, y: 0, w: 10, h: 10 }, landmarks: [], score });

  it("measures overlap as intersection over union", () => {
    expect(iou({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 0, w: 10, h: 10 })).toBeCloseTo(50 / 150);
    expect(iou({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 0, w: 10, h: 10 })).toBe(0);
  });

  it("keeps the better of two that overlap and both of two that don't", () => {
    const kept = suppress([face(1, 0.8), face(0, 0.95), face(50, 0.7)], 0.3);
    expect(kept.map((c) => c.score)).toEqual([0.95, 0.7]);
  });
});

describe("normalize", () => {
  it("scales to length 1 and leaves the zero vector alone", () => {
    const v = normalize(new Float32Array([3, 4]));
    close(v[0], 0.6);
    close(v[1], 0.8);
    expect(Array.from(normalize(new Float32Array(3)))).toEqual([0, 0, 0]);
  });
});

describe("linearToSrgb8", () => {
  it("applies the sRGB curve and clips what is out of range", () => {
    const out = linearToSrgb8(new Float32Array([0, 0.18, 1, 1, -1, 0.5, 5, 1]), 2, 1);
    expect(Array.from(out.slice(0, 4))).toEqual([0, 118, 255, 255]);
    expect(Array.from(out.slice(4, 8))).toEqual([0, 188, 255, 255]);
  });
});
