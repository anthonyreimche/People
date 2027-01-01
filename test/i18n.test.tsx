// People in the interface's language (Safelight 3.2.11, #326). Its text is keyed
// by the English: the panel, the grid marker, the preferences and the notices
// read it through api.i18n, and what it registers (the panel's title, the grid
// menu item, Preferences ▸ People) Safelight translates under the same keys.
// Every locale file translates every key the extension shows; en.json holds
// only the English plural forms. Undo's step names stay English.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { attach, detach } from "../src/actions";
import { UnnamedBadge } from "../src/Badge";
import { FORGET_TIPS } from "../src/ForgetSettings";
import { activate, deactivate } from "../src/index";
import { modelFiles } from "../src/models";
import { PeoplePanel, TIPS } from "../src/Panel";
import { initRuntime } from "../src/rt";
import type { CatalogPhoto, ThumbnailBadgeProps } from "../src/safelight";
import { resetUi, ui } from "../src/store";
import manifest from "../safelight.json";
import { fakeApi, photo, type Message, type Rig as ApiRig } from "./support/fake-api";
import { rig as peopleRig, showEach, type Rig } from "./support/people-rig";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOCALES = join(ROOT, "locales");
const locale = (code: string): Record<string, Message> => JSON.parse(readFileSync(join(LOCALES, `${code}.json`), "utf8"));
const placeholders = (text: string) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
const forms = (message: Message): string[] => (typeof message === "string" ? [message] : Object.values(message).filter((f): f is string => typeof f === "string"));
const other = (message: Message): string => (typeof message === "string" ? message : message.other);

/** The English keys the source hands to api.i18n as literals: t("…") and the
 *  face models' failure("…"), whose messages reach the panel and notices. */
function literalKeys(): string[] {
  const files = (dir: string): string[] =>
    readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !e.name.endsWith(".d.ts") ? [join(dir, e.name)] : [],
    );
  const keys: string[] = [];
  for (const file of files("src")) {
    const text = readFileSync(join(ROOT, file), "utf8");
    for (const m of text.matchAll(/\b(?:t|failure)\(\s*("(?:[^"\\]|\\.)*")/g)) keys.push(JSON.parse(m[1]));
  }
  return keys;
}

let api: ApiRig;
let people: Rig;

async function mountPanel(options: Parameters<typeof fakeApi>[1] = {}) {
  URL.createObjectURL = vi.fn(() => "blob:face");
  URL.revokeObjectURL = vi.fn();
  api = fakeApi(["p1", "p2", "p3", "p4"].map((id) => photo(id)), options);
  initRuntime(api.api);
  people = peopleRig(4);
  await people.people.refreshView();
  attach({ people: people.people, models: modelFiles(api.api.network) });
  ui().setState({ view: people.people.view });
  return render(React.createElement(PeoplePanel));
}

const sync = () => act(() => ui().setState({ view: people.people.view }));

async function scanned() {
  showEach(people, 0, ["p1", "p2", "p3"]);
  showEach(people, 1, ["p3", "p4"]);
  await act(async () => void (await people.people.scan(people.ids)));
  sync();
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  detach();
  resetUi();
  deactivate();
});

/** Every key People shows: what it registers, what its source asks for, and
 *  what the panel, the marker and the preferences ask for in the states they have. */
async function shownKeys(): Promise<Set<string>> {
  const keys = new Set<string>([manifest.name, ...literalKeys(), ...Object.values(TIPS), FORGET_TIPS.open, FORGET_TIPS.history]);

  const reg = fakeApi();
  activate(reg.api);
  for (const p of reg.panels) keys.add(p.title);
  for (const s of reg.settingsPanels) {
    if (s.title) keys.add(s.title);
    for (const f of s.fields ?? []) {
      keys.add(f.label);
      if (f.hint) keys.add(f.hint);
      if (f.type === "select") for (const o of f.options) keys.add(o.label);
    }
  }
  // A function label translates itself; its keys are among those asked.
  for (const item of reg.menu) {
    if (typeof item.label === "string") keys.add(item.label);
    else for (const ids of [["a"], ["a", "b"]]) item.label(ids);
  }
  const Settings = reg.settingsPanels[0].component as React.ComponentType;
  render(React.createElement(Settings));
  for (const k of reg.askedKeys) keys.add(k);
  cleanup();
  deactivate();

  await mountPanel();
  await scanned();
  act(() => api.catalog.selected(["p1"]));
  const first = document.querySelector('[data-group="Unnamed"] li') as HTMLElement;
  act(() => void fireEvent.click(first.querySelector("button") as HTMLElement));
  act(() => void fireEvent.click(screen.getAllByTitle(TIPS.merge)[0]));
  act(() => ui().setState({ scanning: true, download: null, done: 1, total: 2, faces: 1 }));
  act(() => ui().setState({ download: 0.5 }));
  act(() => ui().setState({ scanning: false, download: null, prefs: { ...ui().getState().prefs, badge: true } }));
  const badge = { photo: { id: "p3" } as CatalogPhoto } as ThumbnailBadgeProps;
  render(React.createElement(UnnamedBadge, badge));
  for (const k of api.askedKeys) keys.add(k);
  return keys;
}

describe("People in other languages", () => {
  it("declares the languages it ships, and needs the Safelight that reads them", () => {
    const files = readdirSync(LOCALES).map((f) => f.replace(/\.json$/, "")).sort();
    expect([...manifest.languages.available].sort()).toEqual(files);
    expect(manifest.minAppVersion).toBe("3.4.0");
  });

  it("translates every key it shows, in every language, with the same placeholders", async () => {
    const keys = [...(await shownKeys())].sort();
    for (const code of manifest.languages.available.filter((c) => c !== "en")) {
      const table = locale(code);
      expect(keys.filter((k) => !(k in table)), `${code} is missing`).toEqual([]);
      expect(Object.keys(table).filter((k) => !keys.includes(k)), `${code} has unused`).toEqual([]);
      for (const k of keys) {
        expect(placeholders(other(table[k])), `${code} ${k}`).toEqual(placeholders(k));
        for (const form of forms(table[k])) for (const p of placeholders(form)) expect(placeholders(k), `${code} ${k}`).toContain(p);
      }
    }
  });

  it("gives English only the plural forms of keys it shows", async () => {
    const keys = await shownKeys();
    for (const [k, message] of Object.entries(locale("en"))) {
      expect(keys.has(k), k).toBe(true);
      expect(typeof message, k).toBe("object");
      expect(other(message), k).toBe(k);
    }
  });

  it("labels the panel in the language in use", async () => {
    const fr = locale("fr");
    await mountPanel({ language: "fr", messages: fr });
    expect(screen.getByRole("button", { name: "Analyser les photos" }).title).toBe(fr[TIPS.scan]);
    expect(screen.getByText("Aucun visage pour l'instant.")).toBeTruthy();
    await scanned();
    expect(document.querySelector('[data-group="Sans nom"]')).toBeTruthy();
    act(() => api.catalog.selected(["p1", "p2"]));
    expect(screen.getByRole("button", { name: "Analyser 2 photos" })).toBeTruthy();
    act(() => api.catalog.selected(["p1"]));
    expect(screen.getByRole("button", { name: "Analyser 1 photo" })).toBeTruthy();
  });

  it("counts in the notice in the language in use", async () => {
    await mountPanel({ language: "de", messages: locale("de") });
    showEach(people, 0, ["p1", "p2"]);
    act(() => api.catalog.selected(["p1", "p2"]));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "2 Fotos scannen" })));
    await vi.waitFor(() => expect(api.notices[0]?.updates.at(-1)?.tone).toBe("success"));
    expect(api.notices[0].options.action?.label).toBe("Abbrechen");
    expect(api.notices[0].updates.at(-1)?.message).toBe("2 Fotos gelesen: 2 Gesichter gefunden.");
  });

  it("names the grid menu item in the language in use, and keeps Undo's step names in English", async () => {
    const zh = fakeApi([], { language: "zh-Hans", messages: locale("zh-Hans") });
    activate(zh.api);
    const item = zh.menu[0];
    expect(typeof item.label === "function" ? item.label(["a", "b"]) : item.label).toBe("扫描 2 张照片中的人脸");
    await mountPanel({ language: "fr", messages: locale("fr") });
    await scanned();
    await act(async () => void (await people.people.name(people.people.view.unnamed[0].key, "Anna")));
    expect(people.groups.at(-1)).toBe("naming of “Anna”");
  });
});
