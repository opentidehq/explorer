import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  clausesOf,
  hasClause,
  parseFilterTokens,
  toggleClause,
  uuidClauses,
  withUuids,
  withoutField,
  withoutFreeText,
  withReach,
} from "@/lib/search/filters";

describe("parseFilterTokens", () => {
  it("reads technique aliases as techniques", () => {
    expect(parseFilterTokens("attack:t1059 att&ck:T1078").techniques).toEqual([
      "T1059",
      "T1078",
    ]);
  });

  it("keeps free text beside clauses", () => {
    const filters = parseFilterTokens("type:rule powershell encoded");
    expect(filters.types).toEqual(["rule"]);
    expect(filters.query).toBe("powershell encoded");
  });

  it("reads words like chain, neighbours and staging as text", () => {
    const filters = parseFilterTokens("supply chain staging match-only");
    expect(filters.query).toBe("supply chain staging match-only");
    expect(filters.relationMode).toBe("match-only");
    expect(filters.stagingOnly).toBe(false);
  });

  it("reads reach and deployment from their clauses", () => {
    expect(parseFilterTokens("reach:chains x").relationMode).toBe(
      "include-chain",
    );
    expect(parseFilterTokens("relation:match-only").relationMode).toBe(
      "match-only",
    );
    expect(parseFilterTokens("mode:neighbours").relationMode).toBe(
      "include-neighbors",
    );
    const deploy = parseFilterTokens("deploy:staging x");
    expect(deploy.stagingOnly).toBe(true);
    expect(deploy.query).toBe("x");
  });

  it("excludes values with !=", () => {
    const filters = parseFilterTokens(
      'type!=rule technique!=t1059 actor!="APT 29" deploy!=staging x',
    );
    expect(filters.exclude.types).toEqual(["rule"]);
    expect(filters.exclude.techniques).toEqual(["T1059"]);
    expect(filters.exclude.actors).toEqual(["APT 29"]);
    expect(filters.exclude.deploy).toEqual(["staging"]);
    expect(filters.types).toEqual([]);
    expect(filters.query).toBe("x");
    expect(activeFilterCount(filters)).toBe(5);
  });

  it("leaves a negated reach in the text rather than ignore it", () => {
    expect(parseFilterTokens("reach!=chains").query).toBe("reach!=chains");
  });

  it("leaves a value that means nothing for its field in the text", () => {
    const filters = parseFilterTokens(
      "type:rules deploy:prod reach:far type!=x",
    );
    expect(filters.types).toEqual([]);
    expect(filters.exclude.types).toEqual([]);
    expect(filters.stagingOnly || filters.productionOnly).toBe(false);
    expect(filters.relationMode).toBe("match-only");
    expect(filters.query).toBe("type:rules deploy:prod reach:far type!=x");
  });

  it("keeps every uuid clause", () => {
    expect(parseFilterTokens("uuid:a uuid:b").uuids).toEqual(["a", "b"]);
  });

  it("drops a field still waiting for its value", () => {
    expect(parseFilterTokens("type: x").query).toBe("x");
  });

  it("keeps quoted text, joiners and all, as one phrase", () => {
    const filters = parseFilterTokens('"command and control" type:rule');
    expect(filters.query).toBe('"command and control"');
    expect(filters.groups).toEqual([]);
  });

  it("has no groups without explicit AND/OR", () => {
    expect(parseFilterTokens("type:rule platform:sentinel x").groups).toEqual(
      [],
    );
  });

  it("groups at OR and splits a group at AND", () => {
    const filters = parseFilterTokens(
      "type:rule OR technique:T1556 AND actor:G0007 reach:chains",
    );
    expect(
      filters.groups.map((group) =>
        group.map((set) => [...set.types, ...set.techniques, ...set.actors]),
      ),
    ).toEqual([[["rule"]], [["T1556"], ["G0007"]]]);
    // Reach is a setting of the whole search, wherever it is written.
    expect(filters.relationMode).toBe("include-chain");
    // The flat fields hold every clause, for chips and counts.
    expect(filters.types).toEqual(["rule"]);
    expect(filters.techniques).toEqual(["T1556"]);
    expect(filters.actors).toEqual(["G0007"]);
  });

  it("leaves out an alternative with nothing in it", () => {
    for (const input of [
      "type:rule OR platform:",
      "type:rule OR reach:chains",
      "type:rule OR OR",
    ]) {
      const filters = parseFilterTokens(input);
      expect(filters.groups).toEqual([]);
      expect(filters.types).toEqual(["rule"]);
    }
  });

  it("joins only with capitals and skips a lowercase and/or", () => {
    const filters = parseFilterTokens("search or destroy and type:rule");
    expect(filters.groups).toEqual([]);
    expect(filters.query).toBe("search destroy");
    expect(filters.types).toEqual(["rule"]);
  });

  it("ignores joiners with nothing to join", () => {
    const filters = parseFilterTokens("AND type:rule OR");
    expect(filters.groups).toEqual([]);
    expect(filters.types).toEqual(["rule"]);
    expect(filters.query).toBe("");
  });

  it("reads a clause only as a whole token", () => {
    const filters = parseFilterTokens("subtype:rule type:rule");
    expect(filters.types).toEqual(["rule"]);
    expect(filters.query).toBe("subtype:rule");
  });
});

describe("the library's own fields", () => {
  it("reads each under its name and its aliases", () => {
    const filters = parseFilterTokens(
      'detection:NONE killchain:Persistence tactic:"Initial Access" surface:OS::Windows priority:High severity!=Low',
    );
    expect(filters).toMatchObject({
      query: "",
      detections: ["none"],
      stages: ["Persistence"],
      tactics: ["Initial Access"],
      surfaces: ["OS::Windows"],
      criticalities: ["High"],
    });
    expect(filters.exclude.criticalities).toEqual(["Low"]);
    expect(activeFilterCount(filters)).toBe(6);
  });

  it("leaves a detection there is no such thing as in the text", () => {
    const filters = parseFilterTokens("detection:maybe");
    expect(filters.detections).toEqual([]);
    expect(filters.query).toBe("detection:maybe");
  });

  it("reads and takes out the clauses of one field", () => {
    const query = "stage:Impact detection:none stage!=Delivery x";
    expect(clausesOf(query, "killchain")).toEqual([
      { value: "Impact", op: ":" },
      { value: "Delivery", op: "!=" },
    ]);
    expect(withoutField(query, "stage")).toBe("detection:none x");
    expect(withoutField("stage:Impact OR detection:none", "stage")).toBe(
      "detection:none",
    );
  });
});

describe("withReach", () => {
  it("replaces the reach clause and keeps every word", () => {
    expect(withReach("indicator match", "include-chain")).toBe(
      "indicator match reach:chains",
    );
    expect(withReach("indicator match", "include-neighbors")).toBe(
      "indicator match reach:neighbours",
    );
    expect(withReach("x relation:chain", "match-only")).toBe("x");
  });
});

describe("status and deployment", () => {
  it("keeps status a property and deploy the deployment filter", () => {
    const status = parseFilterTokens("status:staging");
    expect(status.statuses).toEqual(["STAGING"]);
    expect(status.stagingOnly).toBe(false);
    const deploy = parseFilterTokens("deploy:staging");
    expect(deploy.statuses).toEqual([]);
    expect(deploy.stagingOnly).toBe(true);
  });

  it("removes a deploy chip like any other clause", () => {
    expect(toggleClause("deploy:staging x", "deploy", "staging")).toBe("x");
    expect(toggleClause("status:staging x", "deploy", "staging")).toBe(
      "status:staging x deploy:staging",
    );
  });
});

describe("toggleClause", () => {
  it("adds and removes a clause", () => {
    const added = toggleClause("powershell", "type", "rule");
    expect(added).toBe("powershell type:rule");
    expect(hasClause(added, "type", "rule")).toBe(true);
    expect(toggleClause(added, "type", "rule")).toBe("powershell");
  });

  it("matches quoted values and field aliases", () => {
    expect(toggleClause('actor:"APT 29" x', "actor", "APT 29")).toBe("x");
    expect(toggleClause("attack:T1059", "technique", "T1059")).toBe("");
    expect(toggleClause("", "actor", "APT 29")).toBe('actor:"APT 29"');
  });

  it("does not match a clause inside a longer value", () => {
    expect(hasClause("technique:T1059.001", "technique", "T1059")).toBe(false);
  });

  it("adds a clause to every OR alternative, and takes it out of each", () => {
    const added = toggleClause(
      "actor:apt29 OR platform:sentinel",
      "type",
      "rule",
    );
    expect(added).toBe("actor:apt29 type:rule OR platform:sentinel type:rule");
    expect(
      parseFilterTokens(added).groups.map((group) => group[0]?.types),
    ).toEqual([["rule"], ["rule"]]);
    expect(toggleClause(added, "type", "rule")).toBe(
      "actor:apt29 OR platform:sentinel",
    );
  });

  it("adds and removes an exclusion separately from an inclusion", () => {
    const excluded = toggleClause("x", "type", "rule", "!=");
    expect(excluded).toBe("x type!=rule");
    expect(hasClause(excluded, "type", "rule")).toBe(false);
    expect(hasClause(excluded, "type", "rule", "!=")).toBe(true);
    expect(toggleClause(excluded, "type", "rule", "!=")).toBe("x");
  });
});

describe("withoutFreeText", () => {
  it("drops the words and keeps the clauses", () => {
    expect(withoutFreeText("type:rule powershell encoded")).toBe("type:rule");
  });

  it("never edits a quoted value", () => {
    expect(withoutFreeText('platform:"a b c" b')).toBe('platform:"a b c"');
    expect(withoutFreeText('"a b" actor:"a b"')).toBe('actor:"a b"');
  });

  it("keeps the joiners between the clauses that remain", () => {
    expect(withoutFreeText("x AND type:rule OR y AND platform:s")).toBe(
      "type:rule OR platform:s",
    );
    expect(withoutFreeText("type:rule OR y")).toBe("type:rule");
    expect(withoutFreeText("type:rules x")).toBe("");
  });
});

describe("uuid sets", () => {
  it("replaces the search's uuid clauses and keeps the rest", () => {
    expect(withUuids("type:rule uuid:old powershell", ["a", "b"])).toBe(
      "type:rule powershell uuid:a uuid:b",
    );
    expect(withUuids("type:rule uuid:a uuid:b", [])).toBe("type:rule");
    expect(uuidClauses("type:rule uuid:a uuid:b")).toEqual(["a", "b"]);
  });

  it("replaces a search with OR, which the set would narrow only in part", () => {
    expect(withUuids("type:rule OR type:signal", ["a"])).toBe("uuid:a");
  });

  it("narrows to the set: same-field values are alternatives", () => {
    expect(parseFilterTokens(withUuids("", ["a", "b"])).uuids).toEqual([
      "a",
      "b",
    ]);
  });
});

describe("quotes and joiners", () => {
  it("keeps the blank space inside a quoted phrase when a clause is toggled", () => {
    const query = 'actor:"Fancy  Bear" "a  b"';
    expect(toggleClause(query, "type", "rule")).toBe(`${query} type:rule`);
    expect(toggleClause(`${query} type:rule`, "type", "rule")).toBe(query);
  });

  it("leaves no joiner behind when a clause goes", () => {
    expect(toggleClause("type:rule OR type:signal", "type", "rule")).toBe(
      "type:signal",
    );
    expect(toggleClause("x AND type:rule OR y", "type", "rule")).toBe("x OR y");
  });

  it("does not find a clause inside a quoted phrase", () => {
    expect(hasClause('"see type:rule here"', "type", "rule")).toBe(false);
  });

  it("knows a platform by its id or its name", () => {
    expect(
      hasClause('platform:"sentinel one"', "platform", "sentinel_one"),
    ).toBe(true);
  });

  it("reads a value whose quote is still open", () => {
    expect(parseFilterTokens('actor:"Fancy Bear').actors).toEqual([
      "Fancy Bear",
    ]);
  });

  it("writes a value holding a quote so that it can be taken out again", () => {
    const query = toggleClause("", "actor", 'The "Dukes" team');
    expect(query).toBe('actor:"The Dukes team"');
    expect(toggleClause(query, "actor", 'The "Dukes" team')).toBe("");
  });
});
