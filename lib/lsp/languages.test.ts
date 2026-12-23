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
    ["KQL (Kusto)", "kql"],
    ["S1QL 2.0", "s1ql"],
    ["Sigma", "sigma"],
  ])("%s → %s", (name, id) => {
    expect(exampleLanguage(name)).toBe(id);
  });

  it("is null for a language the server does not analyse", () => {
    expect(exampleLanguage("SQL")).toBeNull();
    expect(exampleLanguage("constructor")).toBeNull();
    expect(exampleLanguage("")).toBeNull();
    expect(exampleLanguage(undefined)).toBeNull();
  });

  it("opens each example under its own URI", () => {
    expect(exampleUri("u", 2, "kql")).toBe(
      "inmemory:///explorer/examples/u/2.kql",
    );
  });
});
