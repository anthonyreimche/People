// A stand-in Safelight API for unit tests, over real React and zustand. It has
// only what this extension uses: reading any other member throws, naming it,
// so a test shows what to add here when the extension starts using more.
//
// The catalogue is a zustand store whose keyword writes are real; photo data,
// settings and the kit's controls are plain. The kit's controls are elements
// that keep the props a test drives: ListRow draws its label, detail and
// actions, Button its title and disabled.

import * as React from "react";
import { act } from "@testing-library/react";
import { createRoot } from "react-dom/client";
import { create } from "zustand";
import type {
  ConfirmDialogOptions,
  CachedFile,
  CachedFileSpec,
  CatalogPhoto,
  GridFilterContribution,
  GridMenuItemContribution,
  ListRowProps,
  NoticeOptions,
  PanelContribution,
  SafelightAPI,
  SettingsContribution,
  ThumbnailBadgeContribution,
} from "../../src/safelight";
import en from "../../locales/en.json";

export interface Notice {
  options: NoticeOptions;
  updates: Partial<NoticeOptions>[];
  closed: boolean;
}

export interface Rig {
  api: SafelightAPI;
  panels: PanelContribution[];
  badges: ThumbnailBadgeContribution[];
  menu: GridMenuItemContribution[];
  /** Every grid filter registered, the last one in force. */
  filters: GridFilterContribution[];
  settingsPanels: SettingsContribution[];
  stylesheets: { id: string; css: string }[];
  notices: Notice[];
  /** The photos' catalogue; `set` replaces it. */
  catalog: { photos: CatalogPhoto[]; set(photos: CatalogPhoto[]): void; selected(ids: string[]): void; keywords(id: string): string[] };
  /** What is kept with each photo, by "key:photoId". */
  /** What is kept on this computer, by "<key>:<photo id>". */
  photoData: Map<string, Uint8Array>;
  /** The keys asked to be taken out of the project's history, and what Safelight
   *  answers next, in order. */
  historyAsks: string[];
  historyAnswers: ({ versions: number; removed: boolean } | Error)[];
  settings: Map<string, unknown>;
  /** Fires the extension's settings listeners as another window's change would. */
  changeSetting(key: string, value: unknown): void;
  /** Files Safelight keeps for the extension, by name, and whether each is kept. */
  files: Map<string, { spec: CachedFileSpec; kept: boolean; downloads: number }>;
  /** Each confirm dialogue asked, and the answers to give next, in order. */
  asked: ConfirmDialogOptions[];
  answers: (boolean | string | null)[];
  /** Each choice dialogue asked. */
  choices: { title: string; message: string; choices: readonly { value: string; label: string }[] }[];
  /** The undo steps keyword writes were grouped into, by label. */
  groups: string[];
  /** Dialogues opened through ui.openDialog, mounted in the document. */
  dialogs: number;
  /** Frames the renderer hands out, by photo id. */
  /** Every renderPhotoFloatFrame call made. */
  renders: { id: string; params: unknown; options: unknown }[];
  frames: Map<string, { data: Float32Array; width: number; height: number }>;
  /** Every key the extension asked api.i18n for, in any language. */
  askedKeys: Set<string>;
}

/** A locale file's message: text, or plural forms picked by `count`. */
export type Message = string | Readonly<{ other: string } & Partial<Record<string, string>>>;

/** Fills `{name}` placeholders and picks a plural form the way core does. */
function format(message: Message, values: Readonly<Record<string, string | number>> | undefined, language: string): string {
  const count = values?.count;
  const text =
    typeof message === "string"
      ? message
      : typeof count === "number"
        ? (message[`=${count}`] ?? message[new Intl.PluralRules(language).select(count)] ?? message.other)
        : message.other;
  return text.replace(/\{(\w+)\}/g, (token, name: string) => (values?.[name] === undefined ? token : String(values[name])));
}

export const photo = (id: string, extra: Partial<CatalogPhoto> = {}): CatalogPhoto =>
  ({ id, filename: `${id}.jpg`, keywords: [], thumbnailUrl: `blob:${id}`, dateImported: Date.now(), ...extra }) as CatalogPhoto;

export function fakeApi(
  photos: CatalogPhoto[] = [],
  {
    language = "en",
    messages = {},
  }: {
    language?: string;
    /** The language's locale file; a key it lacks falls back to en.json, then to the key. */
    messages?: Readonly<Record<string, Message>>;
  } = {},
): Rig {
  const askedKeys = new Set<string>();
  const english: Readonly<Record<string, Message>> = en;
  const t = (key: string, values?: Readonly<Record<string, string | number>>): string => {
    askedKeys.add(key);
    return format(messages[key] ?? english[key] ?? key, values, language);
  };
  const panels: PanelContribution[] = [];
  const badges: ThumbnailBadgeContribution[] = [];
  const menu: GridMenuItemContribution[] = [];
  const filters: GridFilterContribution[] = [];
  const settingsPanels: SettingsContribution[] = [];
  const stylesheets: { id: string; css: string }[] = [];
  const notices: Notice[] = [];
  const photoData = new Map<string, Uint8Array>();
  const historyAsks: Rig["historyAsks"] = [];
  const historyAnswers: Rig["historyAnswers"] = [];
  const settings = new Map<string, unknown>();
  const listeners = new Set<(key: string, value: unknown) => void>();
  const files = new Map<string, { spec: CachedFileSpec; kept: boolean; downloads: number }>();
  const asked: ConfirmDialogOptions[] = [];
  const answers: (boolean | string | null)[] = [];
  const choices: { title: string; message: string; choices: readonly { value: string; label: string }[] }[] = [];
  const groups: string[] = [];
  const state = { dialogs: 0 };
  const renders: { id: string; params: unknown; options: unknown }[] = [];
  const frames = new Map<string, { data: Float32Array; width: number; height: number }>();

  const catalog = create<{
    photos: CatalogPhoto[];
    selectedIds: Set<string>;
    addKeywords(ids: string[], keywords: string[]): Promise<void>;
    removeKeywords(ids: string[], keywords: string[]): Promise<void>;
  }>()((set, get) => ({
    photos,
    selectedIds: new Set<string>(),
    addKeywords: async (ids, keywords) =>
      set({ photos: get().photos.map((p) => (ids.includes(p.id) ? { ...p, keywords: [...new Set([...p.keywords, ...keywords])] } : p)) }),
    removeKeywords: async (ids, keywords) =>
      set({ photos: get().photos.map((p) => (ids.includes(p.id) ? { ...p, keywords: p.keywords.filter((k) => !keywords.includes(k)) } : p)) }),
  }));

  function cachedFile(spec: CachedFileSpec): CachedFile {
    const entry = files.get(spec.name) ?? { spec, kept: false, downloads: 0 };
    files.set(spec.name, entry);
    return {
      status: async () => (entry.kept ? "ready" : "missing"),
      download: async (opts) => {
        entry.downloads++;
        opts?.onProgress?.(spec.bytes ?? 1, spec.bytes ?? 1);
        entry.kept = true;
      },
      load: async () => {
        if (!entry.kept) throw new Error("not downloaded");
        return new ArrayBuffer(8);
      },
      remove: async () => void (entry.kept = false),
    };
  }

  const useTargetPhotos = () => {
    const all = catalog((s) => s.photos);
    const selected = catalog((s) => s.selectedIds);
    return React.useMemo(() => all.filter((p) => selected.has(p.id)), [all, selected]);
  };

  const ListRow = (p: ListRowProps) =>
    React.createElement(
      "li",
      { "data-selected": p.selected ? "true" : "false", "data-current": p.current ? "true" : "false" },
      React.createElement("button", { onClick: p.onClick, title: p.title }, p.label, React.createElement("span", { "data-detail": "" }, p.detail)),
      p.leading,
      ...(p.actions ?? []).map((a) => React.createElement("button", { key: a.label, title: a.title ?? a.label, onClick: a.onClick }, a.label)),
      p.onRemove ? React.createElement("button", { title: p.removeLabel ?? "Remove", onClick: p.onRemove }, "✕") : null,
    );

  const members = {
    version: 1,
    extensionId: "people",
    react: React,
    assetUrl: (path: string) => `app://ext/${path}`,
    registerStylesheet: (c: { id: string; css: string }) => void stylesheets.push(c),
    registerSettings: (c: SettingsContribution) => void settingsPanels.push(c),
    registerPanel: (c: PanelContribution) => void panels.push(c),
    registerThumbnailBadge: (c: ThumbnailBadgeContribution) => void badges.push(c),
    registerGridMenuItem: (c: GridMenuItemContribution) => void menu.push(c),
    registerGridFilter: (c: GridFilterContribution) => void filters.push(c),
    i18n: {
      t,
      useT: () => t,
      language: () => language,
      useLanguage: () => language,
      onChange: () => () => {},
    },
    components: {
      Dialog: ({ title, children, footer, onSubmit }: { title?: React.ReactNode; children?: React.ReactNode; footer?: React.ReactNode; onSubmit?(): void }) =>
        React.createElement("div", { role: "dialog", "aria-label": String(title), "data-submit": onSubmit ? "yes" : "no" }, children, footer),
      ThumbnailBadge: ({ children, title }: { children?: React.ReactNode; title?: string }) => React.createElement("span", { "data-badge": "", title }, children) },
    network: { cachedFile },
    stores: { create, useCatalogStore: catalog },
    settings: {
      get: <T,>(key: string, fallback: T): T => (settings.has(key) ? (settings.get(key) as T) : fallback),
      set: (key: string, value: unknown) => {
        settings.set(key, value);
        for (const l of listeners) l(key, value);
      },
      onChange: (cb: (key: string, value: unknown) => void) => {
        listeners.add(cb);
        return () => void listeners.delete(cb);
      },
    },
    catalog: {
      // As core's, from 3.3.1.
      contentsRevision: ({ fileRevision }: { fileRevision?: string }) => (fileRevision?.includes(".") ? fileRevision : undefined),
      getLook: async (id: string) => ({ params: { look: id }, paramBag: { bag: id } }),
      useTargetPhotos,
      useVisiblePhotos: () => catalog((s) => s.photos),
      groupUndo: async <T,>(label: string, run: () => T | Promise<T>) => {
        groups.push(label);
        return run();
      },
    },
    develop: {
      // No getPhotoData or putPhotoData: what those keep goes into the project's history.
      getLocalPhotoData: async (key: string, id: string) => photoData.get(`${key}:${id}`) ?? null,
      removeLocalPhotoDataFromHistory: async (key: string) => {
        historyAsks.push(key);
        const answer = historyAnswers.shift() ?? { versions: 0, removed: false };
        if (answer instanceof Error) throw answer;
        return answer;
      },
      putLocalPhotoData: (key: string, data: Uint8Array | null, id: string) => void (data ? photoData.set(`${key}:${id}`, data) : photoData.delete(`${key}:${id}`)),
      renderPhotoFloatFrame: async (id: string, params: unknown, options: unknown) => {
        renders.push({ id, params, options });
        return frames.get(id) ?? null;
      },
    },
    ui: {
      tokens: new Proxy({}, { get: (_, k) => `var(--${String(k)})` }),
      notify: (options: string | NoticeOptions) => {
        const n: Notice = { options: typeof options === "string" ? { message: options } : options, updates: [], closed: false };
        notices.push(n);
        return { update: (next: Partial<NoticeOptions>) => void n.updates.push(next), close: () => void (n.closed = true) };
      },
      Button: ({ children, onClick, disabled, title, variant, size, className, "aria-label": ariaLabel }: { children?: React.ReactNode; onClick?: () => void; disabled?: boolean; title?: string; variant?: string; size?: string; className?: string; "aria-label"?: string }) =>
        React.createElement("button", { onClick, disabled, title, className, "aria-label": ariaLabel, "data-variant": variant, "data-size": size }, children),
      Stack: ({ children, gap = 8 }: { children?: React.ReactNode; gap?: number }) => React.createElement("div", { "data-stack": gap }, children),
      Field: ({ label, children }: { label?: React.ReactNode; children?: React.ReactNode }) => React.createElement("div", null, React.createElement("span", null, label), children),
      Section: ({ title, children }: { title: React.ReactNode; children?: React.ReactNode }) => React.createElement("section", { "data-section": String(title) }, children),
      NumberInput: ({ value, onChange, "aria-label": label }: { value: number; onChange(v: number): void; "aria-label"?: string }) => React.createElement("input", { type: "number", value, "aria-label": label, onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(Number(e.target.value)) }),
      Select: ({ value, onChange, options, ariaLabel }: { value: string; onChange(v: string): void; options?: { value: string; label: string }[]; ariaLabel?: string }) => React.createElement("select", { value, "aria-label": ariaLabel, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange(e.target.value) }, ...(options ?? []).map((o) => React.createElement("option", { key: o.value, value: o.value }, o.label))),
      Toggle: ({ checked, onChange, ariaLabel }: { checked: boolean; onChange(v: boolean): void; ariaLabel?: string }) => React.createElement("input", { type: "checkbox", checked, "aria-label": ariaLabel, onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.checked) }),
      Checkbox: ({ checked, onChange, label }: { checked: boolean | "mixed"; onChange(v: boolean): void; label?: React.ReactNode }) =>
        React.createElement("label", null, React.createElement("input", { type: "checkbox", checked: checked === true, onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.checked) }), label),
      confirmDialog: async (options: ConfirmDialogOptions) => {
        asked.push(options);
        return answers.length ? (answers.shift() as boolean) : false;
      },
      choiceDialog: async (options: { title: string; message: string; choices: readonly { value: string; label: string }[] }) => {
        choices.push(options);
        return answers.length ? (answers.shift() as string | null) : null;
      },
      openDialog: (component: React.ComponentType<{ close(): void }>) => {
        state.dialogs++;
        const host = document.createElement("div");
        document.body.appendChild(host);
        const close = () => {
          host.remove();
          state.dialogs--;
        };
        const root = createRoot(host);
        act(() => root.render(React.createElement(component, { close })));
        return close;
      },
      Text: ({ children, title }: { children?: React.ReactNode; title?: string }) => React.createElement("p", { title }, children),
      TextInput: ({ value, onChange, placeholder }: { value: string; onChange(v: string): void; placeholder?: string }) =>
        React.createElement("input", { value, placeholder, onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value) }),
      List: ({ children }: { children?: React.ReactNode }) => React.createElement("ul", null, children),
      ListGroup: ({ title, children }: { title: React.ReactNode; children?: React.ReactNode }) => React.createElement("section", { "data-group": String(title) }, children),
      ListRow,
      ProgressBar: ({ value }: { value?: number }) => React.createElement("progress", { value }),
      Callout: ({ children }: { children?: React.ReactNode }) => React.createElement("div", { role: "alert" }, children),
      Badge: ({ children, onRemove }: { children?: React.ReactNode; onRemove?(): void }) => React.createElement("span", { "data-chip": "" }, children, onRemove ? React.createElement("button", { title: "chip-remove", onClick: onRemove }, "✕") : null),
    },
  };

  return {
    api: strict(members, "api") as unknown as SafelightAPI,
    panels,
    badges,
    menu,
    filters,
    settingsPanels,
    stylesheets,
    notices,
    catalog: {
      get photos() {
        return catalog.getState().photos;
      },
      set: (next) => catalog.setState({ photos: next }),
      selected: (ids) => catalog.setState({ selectedIds: new Set(ids) }),
      keywords: (id) => catalog.getState().photos.find((p) => p.id === id)?.keywords ?? [],
    },
    photoData,
    historyAsks,
    historyAnswers,
    settings,
    changeSetting: (key, value) => {
      settings.set(key, value);
      for (const l of listeners) l(key, value);
    },
    files,
    frames,
    renders,
    asked,
    answers,
    choices,
    groups,
    askedKeys,
    get dialogs() {
      return state.dialogs;
    },
  };
}

/** Wraps a plain object so reading a member it lacks throws, naming the member. */
function strict<T extends object>(target: T, path: string): T {
  return new Proxy(target, {
    get(obj, key, receiver) {
      if (typeof key === "symbol" || key === "then" || key === "toJSON") return Reflect.get(obj, key, receiver);
      if (!(key in obj)) throw new Error(`The fake API has no ${path}.${key}. Add it to test/support/fake-api.ts.`);
      const value: unknown = Reflect.get(obj, key, receiver);
      const isPlainObject = typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
      return isPlainObject && key !== "react" && key !== "tokens" ? strict(value, `${path}.${key}`) : value;
    },
  });
}
