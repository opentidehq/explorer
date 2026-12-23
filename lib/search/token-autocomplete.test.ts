import { describe, expect, it } from "vitest";
import { parseFilterTokens } from "@/lib/search/filters";
import {
  applySuggestion,
  enterTakes,
  getTokenSuggestions,
} from "@/lib/search/token-autocomplete";
import {
  buildTokenVocabulary,
  enrichTokenVocabulary,
} from "@/lib/search/token-catalog";
import { getQueryParseState } from "@/lib/search/token-grammar";
import type { ExplorerBundle } from "@/lib/opentide/types";

const miniBundle: ExplorerBundle = {
  version: "0.1.0",
  generatedAt: "2026-01-01T00:00:00.000Z",
  models: { threat: {}, objective: {}, signal: {}, rule: {} },
  flatIndex: {},
  chaining: {},
  signals: {},
  summaries: [
    {
      uuid: "a",
      type: "rule",
      name: "Test rule",
      schema: "rule::1.0",
      tlp: "CLEAR",
      status: "STAGING",
      techniques: ["T1059"],
      actors: [],
      relatedCount: 1,
      platforms: ["sentinel"],
    },
    {
      uuid: "b",
      type: "threat",
      name: "Test threat",
      schema: "threat::1.0",
      techniques: [],
      actors: ["APT29"],
      relatedCount: 0,
      platforms: [],
    },
  ],
};

const vocab = buildTokenVocabulary(miniBundle);

describe("getQueryParseState phases", () => {
  it("starts in field phase on empty input", () => {
    const state = getQueryParseState("", 0);
    expect(state.phase).toBe("start");
    expect(state.field).toBeNull();
  });

  it("detects after_field when a complete field name is typed", () => {
    const state = getQueryParseState("type", 4);
    expect(state.phase).toBe("after_field");
    expect(state.field).toBe("type");
  });

  it("detects after_operator inside field:value token", () => {
    const state = getQueryParseState("type:r", 6, vocab);
    expect(state.phase).toBe("after_operator");
    expect(state.field).toBe("type");
    expect(state.partial).toBe("r");
  });

  it("detects after_operator right after colon", () => {
    const state = getQueryParseState("type:", 5);
    expect(state.phase).toBe("after_operator");
    expect(state.partial).toBe("");
  });

  it("detects after_value at end of complete clause value", () => {
    const state = getQueryParseState("type:rule", 9, vocab);
    expect(state.phase).toBe("after_value");
  });

  it("detects after_boolean after AND with trailing space", () => {
    const state = getQueryParseState("type:rule AND ", 14);
    expect(state.phase).toBe("after_boolean");
  });

  it("detects after_field after selecting a field with trailing space", () => {
    const state = getQueryParseState("type ", 5);
    expect(state.phase).toBe("after_field");
    expect(state.field).toBe("type");
  });

  it("tracks quoted value partials", () => {
    const state = getQueryParseState('actor:"APT', 11);
    expect(state.phase).toBe("after_operator");
    expect(state.field).toBe("actor");
    expect(state.partial).toBe("APT");
  });
});

describe("getQueryParseState inside quotes", () => {
  it("knows the clause when the value has spaces", () => {
    const input = 'actor:"Fancy Bear" type:rule';
    const state = getQueryParseState(input, 14);
    expect(state).toMatchObject({
      phase: "after_operator",
      field: "actor",
      partial: "Fancy Bear",
      tokenStart: 0,
      tokenEnd: 18,
    });
    const applied = applySuggestion(input, state, {
      kind: "value",
      label: "Cozy Bear",
      insert: '"Cozy Bear"',
      score: 1,
    });
    expect(applied.next).toBe('actor:"Cozy Bear" type:rule');
  });

  it("splits at any blank space", () => {
    expect(getQueryParseState("type:rule\tplat", 14)).toMatchObject({
      tokenStart: 10,
      partial: "plat",
    });
  });
});

describe("getTokenSuggestions by phase", () => {
  it("suggests only fields at start", () => {
    const { context, suggestions } = getTokenSuggestions("", 0, vocab);
    expect(context.phase).toBe("start");
    expect(suggestions.every((s) => s.kind === "field")).toBe(true);
    expect(suggestions.some((s) => s.label === "type")).toBe(true);
  });

  it("suggests operators after a complete field name", () => {
    const { context, suggestions } = getTokenSuggestions("type", 4, vocab);
    expect(context.phase).toBe("after_field");
    expect(suggestions.every((s) => s.kind === "operator")).toBe(true);
    expect(suggestions.map((s) => s.label)).toEqual([":", "!="]);
  });

  it("offers != only where it excludes something", () => {
    const { suggestions } = getTokenSuggestions("reach", 5, vocab);
    expect(suggestions.map((s) => s.label)).toEqual([":"]);
  });

  it("suggests reach values, not bare relation words", () => {
    const after = getTokenSuggestions("type:rule ", 10, vocab).suggestions;
    expect(
      after.some((s) => s.label === "chain" || s.label === "neighbors"),
    ).toBe(false);
    const values = getTokenSuggestions("reach:", 6, vocab).suggestions;
    expect(values.map((s) => s.label)).toEqual([
      "matches",
      "neighbours",
      "chains",
    ]);
  });

  it("suggests values after field: prefix", () => {
    const { context, suggestions } = getTokenSuggestions("type:r", 6, vocab);
    expect(context.phase).toBe("after_operator");
    expect(suggestions.every((s) => s.kind === "value")).toBe(true);
    expect(suggestions.some((s) => s.label === "rule")).toBe(true);
  });

  it("suggests booleans and fields after a complete clause", () => {
    const { suggestions } = getTokenSuggestions("type:rule ", 10, vocab);
    const kinds = new Set(suggestions.map((s) => s.kind));
    expect(kinds.has("boolean")).toBe(true);
    expect(kinds.has("field")).toBe(true);
  });

  it("does not suggest values when expecting a field", () => {
    const { suggestions } = getTokenSuggestions("plat", 4, vocab);
    expect(suggestions.every((s) => s.kind === "field")).toBe(true);
  });
});

describe("applySuggestion", () => {
  it("inserts field then operator then value in sequence", () => {
    let input = "";
    let cursor = 0;

    const field = getTokenSuggestions(input, cursor, vocab).suggestions.find(
      (s) => s.label === "type",
    )!;
    ({ next: input, cursor } = applySuggestion(
      input,
      getQueryParseState(input, cursor, vocab),
      field,
    ));
    expect(input).toBe("type");

    const op = getTokenSuggestions(input, cursor, vocab).suggestions.find(
      (s) => s.label === ":",
    )!;
    ({ next: input, cursor } = applySuggestion(
      input,
      getQueryParseState(input, cursor, vocab),
      op,
    ));
    expect(input).toBe("type:");

    const value = getTokenSuggestions(input, cursor, vocab).suggestions.find(
      (s) => s.label === "rule",
    )!;
    ({ next: input, cursor } = applySuggestion(
      input,
      getQueryParseState(input, cursor, vocab),
      value,
    ));
    expect(input).toBe("type:rule ");
  });

  it("completes a field followed by a space without repeating it", () => {
    const input = "platform:sentinel type ";
    const op = getTokenSuggestions(input, input.length, vocab).suggestions.find(
      (s) => s.label === ":",
    )!;
    const { next, cursor } = applySuggestion(
      input,
      getQueryParseState(input, input.length, vocab),
      op,
    );
    expect(next).toBe("platform:sentinel type:");
    expect(cursor).toBe(next.length);
  });
});

describe("clauses for a word", () => {
  const facts = {
    detection: "none" as const,
    stages: ["Persistence", "Delivery"],
    tactics: ["Persistence"],
    surfaces: ["Cloud::Azure::Compute", "OS::Windows"],
    criticality: "High",
    actors: ["APT29"],
    platforms: [],
  };
  const known = enrichTokenVocabulary(
    buildTokenVocabulary(miniBundle, [facts], ["Delivery", "Persistence"]),
    {
      actors: { APT29: { name: "[Enterprise] APT29", aliases: ["Cozy Bear"] } },
    },
  );
  const clauses = (word: string) =>
    getTokenSuggestions(word, word.length, known)
      .suggestions.filter(({ kind }) => kind === "clause")
      .map(({ insert }) => insert);

  it("offers what the word names, the closest first", () => {
    expect(clauses("azure")).toEqual([
      "surface:Cloud::Azure",
      "surface:Cloud::Azure::Compute",
    ]);
    expect(clauses("persis")).toEqual([
      "stage:Persistence",
      "tactic:Persistence",
    ]);
    expect(clauses("cozy")).toEqual(["actor:APT29"]);
    // Two letters are in too many names to mean one of them.
    expect(clauses("ap")).toEqual([]);
  });

  it("puts the clause in the word's place", () => {
    const { context, suggestions } = getTokenSuggestions("x apt29", 7, known);
    expect(
      applySuggestion(
        "x apt29",
        context,
        suggestions.find(({ kind }) => kind === "clause")!,
      ),
    ).toEqual({ next: "x actor:APT29 ", cursor: 14 });
  });

  it("offers a field's values in their own order, and paths with those above", () => {
    const values = (field: string) =>
      getTokenSuggestions(`${field}:`, field.length + 1, known).suggestions.map(
        ({ label }) => label,
      );
    expect(values("stage")).toEqual(["Delivery", "Persistence"]);
    expect(values("surface")).toEqual([
      "Cloud",
      "Cloud::Azure",
      "Cloud::Azure::Compute",
      "OS",
      "OS::Windows",
    ]);
    expect(values("detection")).toEqual(["none", "objective", "rule"]);
  });
});

describe("enterTakes", () => {
  it("leaves a typed field name as text unless the operator was picked", () => {
    const { suggestions } = getTokenSuggestions("attack", 6, vocab);
    const operator = suggestions[0]!;
    expect(operator.kind).toBe("operator");
    expect(enterTakes(operator, false)).toBe(false);
    expect(enterTakes(operator, true)).toBe(true);
  });

  it("finishes a value without browsing, and leaves a word a word", () => {
    const field = getTokenSuggestions("plat", 4, vocab).suggestions[0]!;
    const value = getTokenSuggestions("type:r", 6, vocab).suggestions[0]!;
    expect(enterTakes(field, false)).toBe(false);
    expect(enterTakes(value, false)).toBe(true);
  });
});

describe("parseFilterTokens AND/OR", () => {
  it("parses explicit AND between clauses", () => {
    const filters = parseFilterTokens("type:threat AND platform:sentinel");
    expect(filters.types).toContain("threat");
    expect(filters.platforms).toContain("sentinel");
    expect(filters.query).toBe("");
  });

  it("parses OR-separated clauses into the same flat filters (simple mode)", () => {
    const filters = parseFilterTokens('actor:"APT29" OR technique:T1059');
    expect(filters.actors).toContain("APT29");
    expect(filters.techniques).toContain("T1059");
  });

  it("keeps implicit AND, and a bare word is text", () => {
    const filters = parseFilterTokens("type:rule platform:sentinel neighbors");
    expect(filters.types).toContain("rule");
    expect(filters.platforms).toContain("sentinel");
    expect(filters.relationMode).toBe("match-only");
    expect(filters.query).toBe("neighbors");
  });
});
