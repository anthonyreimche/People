// A picture through the pipeline with stand-ins for the two models: sizes it is
// looked at in, finds mapped back to the picture, the smallest face kept, the
// description and the small picture kept with each face.

import { describe, expect, it } from "vitest";
import { EMBEDDING_SIZE, type DetectorOutputs } from "../src/faces/geometry";
import { CROP_SIZE, SCAN_DEFAULTS, findFaces, scanPixels, type RunDetector } from "../src/faces/pipeline";

const pixels = (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4).fill(128), width, height });

/** A detector that sees one face in each picture it is shown, at a given place in that picture's pixels. */
function seeing(faces: Record<number, { cx: number; cy: number; size: number; score?: number }[]>): { run: RunDetector; widths: number[] } {
  const widths: number[] = [];
  const run: RunDetector = async ({ width, height }) => {
    widths.push(width);
    const out: Record<string, Float32Array> = {};
    for (const stride of [8, 16, 32]) {
      const cells = Math.ceil(width / stride) * Math.ceil(height / stride);
      out[`cls_${stride}`] = new Float32Array(cells);
      out[`obj_${stride}`] = new Float32Array(cells);
      out[`bbox_${stride}`] = new Float32Array(cells * 4);
      out[`kps_${stride}`] = new Float32Array(cells * 10);
    }
    for (const f of faces[width] ?? []) {
      const stride = 8;
      const cols = Math.ceil(width / stride);
      const c = Math.floor(f.cx / stride);
      const r = Math.floor(f.cy / stride);
      const i = r * cols + c;
      out.cls_8[i] = f.score ?? 1;
      out.obj_8[i] = f.score ?? 1;
      out.bbox_8.set([f.cx / stride - c, f.cy / stride - r, Math.log(f.size / stride), Math.log(f.size / stride)], i * 4);
      out.kps_8.set([-0.5, -0.5, 0.5, -0.5, 0, 0, -0.3, 0.5, 0.3, 0.5], i * 10);
    }
    return out as DetectorOutputs;
  };
  return { run, widths };
}

describe("findFaces", () => {
  it("looks at the picture at each size and maps a find back to the picture's pixels", async () => {
    // A 1280 x 640 picture is looked at at 1280 x 640 (edge 1600 caps at its own) and 640 x 320.
    const { run, widths } = seeing({ 640: [{ cx: 320, cy: 160, size: 80 }] });
    const found = await findFaces(run, pixels(1280, 640), { ...SCAN_DEFAULTS, edges: [1600, 640] });
    expect(widths).toEqual([1280, 640]);
    expect(found).toHaveLength(1);
    expect(found[0].box.w).toBeCloseTo(160, 0);
    expect(found[0].box.x + found[0].box.w / 2).toBeCloseTo(640, 0);
  });

  it("counts a face seen at two sizes once", async () => {
    const { run } = seeing({
      1280: [{ cx: 640, cy: 320, size: 160, score: 0.9 }],
      640: [{ cx: 320, cy: 160, size: 80, score: 0.95 }],
    });
    const found = await findFaces(run, pixels(1280, 640), SCAN_DEFAULTS);
    expect(found).toHaveLength(1);
    expect(found[0].score).toBeCloseTo(0.95);
  });

  it("leaves out a face under the smallest size, and past the most faces", async () => {
    const { run } = seeing({ 640: [{ cx: 100, cy: 100, size: 20 }, { cx: 400, cy: 200, size: 60 }] });
    expect(await findFaces(run, pixels(640, 320), { ...SCAN_DEFAULTS, minFacePx: 32 })).toHaveLength(1);
    expect(await findFaces(run, pixels(640, 320), { ...SCAN_DEFAULTS, minFacePx: 10, maxFaces: 1 })).toHaveLength(1);
  });

  it("leaves out a find under the minimum score", async () => {
    const { run } = seeing({ 640: [{ cx: 320, cy: 160, size: 80, score: 0.7 }] });
    expect(await findFaces(run, pixels(640, 320), { ...SCAN_DEFAULTS, minScore: 0.8 })).toHaveLength(0);
    expect(await findFaces(run, pixels(640, 320), { ...SCAN_DEFAULTS, minScore: 0.6 })).toHaveLength(1);
  });
});

describe("scanPixels", () => {
  it("describes each face with a unit vector and keeps a small picture of it", async () => {
    const { run } = seeing({ 640: [{ cx: 320, cy: 160, size: 80 }] });
    const asked: number[] = [];
    const faces = await scanPixels(
      run,
      async (aligned) => {
        asked.push(aligned.length);
        return new Float32Array(EMBEDDING_SIZE).fill(2);
      },
      pixels(640, 320),
    );
    expect(faces).toHaveLength(1);
    expect(asked).toEqual([3 * 112 * 112]);
    expect(faces[0].embedding).toHaveLength(EMBEDDING_SIZE);
    expect(Math.hypot(...faces[0].embedding)).toBeCloseTo(1, 5);
    expect(faces[0].crop).toHaveLength(CROP_SIZE * CROP_SIZE * 4);
    expect(faces[0].landmarks).toHaveLength(10);
  });

  it("finds nothing in a picture without faces and asks nothing of the second model", async () => {
    let described = 0;
    const faces = await scanPixels(seeing({}).run, async () => (described++, new Float32Array(EMBEDDING_SIZE)), pixels(320, 320));
    expect(faces).toEqual([]);
    expect(described).toBe(0);
  });
});
