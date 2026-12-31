// The Library panel over People with stand-in models: scanning with its notice
// and model download, the rows, filtering the grid, naming, merging and taking a
// face out.

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attach, detach, pictureUrl, scanPhotos } from "../src/actions";
import { modelFiles } from "../src/models";
import { CLASSES, PeoplePanel, TIPS } from "../src/Panel";
import { initRuntime } from "../src/rt";
import { resetUi, ui } from "../src/store";
import { fakeApi, photo, type Rig as ApiRig } from "./support/fake-api";
import { rig as peopleRig, showEach, type Rig } from "./support/people-rig";

let api: ApiRig;
let people: Rig;

beforeEach(async () => {
  URL.createObjectURL = vi.fn(() => "blob:face");
  URL.revokeObjectURL = vi.fn();
  api = fakeApi(["p1", "p2", "p3", "p4"].map((id) => photo(id)));
  initRuntime(api.api);
  people = peopleRig(4);
  await people.people.refreshView();
  attach({ people: people.people, models: modelFiles(api.api.network) });
  ui().setState({ view: people.people.view });
  people.views.length = 0;
});

afterEach(() => {
  cleanup();
  detach();
  resetUi();
});

const mount = () => render(React.createElement(PeoplePanel));
const sync = () => act(() => ui().setState({ view: people.people.view }));

async function scanned() {
  showEach(people, 0, ["p1", "p2", "p3"]);
  showEach(people, 1, ["p3", "p4"]);
  await act(async () => void (await people.people.scan(people.ids)));
  sync();
}

describe("a photo whose file was saved again", () => {
  async function annaLost() {
    await scanned();
    await act(async () => void (await people.people.name(people.people.view.unnamed[0].key, "Anna")));
    people.save("p1", [{ look: 7 }]);
    for (const f of [...api.files.values()]) f.kept = true;
    await act(async () => void (await scanPhotos(["p1", "p2"])));
    sync();
  }

  it("is offered to Scan all shown", async () => {
    await scanned();
    people.save("p2", [{ look: 0 }]);
    mount();
    expect(screen.getByRole("button", { name: "Scan all 1 photo shown" })).toBeTruthy();
  });

  it("says in the notice whose name was kept without a clear match", async () => {
    await annaLost();
    expect(api.notices.at(-1)?.updates.at(-1)).toMatchObject({
      message: "Read 1 photo: 1 face found. Names kept on changed photos without a clear match: Anna.",
      tone: "warning",
    });
  });

  it("marks the face from before, and says on hover why it is there", async () => {
    await annaLost();
    const anna = people.people.view.named[0];
    act(() => ui().setState({ focus: anna.key }));
    mount();
    const marked = screen.getAllByTitle(TIPS.earlier);
    expect(marked).toHaveLength(1);
    expect(marked[0].className).toContain(CLASSES.tileEarlier);
  });

  it("shows the picture of the face there now", async () => {
    await scanned();
    vi.mocked(URL.createObjectURL).mockImplementation(((n) => () => `blob:${n++}`)(0));
    const first = pictureUrl(people.people, { photoId: "p1", index: 0 });
    expect(pictureUrl(people.people, { photoId: "p1", index: 0 })).toBe(first);
    people.save("p1", [{ look: 0 }]);
    await act(async () => void (await people.people.scan(["p1"])));
    expect(pictureUrl(people.people, { photoId: "p1", index: 0 })).not.toBe(first);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(first);
  });
});

describe("the scan button", () => {
  it("is off with nothing selected and names the selection's size when something is", () => {
    mount();
    expect(screen.getByRole("button", { name: "Scan photos" })).toHaveProperty("disabled", true);
    act(() => api.catalog.selected(["p1", "p2"]));
    expect(screen.getByRole("button", { name: "Scan 2 photos" })).toHaveProperty("disabled", false);
    act(() => api.catalog.selected(["p1"]));
    expect(screen.getByRole("button", { name: "Scan 1 photo" })).toBeTruthy();
  });

  it("explains itself in a tooltip, not in panel text", () => {
    mount();
    expect(screen.getByRole("button", { name: "Scan photos" }).title).toMatch(/downloads the two face models/);
  });

  it("downloads the models first, reports through a notice, and reads the photos", async () => {
    showEach(people, 0, ["p1", "p2"]);
    act(() => api.catalog.selected(["p1", "p2"]));
    mount();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Scan 2 photos" })));
    await vi.waitFor(() => expect(api.notices[0]?.updates.at(-1)?.tone).toBe("success"));
    expect([...api.files.values()].map((f) => [f.kept, f.downloads])).toEqual([[true, 1], [true, 1]]);
    const notice = api.notices[0];
    expect(notice.options.action?.label).toBe("Cancel");
    expect(notice.updates.some((u) => /Downloading the face models/.test(u.message ?? ""))).toBe(true);
    expect(notice.updates.at(-1)).toMatchObject({ message: "Read 2 photos: 2 faces found.", progress: null, action: null });
    expect(people.people.isScanned("p2")).toBe(true);
  });

  it("doesn't download again when the models are kept", async () => {
    for (const f of [...api.files.values()]) f.kept = true;
    const files = modelFiles(api.api.network);
    await files.detector.download();
    await files.recognizer.download();
    for (const f of api.files.values()) f.downloads = 0;
    showEach(people, 0, ["p1"]);
    act(() => api.catalog.selected(["p1"]));
    mount();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Scan 1 photo" })));
    await vi.waitFor(() => expect(api.notices[0]?.updates.at(-1)?.tone).toBe("success"));
    expect([...api.files.values()].map((f) => f.downloads)).toEqual([0, 0]);
  });

  it("says so when the photos were scanned before", async () => {
    await scanned();
    act(() => api.catalog.selected(people.ids));
    mount();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Scan 4 photos" })));
    await vi.waitFor(() => expect(api.notices[0]?.updates.at(-1)?.message).toBe("Those photos have been scanned already."));
  });

  it("stops from the notice's Cancel after the photo being read, keeping what was read", async () => {
    showEach(people, 0, people.ids);
    const kept = modelFiles(api.api.network);
    await kept.detector.download();
    await kept.recognizer.download();
    let release: () => void = () => undefined;
    people.engine.hold = new Promise<void>((r) => (release = r));
    act(() => api.catalog.selected(people.ids));
    mount();
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Scan 4 photos" })));
    await vi.waitFor(() => expect(api.notices[0]?.options.action).toBeTruthy());
    await vi.waitFor(() => expect(people.engine.scans).toBe(1));
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    act(() => api.notices[0].options.action?.run());
    await act(async () => release());
    await vi.waitFor(() => expect(api.notices[0].updates.at(-1)?.message).toBe("Stopped after 1 photo: 1 face found."));
    expect(people.people.isScanned("p2")).toBe(false);
    expect(ui().getState().scanning).toBe(false);
  });

  it("shows an error that stopped the scan and keeps the notice's word for it", async () => {
    people.engine.fail("the models wouldn't load");
    showEach(people, 0, people.ids);
    act(() => api.catalog.selected(people.ids));
    mount();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Scan 4 photos" })));
    await vi.waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/wouldn't load/));
    expect(api.notices[0].updates.at(-1)).toMatchObject({ tone: "error", progress: null });
  });
});

describe("the people", () => {
  it("says there are no faces before a scan, and after a scan that found none", async () => {
    mount();
    expect(screen.getByText("No faces yet.")).toBeTruthy();
    await act(async () => void (await people.people.scan(["p1"])));
    sync();
    expect(screen.getByText("No faces found.")).toBeTruthy();
  });

  it("lists the unnamed people, the biggest group first, with how many photos", async () => {
    await scanned();
    mount();
    const group = document.querySelector('[data-group="Unnamed"]');
    expect(group).toBeTruthy();
    const rows = within(group as HTMLElement).getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector("[data-detail]")?.textContent)).toEqual(["3", "2"]);
  });

  it("filters the grid to the person clicked, and clears it", async () => {
    await scanned();
    mount();
    const first = within(document.querySelector('[data-group="Unnamed"]') as HTMLElement).getAllByRole("listitem")[0];
    act(() => void fireEvent.click(within(first).getAllByRole("button")[0]));
    const filter = api.filters.at(-1);
    expect(filter?.test(photo("p1"))).toBe(true);
    expect(filter?.test(photo("p4"))).toBe(false);
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Clear person filter" })));
    expect(api.filters.at(-1)?.test(photo("p4"))).toBe(true);
  });

  it("filters a named person by their keyword", async () => {
    await scanned();
    await act(async () => void (await people.people.name(people.people.view.unnamed[0].key, "Anna")));
    sync();
    mount();
    const row = within(document.querySelector('[data-group="People"]') as HTMLElement).getAllByRole("listitem")[0];
    act(() => void fireEvent.click(within(row).getAllByRole("button")[0]));
    const filter = api.filters.at(-1);
    expect(filter?.test(photo("x", { keywords: ["People|Anna"] }))).toBe(true);
    expect(filter?.test(photo("p1"))).toBe(false);
  });

  it("merges one person into the next clicked", async () => {
    await scanned();
    mount();
    const rows = () => within(document.querySelector('[data-group="Unnamed"]') as HTMLElement).queryAllByRole("listitem");
    act(() => void fireEvent.click(within(rows()[1]).getByTitle(/Merge this person into another/)));
    expect(screen.getByText("Merge Unnamed into…")).toBeTruthy();
    await act(async () => void fireEvent.click(within(rows()[0]).getAllByRole("button")[0]));
    sync();
    expect(rows()).toHaveLength(1);
    expect(rows()[0].querySelector("[data-detail]")?.textContent).toBe("4");
  });

  it("sets an unnamed person aside from the row's ✕, and offers to restore them", async () => {
    await scanned();
    mount();
    const row = within(document.querySelector('[data-group="Unnamed"]') as HTMLElement).getAllByRole("listitem")[0];
    await act(async () => void fireEvent.click(within(row).getByTitle(/Set this person aside/)));
    sync();
    const aside = document.querySelector('[data-group="Set aside"]') as HTMLElement;
    expect(aside).toBeTruthy();
    await act(async () => void fireEvent.click(within(aside).getByRole("button", { name: "Restore" })));
    sync();
    expect(document.querySelector('[data-group="Set aside"]')).toBeNull();
  });

  it("shows the faces of the person clicked and takes a wrong one out", async () => {
    await scanned();
    mount();
    const row = within(document.querySelector('[data-group="Unnamed"]') as HTMLElement).getAllByRole("listitem")[0];
    act(() => void fireEvent.click(within(row).getAllByRole("button")[0]));
    const faces = document.querySelector("[data-section]") as HTMLElement;
    expect(faces.getAttribute("data-section")).toBe("Unnamed: 3 faces");
    const remove = within(faces).getAllByTitle("Not this person: take this face out of the group.");
    expect(remove).toHaveLength(3);
    expect(remove[0].getAttribute("data-variant")).toBe("ghost");
    expect(remove[0].getAttribute("data-size")).toBe("icon");
    await act(async () => void fireEvent.click(remove[0]));
    sync();
    const sizes = people.people.view.unnamed.map((v) => v.faces.length);
    expect(sizes.sort()).toEqual([1, 2, 2]);
  });

  it("finds people by name", async () => {
    await scanned();
    await act(async () => void (await people.people.name(people.people.view.unnamed[0].key, "Anna")));
    sync();
    mount();
    fireEvent.change(screen.getByPlaceholderText("Search people…"), { target: { value: "zzz" } });
    expect(document.querySelector('[data-group="People"]')).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Search people…"), { target: { value: "ann" } });
    expect(document.querySelector('[data-group="People"]')).toBeTruthy();
  });
});

describe("scanning what the grid shows", () => {
  it("scans the shown photos that haven't been scanned, and skips the rest", async () => {
    showEach(people, 0, people.ids);
    await act(async () => void (await people.people.scan(["p1"])));
    mount();
    const button = screen.getByRole("button", { name: "Scan all 3 photos shown" });
    expect(button.title).toMatch(/Photos already scanned are skipped/);
    await act(async () => void fireEvent.click(button));
    await vi.waitFor(() => expect(api.notices[0]?.updates.at(-1)?.tone).toBe("success"));
    expect(people.engine.scans).toBe(4);
    sync();
    expect(screen.getByRole("button", { name: "Scan all shown" })).toHaveProperty("disabled", true);
  });
});

describe("removing a name", () => {
  it("offers Remove name on a named row only, and puts the person back under Unnamed", async () => {
    await scanned();
    await act(async () => void (await people.people.name(people.people.view.unnamed[0].key, "Anna")));
    sync();
    mount();
    expect(within(document.querySelector('[data-group="Unnamed"]') as HTMLElement).queryByTitle(/Take this name off/)).toBeNull();
    const row = within(document.querySelector('[data-group="People"]') as HTMLElement).getAllByRole("listitem")[0];
    await act(async () => void fireEvent.click(within(row).getByTitle(/Take this name off/)));
    sync();
    expect(document.querySelector('[data-group="People"]')).toBeNull();
    expect(people.people.view.unnamed).toHaveLength(2);
  });
});

describe("people left out by the minimum", () => {
  async function everyoneOnce() {
    people = peopleRig(4, { minPhotos: 2 });
    attach({ people: people.people, models: modelFiles(api.api.network) });
    showEach(people, 0, ["p1"]);
    showEach(people, 1, ["p2"]);
    showEach(people, 2, ["p3"]);
    await act(async () => void (await people.people.scan(people.ids)));
    ui().setState({ view: people.people.view, prefs: { ...ui().getState().prefs, minPhotos: 2 } });
  }

  it("says how many are left out, never that no faces were found, and how to see them", async () => {
    await everyoneOnce();
    mount();
    expect(screen.queryByText("No faces found.")).toBeNull();
    const text = screen.getByText("3 people seen in fewer than 2 photos");
    expect(text.title).toMatch(/Show unnamed people in at least this many photos/);
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Show them" })));
    expect(api.settings.get("minPhotos")).toBe(1);
  });

  it("says it for one person in the singular, and below a list that has rows", async () => {
    people = peopleRig(4, { minPhotos: 2 });
    attach({ people: people.people, models: modelFiles(api.api.network) });
    showEach(people, 0, ["p1", "p2"]);
    showEach(people, 1, ["p3"]);
    await act(async () => void (await people.people.scan(people.ids)));
    ui().setState({ view: people.people.view, prefs: { ...ui().getState().prefs, minPhotos: 2 } });
    mount();
    expect(document.querySelector('[data-group="Unnamed"]')).toBeTruthy();
    expect(screen.getByText("1 person seen in fewer than 2 photos")).toBeTruthy();
  });

  it("still says no faces found when none were found at all", async () => {
    await act(async () => void (await people.people.scan(["p1"])));
    sync();
    mount();
    expect(screen.getByText("No faces found.")).toBeTruthy();
  });
});
