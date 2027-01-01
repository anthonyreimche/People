import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PREF_FIELDS } from "../src/prefs";

const readme = readFileSync(resolve(__dirname, "../README.md"), "utf8");
const section = (from: string, to: string) => readme.split(`## ${from}`)[1]?.split(`## ${to}`)[0] ?? "";

describe("the README", () => {
  it("names every control the panel shows", () => {
    const howTo = section("How to use it", "Preferences");
    for (const control of ["Scan", "Cancel", "Unnamed", "People", "Merge", "Not this person", "Set aside", "Restore", "Clear person filter", "Scan for faces", "Remove name", "Scan all"]) {
      expect(howTo, control).toContain(control);
    }
  });

  it("names every preference the extension registers", () => {
    const prefs = section("Preferences", "Things to know");
    for (const field of PREF_FIELDS) expect(prefs, field.label).toContain(`**${field.label}**`);
  });

  it("has a Privacy section that says nothing leaves the computer", () => {
    const privacy = section("Privacy", "How to use it");
    expect(privacy).toMatch(/runs on this computer/);
    expect(privacy).toMatch(/never uploaded/);
    expect(privacy).toMatch(/downloaded once/);
  });

  it("says in Privacy what is kept, where it lies, and what goes along with a shared history", () => {
    const privacy = section("Privacy", "How to use it");
    for (const said of [".safelight/local-blobs/", "small picture", "128 numbers", "settings on this computer", "history never holds faces", "1.2 or earlier do hold them", "can't be called back", "synced drive"])
      expect(privacy, said).toContain(said);
    expect(privacy).toContain("**Take faces out of the project history**");
  });

  it("says in Privacy how to forget everything", () => {
    expect(section("Privacy", "How to use it")).toMatch(/Forget all face data/);
  });

  it("keeps other programs' names to the credits", () => {
    const body = readme.split("## Credits and licence")[0];
    expect(body).not.toMatch(/darktable|Ansel|Lightroom|digiKam|Picasa|Google Photos|Apple Photos|Adobe/i);
  });
});
