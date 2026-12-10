import { describe, expect, it } from "vitest";
import { exampleLanguage, exampleUri } from "./languages";

describe("exampleLanguage", () => {
  it.each([
    ["KQL", "kql"],
    ["kql", "kql"],
    ["ES|QL", "esql"],
    ["Kibana KQL", "kuery"],
    ["YARA-L 2.0", "yaral"],
    ["SPL", "spl"],
    ["Lucene", "lucene"],
    ["falco", "falco"],
  ])("%s → %s", (name, id) => {
    expect(exampleLanguage(name)).toBe(id);
  });

  it("is null for a language the server does not analyse", () => {
    expect(exampleLanguage("Sigma")).toBeNull();
    expect(exampleLanguage("")).toBeNull();
    expect(exampleLanguage(undefined)).toBeNull();
  });

  it("opens each example under its own URI", () => {
    expect(exampleUri("u", 2, "kql")).toBe(
      "inmemory:///explorer/examples/u/2.kql",
    );
  });
});
