// The grid filter by person.

import { describe, expect, it } from "vitest";
import { FILTER_ID, gridFilter } from "../src/filter";
import type { CatalogPhoto } from "../src/safelight";

const photo = (id: string, keywords: string[]) => ({ id, keywords }) as CatalogPhoto;

describe("gridFilter", () => {
  it("shows every photo while nothing is chosen, and reads no field", () => {
    const f = gridFilter({ keywords: [], photoIds: new Set() }, () => undefined);
    expect(f.id).toBe(FILTER_ID);
    expect(f.test(photo("a", []))).toBe(true);
    expect(f.reads).toEqual([]);
  });

  it("shows the photos with a chosen person's keyword, by keyword alone", () => {
    const f = gridFilter({ keywords: ["People|Anna", "People|Bo"], photoIds: new Set() }, () => undefined);
    expect(f.test(photo("a", ["People|Anna"]))).toBe(true);
    expect(f.test(photo("b", ["People|Bo", "x"]))).toBe(true);
    expect(f.test(photo("c", ["People|Cy"]))).toBe(false);
    expect(f.reads).toEqual(["keywords"]);
  });

  it("shows the photos an unnamed person was seen in", () => {
    const f = gridFilter({ keywords: [], photoIds: new Set(["a"]) }, () => undefined);
    expect(f.test(photo("a", []))).toBe(true);
    expect(f.test(photo("b", []))).toBe(false);
    expect(f.reads).toEqual([]);
  });

  it("clears through the callback", () => {
    let cleared = 0;
    gridFilter({ keywords: ["k"], photoIds: new Set() }, () => cleared++).onClear?.();
    expect(cleared).toBe(1);
  });
});
