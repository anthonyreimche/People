// What activate() registers, and the pieces it wires: the panel, the badge, the
// grid menu item, the grid filter and the preferences, all under the manifest's id.

import { act, cleanup, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";
import manifest from "../safelight.json";
import { BADGE_ID, MENU_ID, PANEL_ID, STYLESHEET_ID, activate, deactivate, hostFor } from "../src/index";
import { FILTER_ID } from "../src/filter";
import { PREF_FIELDS } from "../src/prefs";
import { ui } from "../src/store";
import { fakeApi, photo } from "./support/fake-api";

afterEach(() => {
  cleanup();
  deactivate();
});

describe("activate", () => {
  it("registers the panel in the Library, beside Keywords", () => {
    const rig = fakeApi();
    activate(rig.api);
    expect(rig.panels).toHaveLength(1);
    expect(rig.panels[0]).toMatchObject({ id: PANEL_ID, title: "People", modules: ["library"], defaultDock: { module: "library", direction: "left" } });
  });

  it("names everything under the manifest's id", () => {
    for (const id of [PANEL_ID, STYLESHEET_ID, BADGE_ID, MENU_ID, FILTER_ID]) expect(id.startsWith(`${manifest.id}.`)).toBe(true);
    expect(manifest.id).toBe("people");
  });

  it("is built for Safelight 3.2.11, which has the model download and reads its translations", () => {
    expect(manifest.minAppVersion).toBe("3.2.11");
    expect(manifest.license).toBe("GPL-3.0-or-later");
    expect(manifest.version).toBe("1.2.2");
  });

  it("registers preferences for every taste, each with its usual choice", () => {
    const rig = fakeApi();
    activate(rig.api);
    expect(rig.settingsPanels).toHaveLength(1);
    expect(rig.settingsPanels[0].fields).toBe(PREF_FIELDS);
    expect(rig.settingsPanels[0].component).toBeDefined();
    const keys = PREF_FIELDS.map((f) => f.key).sort();
    expect(keys).toEqual(["autoTag", "badge", "keywordForm", "minPhotos", "minScore", "scanOnImport", "threshold"]);
    const byKey = Object.fromEntries(PREF_FIELDS.map((f) => [f.key, f.default]));
    expect(byKey).toMatchObject({ threshold: 0.363, keywordForm: "plain", scanOnImport: false, badge: false });
  });

  it("registers its settings once: Safelight keeps one section per extension, so a second would replace the first", () => {
    const rig = fakeApi();
    activate(rig.api);
    expect(rig.settingsPanels).toHaveLength(1);
    expect(rig.settingsPanels[0].keywords).toContain("forget");
  });

  it("starts with no filter in force and the grid menu item scanning the photos it is given", () => {
    const rig = fakeApi();
    activate(rig.api);
    expect(rig.filters[rig.filters.length - 1].test(photo("a"))).toBe(true);
    const item = rig.menu[0];
    expect(typeof item.label === "function" ? item.label(["a", "b"]) : item.label).toBe("Scan 2 photos for faces");
    expect(typeof item.label === "function" ? item.label(["a"]) : item.label).toBe("Scan for faces");
  });

  it("styles the panel from the theme's tokens, not colours of its own", () => {
    const rig = fakeApi();
    activate(rig.api);
    const css = rig.stylesheets.find((s) => s.id === STYLESHEET_ID)?.css ?? "";
    expect(css).toContain("var(--");
    expect(css).not.toMatch(/#[0-9a-f]{3,6}\b|rgba?\(/i);
  });
});

describe("a photo whose file was saved again", () => {
  it("is told by what Safelight says of its contents, not of a file read again unchanged", () => {
    const rig = fakeApi([photo("p1"), photo("p2")]);
    const host = hostFor(rig.api);
    expect(host.contentsRevision("p1")).toBeUndefined();
    const change = (fileRevision: string) => rig.catalog.set(rig.catalog.photos.map((p) => (p.id === "p1" ? { ...p, fileRevision } : p)));
    change("c7028d94d949fde5");
    expect(host.contentsRevision("p1")).toBeUndefined();
    change("05bc46639c409371.mybb2exm");
    expect(host.contentsRevision("p1")).toBe("05bc46639c409371.mybb2exm");
    expect(host.contentsRevision("p2")).toBeUndefined();
    expect(host.contentsRevision("gone")).toBeUndefined();
  });

  it("is left as it was on a Safelight that can't tell", () => {
    const rig = fakeApi([photo("p1", { fileRevision: "05bc46639c409371.mybb2exm" } as object)]);
    const catalog = { ...rig.api.catalog, contentsRevision: undefined };
    expect(hostFor({ ...rig.api, catalog } as typeof rig.api).contentsRevision("p1")).toBeUndefined();
  });
});

describe("the badge", () => {
  it("is off until the preference turns it on, and marks photos with unnamed faces", () => {
    const rig = fakeApi([photo("p1")]);
    activate(rig.api);
    const Badge = rig.badges[0].component;
    act(() => ui().setState({ view: { ...ui().getState().view, unnamedFaces: new Map([["p1", 2]]) } }));
    const { container } = render(React.createElement(Badge, { photo: photo("p1") }));
    expect(container.querySelector("[data-badge]")).toBeNull();
    act(() => rig.changeSetting("badge", true));
    expect(container.querySelector("[data-badge]")?.textContent).toBe("☺ 2");
    expect(container.querySelector("[data-badge]")).toHaveProperty("title", "2 faces without a name");
  });

  it("marks nothing on a photo without unnamed faces", () => {
    const rig = fakeApi([photo("p1")]);
    rig.settings.set("badge", true);
    activate(rig.api);
    const Badge = rig.badges[0].component;
    const { container } = render(React.createElement(Badge, { photo: photo("p1") }));
    expect(container.querySelector("[data-badge]")).toBeNull();
  });
});

describe("the settings the window watches", () => {
  it("reads a preference as it changes", () => {
    const rig = fakeApi([photo("p1")]);
    activate(rig.api);
    expect(ui().getState().prefs.badge).toBe(false);
    rig.changeSetting("badge", true);
    expect(ui().getState().prefs.badge).toBe(true);
    rig.changeSetting("threshold", 0.5);
    expect(ui().getState().prefs.threshold).toBe(0.5);
  });
});
