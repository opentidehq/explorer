import { describe, expect, it } from "vitest";
import { paletteSections } from "@/lib/explorer/palette";
import {
  AXIOS,
  makeCatalog,
  makeLibrary,
  TICKET,
} from "@/lib/explorer/test-fixtures";

const catalog = makeLibrary();
const section = (title: string, input: string, recent: string[] = []) =>
  paletteSections(catalog, input, recent).find((s) => s.title === title)
    ?.entries ?? [];

describe("the palette", () => {
  it("offers what was open lately, then the views, before anything is typed", () => {
    const sections = paletteSections(catalog, " ", [TICKET, "gone"]);
    expect(sections.map(({ title }) => title)).toEqual([
      "Recently open",
      "Go to",
    ]);
    expect(sections[0]!.entries.map(({ label }) => label)).toEqual([
      "Golden ticket",
    ]);
    const labels = sections[1]!.entries.map(({ label }) => label);
    expect(labels).toContain("Coverage");
    // This library has no telemetry export.
    expect(labels).not.toContain("Visibility");
  });

  it("counts the threats nothing detects, and leaves them out when there are none", () => {
    const work = section("Go to", "").find(({ key }) => key === "undetected");
    expect(work?.note).toBe("2 threats");
    expect(work?.to).toMatchObject({ view: { query: "detection:none" } });
    expect(
      paletteSections(makeCatalog([]), "")[0]!.entries.map(({ key }) => key),
    ).not.toContain("undetected");
  });

  it("finds an object by its name and opens it", () => {
    expect(section("Objects", "axios supply")[0]).toMatchObject({
      key: AXIOS,
      note: "Threat",
      lead: { mark: "rule" },
      to: { open: { kind: "object", id: AXIOS } },
    });
  });

  it("finds a technique by its id or its name", () => {
    for (const text of ["t1059.001", "powershell"]) {
      expect(section("Techniques", text)[0]).toMatchObject({
        label: "T1059.001 Interpreter: PowerShell",
        note: "2 objects",
        to: { open: { kind: "technique", id: "T1059.001" } },
      });
    }
  });

  it("offers the filter a word stands for, an actor's other name too", () => {
    expect(section("Filter the library", "cozy")[0]).toMatchObject({
      label: "actor:APT29",
      note: "4 objects",
      to: { view: { query: "actor:APT29", show: "all" } },
    });
  });

  it("ends with a search of everything, unless nothing matches", () => {
    expect(section("Search", "shell")[0]?.to).toMatchObject({
      view: { query: "shell", show: "all" },
    });
    expect(paletteSections(catalog, "wibble")).toEqual([]);
  });
});
