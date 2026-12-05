// The frame People reads a photo at: drawn under the photo's own look, whether or
// not it was ever edited.

import { describe, expect, it } from "vitest";
import { hostFor } from "../src/index";
import { fakeApi, photo } from "./support/fake-api";

describe("the frame a photo is read from", () => {
  it("is drawn under api.catalog.getLook's params and bag, at the mask point, up to 2048 px", async () => {
    const rig = fakeApi([photo("p1")]);
    rig.frames.set("p1", { data: new Float32Array(16), width: 2, height: 2 });
    const frame = await hostFor(rig.api).frame("p1");
    expect(frame).toMatchObject({ width: 2, height: 2 });
    expect(rig.renders).toEqual([{ id: "p1", params: { look: "p1" }, options: { point: "mask", maxEdge: 2048, paramBag: { bag: "p1" } } }]);
  });

  it("is null when Safelight can't draw the photo", async () => {
    const rig = fakeApi([photo("p2")]);
    expect(await hostFor(rig.api).frame("p2")).toBeNull();
  });
});
