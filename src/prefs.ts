// People, a Safelight extension (GPL-3.0-or-later).
// The extension's preferences (Preferences ▸ Extensions ▸ People): each a taste
// or a trade-off, with the usual choice as its default.

import { SFACE_THRESHOLD } from "./cluster";
import type { SettingsField } from "./safelight";

export type { KeywordForm } from "./table";
import type { KeywordForm } from "./table";

export interface Prefs {
  /** How alike two faces must look, 0..1, to be one person. */
  threshold: number;
  keywordForm: KeywordForm;
  scanOnImport: boolean;
  badge: boolean;
  /** Whether a new face that matches a named person is given their keyword. */
  autoTag: boolean;
  /** People who appear in fewer photos than this are left out of the list. */
  minPhotos: number;
  /** The least score the finder gives a face, 0..1, for it to be kept. */
  minScore: number;
}

export const DEFAULT_PREFS: Prefs = {
  threshold: SFACE_THRESHOLD,
  keywordForm: "plain",
  scanOnImport: false,
  badge: false,
  autoTag: true,
  minPhotos: 2,
  minScore: 0.8,
};

/** The keyword a person's name is written as, in the "People|Name" form the
 *  hierarchical keyword panel reads as a branch, or the name alone. */
export const KEYWORD_ROOT = "People";

export const PREF_FIELDS: SettingsField[] = [
  {
    key: "threshold",
    label: "Same-person threshold",
    hint: "How alike two faces must look to be grouped. Lower groups more, and mixes people up more.",
    type: "number",
    default: DEFAULT_PREFS.threshold,
    min: 0.2,
    max: 0.7,
    step: 0.01,
  },
  {
    key: "minScore",
    label: "Face confidence",
    hint: "How sure the finder must be that it is a face. Applies to photos scanned from now on.",
    type: "number",
    default: DEFAULT_PREFS.minScore,
    min: 0.5,
    max: 0.95,
    step: 0.01,
  },
  {
    key: "keywordForm",
    label: "Keyword for a name",
    hint: "Hierarchical Keywording reads the plain name and files it in its own tree. Choose People|Name for tools that read the | as a path.",
    type: "select",
    default: DEFAULT_PREFS.keywordForm,
    options: [
      { value: "plain", label: "Name" },
      { value: "hierarchical", label: `${KEYWORD_ROOT}|Name` },
    ],
  },
  { key: "autoTag", label: "Keyword new faces that match a named person", type: "boolean", default: DEFAULT_PREFS.autoTag },
  { key: "scanOnImport", label: "Scan photos as they are imported", type: "boolean", default: DEFAULT_PREFS.scanOnImport },
  { key: "badge", label: "Mark photos with unnamed faces in the grid", type: "boolean", default: DEFAULT_PREFS.badge },
  {
    key: "minPhotos",
    label: "Show unnamed people in at least this many photos",
    type: "number",
    default: DEFAULT_PREFS.minPhotos,
    min: 1,
    max: 20,
    step: 1,
  },
];

export function readPrefs(get: <T>(key: string, fallback: T) => T): Prefs {
  const d = DEFAULT_PREFS;
  const number = (key: keyof Prefs, lo: number, hi: number): number => {
    const v = get<unknown>(key, d[key]);
    return typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : (d[key] as number);
  };
  const form = get<unknown>("keywordForm", d.keywordForm);
  return {
    threshold: number("threshold", 0.2, 0.7),
    minScore: number("minScore", 0.5, 0.95),
    keywordForm: form === "hierarchical" ? "hierarchical" : "plain",
    autoTag: get<unknown>("autoTag", d.autoTag) !== false,
    scanOnImport: get<unknown>("scanOnImport", d.scanOnImport) === true,
    badge: get<unknown>("badge", d.badge) === true,
    minPhotos: Math.round(number("minPhotos", 1, 20)),
  };
}

export function personKeyword(name: string, form: KeywordForm): string {
  const clean = name.trim().replace(/\s*\|\s*/g, " ");
  return form === "plain" ? clean : `${KEYWORD_ROOT}|${clean}`;
}
