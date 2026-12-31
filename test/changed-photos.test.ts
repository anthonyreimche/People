// A photo another program saved over: its faces are read again on the next scan,
// the people it had keep their faces and their names, and nothing else is read.

import { describe, expect, it } from "vitest";
import { decodePhotoFaces, encodePhotoFaces } from "../src/data/photo-faces";
import { People } from "../src/people";
import { between } from "./support/embeddings";
import { rig, showEach, type Rig } from "./support/people-rig";

const ANNA = "People|Anna";
const named = (r: Rig) => Object.fromEntries(r.people.view.named.map((v) => [v.name, [...v.photoIds].sort()]));
const kept = (r: Rig, id: string) => decodePhotoFaces(r.data.get(id) ?? null);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const wearer = (r: Rig, look: string) => r.people.view.unnamed.find((v) => v.faces.some((f) => `${f.photoId}:${f.index}` === look))?.key ?? "";

/** p1 shows Anna and Bob, p2 Anna, p3 Bob and a stranger, p4 the stranger. */
async function project(prefs: Parameters<typeof rig>[1] = {}): Promise<Rig> {
  const r = rig(4, prefs);
  showEach(r, 0, ["p1", "p2"]);
  showEach(r, 1, ["p1", "p3"]);
  showEach(r, 2, ["p3", "p4"]);
  await r.people.scan(r.ids);
  await r.people.name(wearer(r, "p1:0"), "Anna");
  await r.people.name(wearer(r, "p1:1"), "Bob");
  r.calls.length = 0;
  r.engine.scans = 0;
  return r;
}

describe("a photo whose file was saved again", () => {
  it("counts as not scanned, and is the only one the next scan reads", async () => {
    const r = await project();
    r.save("p1", [{ look: 0 }, { look: 1 }]);
    expect(r.ids.filter((id) => !r.people.isScanned(id))).toEqual(["p1"]);
    expect(await r.people.scan(r.ids)).toMatchObject({ scanned: 1, alreadyScanned: 3, faces: 2, unmatched: [] });
    expect(r.engine.scans).toBe(1);
    expect(r.people.isScanned("p1")).toBe(true);
    expect(await r.people.scan(r.ids)).toMatchObject({ scanned: 0, alreadyScanned: 4 });
  });

  it("isn't read before a scan asks for it, and shows its people meanwhile", async () => {
    const r = await project();
    r.save("p1", []);
    await r.people.sync();
    expect(r.engine.scans).toBe(0);
    expect(named(r)).toEqual({ Anna: ["p1", "p2"], Bob: ["p1", "p3"] });
  });

  it("leaves a project scanned by 1.2.1 as it was: none of it is read again", async () => {
    const r = await project();
    for (const [id, bytes] of r.data) expect(decodePhotoFaces(bytes), id).not.toHaveProperty("contents", expect.anything());
    const next = new People(r.host, r.engine);
    await next.sync();
    expect(await next.scan(r.ids)).toMatchObject({ scanned: 0, alreadyScanned: 4 });
  });

  it("gives each name to the face it had, wherever that is now, writing no keyword", async () => {
    const r = await project();
    r.save("p1", [{ look: 5 }, { look: 1, variant: 1 }, { look: 0, wobble: 0.3 }]);
    await r.people.scan(["p1"]);
    expect(named(r)).toEqual({ Anna: ["p1", "p2"], Bob: ["p1", "p3"] });
    const faceOf = (name: string) => r.people.view.named.find((v) => v.name === name)?.faces.find((f) => f.photoId === "p1")?.index;
    expect([faceOf("Anna"), faceOf("Bob")]).toEqual([2, 1]);
    expect(r.calls).toEqual([]);
    expect([...(r.keywords.get("p1") ?? [])].sort()).toEqual([ANNA, "People|Bob"]);
  });

  it("keeps that for the next start", async () => {
    const r = await project();
    r.save("p1", [{ look: 1 }, { look: 0 }]);
    await r.people.scan(["p1"]);
    const next = new People(r.host, r.engine);
    await next.sync();
    expect(next.isScanned("p1")).toBe(true);
    expect(next.view.named.map((v) => [v.name, v.photoIds.length])).toEqual([["Anna", 2], ["Bob", 2]]);
  });

  it("keeps a name with no clear match, on the face it was given to, and says whose", async () => {
    const r = await project();
    const picture = r.people.face({ photoId: "p1", index: 0 })?.picture;
    r.save("p1", [{ look: 1 }]);
    expect((await r.people.scan(["p1"])).unmatched).toEqual(["Anna"]);
    expect(named(r)).toEqual({ Anna: ["p1", "p2"], Bob: ["p1", "p3"] });
    expect(r.keywords.get("p1")?.has(ANNA)).toBe(true);
    expect(r.people.face({ photoId: "p1", index: 1 })).toMatchObject({ earlier: true, picture });
    const next = new People(r.host, r.engine);
    await next.sync();
    expect(next.view.named.map((v) => v.name)).toEqual(["Anna", "Bob"]);
    expect(await next.scan(["p1"])).toMatchObject({ alreadyScanned: 1, unmatched: [] });
  });

  it("keeps every name when no face is left in it, or it could be either", async () => {
    const r = await project();
    r.save("p1", []);
    expect((await r.people.scan(["p1"])).unmatched.sort()).toEqual(["Anna", "Bob"]);
    const s = await project({ autoTag: false });
    s.save("p1", [{ look: 0, embedding: between({ 0: 1, 1: 1 }) }]);
    expect((await s.people.scan(["p1"])).unmatched.sort()).toEqual(["Anna", "Bob"]);
    expect(named(s)).toEqual({ Anna: ["p1", "p2"], Bob: ["p1", "p3"] });
  });

  it("finds a kept name's face again when the file changes back", async () => {
    const r = await project();
    r.save("p1", [{ look: 1 }]);
    await r.people.scan(["p1"]);
    r.save("p1", [{ look: 0 }, { look: 1 }]);
    expect((await r.people.scan(["p1"])).unmatched).toEqual([]);
    expect(kept(r, "p1")?.faces).toHaveLength(2);
    expect(kept(r, "p1")?.faces.some((f) => f.earlier)).toBe(false);
  });

  it("lets go of the kept face once one in the photo gets the name", async () => {
    const r = await project();
    r.save("p1", [{ look: 1 }, { look: 7 }]);
    await r.people.scan(["p1"]);
    await r.people.name(wearer(r, "p1:1"), "Anna");
    expect(r.people.view.named[0].faces.map((f) => `${f.photoId}:${f.index}`).sort()).toEqual(["p1:1", "p2:0"]);
    expect(kept(r, "p1")?.faces).toHaveLength(2);
    r.steps.at(-1)?.onUndo?.();
    await settle();
    expect(r.people.view.named[0].faces.map((f) => `${f.photoId}:${f.index}`).sort()).toEqual(["p1:2", "p2:0"]);
  });

  it("lets the person take the kept name off, and undo that", async () => {
    const r = await project();
    r.save("p1", [{ look: 1 }]);
    await r.people.scan(["p1"]);
    await r.people.removeFace({ photoId: "p1", index: 1 });
    expect(named(r)).toEqual({ Anna: ["p2"], Bob: ["p1", "p3"] });
    expect(r.people.view.unnamed.flatMap((v) => v.photoIds)).not.toContain("p1");
    expect(r.keywords.get("p1")?.has(ANNA)).toBe(false);
    expect(kept(r, "p1")?.faces).toHaveLength(1);
    r.steps.at(-1)?.onUndo?.();
    await settle();
    expect(named(r).Anna).toEqual(["p1", "p2"]);
  });

  it("keeps a face the person took out of someone out of them", async () => {
    const r = await project();
    await r.people.removeFace({ photoId: "p2", index: 0 });
    r.save("p2", [{ look: 0 }]);
    await r.people.scan(["p2"]);
    expect(named(r).Anna).toEqual(["p1"]);
  });

  it("leaves an unnamed face unnamed, once in its group, and names one that is new", async () => {
    const r = await project();
    r.save("p4", [{ look: 0 }, { look: 2 }]);
    await r.people.scan(["p4"]);
    expect(named(r).Anna).toEqual(["p1", "p2", "p4"]);
    expect(r.people.view.unnamed.map((v) => v.faces.map((f) => `${f.photoId}:${f.index}`).sort())).toEqual([["p3:1", "p4:1"]]);
    expect(r.calls).toContain(`add ${ANNA} to p4`);
  });

  it("puts names back on the right faces when a naming from before the change is undone and redone", async () => {
    const r = await project();
    const naming = r.steps.at(-1);
    r.save("p1", [{ look: 1 }, { look: 0 }]);
    await r.people.scan(["p1"]);
    naming?.onUndo?.();
    await settle();
    expect(named(r)).toEqual({ Anna: ["p1", "p2"] });
    naming?.onRedo?.();
    await settle();
    expect(named(r)).toEqual({ Anna: ["p1", "p2"], Bob: ["p1", "p3"] });
    expect(r.people.view.named.map((v) => v.faces.find((f) => f.photoId === "p1")?.index)).toEqual([1, 0]);
  });

  it("is read again if it changed while it was being read", async () => {
    const r = await project();
    r.save("p1", [{ look: 0 }, { look: 1 }]);
    let go = () => undefined as void;
    r.engine.hold = new Promise((resolve) => (go = resolve));
    const scanning = r.people.scan(["p1"]);
    await settle();
    r.save("p1", [{ look: 0 }]);
    go();
    await scanning;
    expect(r.people.isScanned("p1")).toBe(false);
  });

  it("keeps what it held when it can't be read now", async () => {
    const r = await project();
    r.save("p1", []);
    r.undrawable.add("p1");
    expect(await r.people.scan(["p1"])).toMatchObject({ failed: 1 });
    expect(named(r).Anna).toEqual(["p1", "p2"]);
    expect(r.people.isScanned("p1")).toBe(false);
  });

  it("reads a record 1.2.1 wrote as of the file as it was imported", async () => {
    const r = await project();
    const old = kept(r, "p1");
    r.contents.set("p1", "05bc46639c409371.mybb2exm");
    r.data.set("p1", encodePhotoFaces({ ...old!, contents: undefined }));
    const next = new People(r.host, r.engine);
    await next.sync();
    expect(next.isScanned("p1")).toBe(false);
    expect(next.view.named.map((v) => v.name)).toEqual(["Anna", "Bob"]);
  });
});
