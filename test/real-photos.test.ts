// @vitest-environment node
// The two models on real pictures, in Node: opt-in, since it needs the model
// files and decoded photos. Set PEOPLE_MODELS to a folder holding the two
// .onnx files (yunet.onnx, sface.onnx) and PEOPLE_RAW to one of raw RGBA files
// named like p00_1536x2048.rgba; it prints each picture's faces and timings.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as ort from "onnxruntime-web";
import { describe, expect, it } from "vitest";
import { EMBEDDING_SIZE, ALIGNED_SIZE } from "../src/faces/geometry";
import { SCAN_DEFAULTS, scanPixels, type RunDetector, type RunRecognizer } from "../src/faces/pipeline";
import { dot } from "../src/cluster";

const MODELS = process.env.PEOPLE_MODELS;
const RAW = process.env.PEOPLE_RAW;

describe.skipIf(!MODELS || !RAW || !existsSync(RAW))("the models on real pictures", () => {
  it("finds faces and describes them", async () => {
    const options = { executionProviders: ["wasm"], logSeverityLevel: 4 } as const;
    const find = await ort.InferenceSession.create(new Uint8Array(readFileSync(join(MODELS!, "yunet.onnx"))), options);
    const describeFace = await ort.InferenceSession.create(new Uint8Array(readFileSync(join(MODELS!, "sface.onnx"))), options);
    const detect: RunDetector = async ({ data, width, height }) => {
      const out = await find.run({ input: new ort.Tensor("float32", data, [1, 3, height, width]) });
      return Object.fromEntries(find.outputNames.map((n) => [n, out[n].data as Float32Array]));
    };
    const recognize: RunRecognizer = async (aligned) => {
      const out = await describeFace.run({ data: new ort.Tensor("float32", aligned, [1, 3, ALIGNED_SIZE, ALIGNED_SIZE]) });
      return out.fc1.data as Float32Array;
    };
    const rows: string[] = [];
    const embeddings: { name: string; v: Float32Array }[] = [];
    let total = 0;
    for (const file of readdirSync(RAW!).filter((f) => f.endsWith(".rgba")).sort()) {
      const [w, h] = /_(\d+)x(\d+)\.rgba$/.exec(file)!.slice(1).map(Number);
      const bytes = readFileSync(join(RAW!, file));
      const data = new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const t0 = performance.now();
      const faces = await scanPixels(detect, recognize, { data, width: w, height: h }, SCAN_DEFAULTS);
      const ms = Math.round(performance.now() - t0);
      total += ms;
      rows.push(`${file}: ${faces.length} face(s) in ${ms} ms${faces.length ? ` (scores ${faces.map((f) => f.score.toFixed(2)).join(", ")}; sizes ${faces.map((f) => Math.round(Math.min(f.box.w, f.box.h))).join(", ")} px)` : ""}`);
      for (const f of faces) {
        expect(f.embedding).toHaveLength(EMBEDDING_SIZE);
        embeddings.push({ name: file, v: f.embedding });
      }
    }
    const sims: number[] = [];
    for (let i = 0; i < embeddings.length; i++) for (let j = i + 1; j < embeddings.length; j++) sims.push(dot(embeddings[i].v, embeddings[j].v));
    console.log(rows.join("\n"));
    console.log(`TOTAL ${rows.length} pictures, ${embeddings.length} faces, ${total} ms (${Math.round(total / Math.max(1, rows.length))} ms per picture)`);
    console.log(`PAIRS ${sims.length}; at or past 0.363: ${sims.filter((s) => s >= 0.363).length}; max ${Math.max(...sims, -1).toFixed(3)}`);
    expect(rows.length).toBeGreaterThan(0);
  }, 600_000);
});
