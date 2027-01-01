// Preferences ▸ People, face data: the dialogue that forgets everything kept, with
// its second choice for the keywords the names wrote.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PHOTO_DATA_KEY, encodePhotoFaces } from "../src/data/photo-faces";
import { activate, deactivate } from "../src/index";
import { PREF_FIELDS } from "../src/prefs";
import { MODEL_VERSION } from "../src/models";
import { TABLE_KEY } from "../src/table";
import { look } from "./support/embeddings";
import { fakeApi, photo, type Rig } from "./support/fake-api";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  deactivate();
});

function keptFor(rig: Rig, ids: string[], person: number): void {
  for (const id of ids) {
    rig.photoData.set(
      `${PHOTO_DATA_KEY}:${id}`,
      encodePhotoFaces({
        model: MODEL_VERSION,
        epoch: "epoch-1",
        width: 100,
        height: 100,
        faces: [{ box: [0, 0, 0.5, 0.5], landmarks: Array(10).fill(0.25), score: 0.9, person, picture: new Uint8Array([1]), embedding: look(0) }],
      }),
    );
  }
}

async function started(): Promise<Rig> {
  const rig = fakeApi([photo("p1", { keywords: ["People|Anna", "holiday"] }), photo("p2", { keywords: ["People|Anna"] }), photo("p3")]);
  keptFor(rig, ["p1", "p2"], 1);
  rig.settings.set(TABLE_KEY, { next: 2, epoch: "epoch-1", written: { "People|Anna": ["p1", "p2"] }, people: [{ id: 1, name: "Anna", ignored: false, form: "hierarchical" }] });
  activate(rig.api);
  await vi.waitFor(() => expect(rig.photoData.size).toBe(2));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  return rig;
}

const forget = async (rig: Rig, ...answers: (string | null)[]) => {
  const Settings = rig.settingsPanels[0].component as React.ComponentType;
  render(React.createElement(Settings));
  rig.answers.push(...answers);
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Forget all face data…" })));
};

describe("Preferences ▸ People", () => {
  it("draws every preference beside the Forget action, in one section", async () => {
    const rig = await started();
    const Settings = rig.settingsPanels[0].component as React.ComponentType;
    const { container } = render(React.createElement(Settings));
    for (const field of PREF_FIELDS) expect(container.textContent, field.label).toContain(field.label);
    expect(screen.getByRole("button", { name: "Forget all face data…" })).toBeTruthy();
  });

  it("writes a changed preference to the extension's settings", async () => {
    const rig = await started();
    const Settings = rig.settingsPanels[0].component as React.ComponentType;
    render(React.createElement(Settings));
    act(() => void fireEvent.change(screen.getByLabelText("Same-person threshold"), { target: { value: "0.5" } }));
    expect(rig.settings.get("threshold")).toBe(0.5);
  });
});

describe("Forget all face data", () => {
  it("is its own section of the preferences, with a tooltip saying what it deletes", async () => {
    const rig = await started();
    expect(rig.settingsPanels.map((s) => s.title)).toEqual(["People"]);
    const Settings = rig.settingsPanels[0].component as React.ComponentType;
    render(React.createElement(Settings));
    expect(screen.getByRole("button", { name: "Forget all face data…" }).title).toMatch(/Your photos are untouched/);
  });

  it("asks once, in core's own choice dialogue, with the safer choice last (the default) and Cancel", async () => {
    const rig = await started();
    await forget(rig, null);
    expect(rig.choices).toHaveLength(1);
    expect(rig.choices[0].title).toBe("Forget all face data");
    expect(rig.choices[0].message).toMatch(/can't be undone/);
    expect(rig.choices[0].choices.map((c) => c.label)).toEqual(["Forget faces and keywords", "Forget faces"]);
    expect(rig.choices[0].choices.every((c) => (c as { danger?: boolean }).danger === true)).toBe(true);
    expect(rig.asked).toHaveLength(0);
    expect(rig.photoData.size).toBe(2);
  });

  it("builds no dialogue of its own", async () => {
    const rig = await started();
    await forget(rig, null);
    expect(rig.dialogs).toBe(0);
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("Forget faces deletes every photo's faces and the table and leaves the keywords", async () => {
    const rig = await started();
    await forget(rig, "faces");
    await vi.waitFor(() => expect(rig.photoData.size).toBe(0));
    expect(rig.settings.get(TABLE_KEY)).toMatchObject({ next: 2, people: [] });
    expect((rig.settings.get(TABLE_KEY) as { epoch: string }).epoch).not.toBe("epoch-1");
    expect(rig.catalog.keywords("p1")).toEqual(["People|Anna", "holiday"]);
    expect(rig.notices.at(-1)?.options).toMatchObject({ message: "Forgot all face data.", tone: "success" });
  });

  it("Forget faces and keywords also removes what People wrote, and only that, as one undo step", async () => {
    const rig = await started();
    await forget(rig, "faces-and-keywords");
    await vi.waitFor(() => expect(rig.photoData.size).toBe(0));
    expect(rig.catalog.keywords("p1")).toEqual(["holiday"]);
    expect(rig.catalog.keywords("p2")).toEqual([]);
    expect(rig.groups).toContain("removal of the People keywords");
    expect(rig.notices.at(-1)?.options.message).toBe("Forgot all face data and removed the People keywords.");
  });
});

describe("Take faces out of the project history", () => {
  const press = async (rig: Rig, ...answers: Rig["historyAnswers"]) => {
    render(React.createElement(rig.settingsPanels[0].component as React.ComponentType));
    rig.historyAnswers.push(...answers);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Take faces out of the project history…" })));
    return rig.notices.at(-1)?.options;
  };

  it("asks for the faces only, leaves the ones kept here, and says how many versions changed", async () => {
    const rig = await started();
    expect(await press(rig, { versions: 3, removed: true })).toMatchObject({ message: "Took the faces out of 3 saved versions.", tone: "success" });
    expect(rig.historyAsks).toEqual([PHOTO_DATA_KEY]);
    expect(rig.photoData.size).toBe(2);
  });

  it("says so when no version holds any, and nothing after a no", async () => {
    const rig = await started();
    expect(await press(rig, { versions: 0, removed: false })).toMatchObject({ message: "No saved version of this project holds faces." });
    cleanup();
    const before = rig.notices.length;
    await press(rig, { versions: 2, removed: false });
    expect(rig.notices).toHaveLength(before);
  });

  it("says why it failed", async () => {
    const rig = await started();
    expect(await press(rig, new Error("This project is open read-only."))).toMatchObject({ message: "This project is open read-only.", tone: "error" });
  });

  it("is named by Forget, which doesn't reach saved versions", async () => {
    const rig = await started();
    await forget(rig, null);
    expect(rig.choices[0].message).toContain("Take faces out of the project history");
    expect(rig.historyAsks).toEqual([]);
  });
});
