import { describe, expect, it, vi } from "vitest";
import {
  buildSearchDocuments,
  collectFilterOptions,
  createSearchIndex,
  searchCatalog,
  searchTerms,
  warmSearch,
} from "@/lib/search/engine";
import { DEFAULT_FILTERS, parseFilterTokens } from "@/lib/search/filters";
import type { ExplorerBundle } from "@/lib/opentide/types";

const T1 = "53389577-fd8d-4ce6-9852-8365ed947c17";
const T2 = "6b175f16-2b61-4116-bd97-de54b02b197e";
const O1 = "fb62e879-9e91-4c5b-aaa7-999b2b1b3897";
const R1 = "bfae62bb-7ce1-46cd-a131-39803832fa9d";

const bundle = {
  version: "0.2.0",
  generatedAt: "",
  chaining: {},
  models: { threat: {}, objective: {}, signal: {}, rule: {} },
  signals: {},
  flatIndex: {
    [T1]: {
      name: "AAA bypass for unauthorized access",
      threat: {
        description: "LINE VIPER hooks the lina binary",
        killchain: "Defense Evasion",
      },
    },
    [T2]: {
      name: "Password spraying attack",
      threat: { description: "Many accounts and few passwords" },
    },
    [O1]: {
      name: "Detect password spraying",
      objective: { description: "Failed sign-ins across accounts" },
    },
    [R1]: {
      name: "Sign-in failures burst",
      configurations: {
        sentinel: {
          status: "PRODUCTION",
          query: "SigninLogs | where ResultType == 50126",
        },
      },
    },
  },
  summaries: [
    {
      uuid: T1,
      type: "threat",
      name: "AAA bypass for unauthorized access",
      techniques: ["T1556", "T1562.001"],
      actors: ["att&ck::G0007"],
      relatedCount: 0,
      platforms: [],
    },
    {
      uuid: T2,
      type: "threat",
      name: "Password spraying attack",
      techniques: ["T1110.003"],
      actors: [],
      relatedCount: 1,
      platforms: [],
    },
    {
      uuid: O1,
      type: "objective",
      name: "Detect password spraying",
      techniques: ["T1110.003"],
      actors: [],
      relatedCount: 2,
      platforms: [],
    },
    {
      uuid: R1,
      type: "rule",
      name: "Sign-in failures burst",
      techniques: ["T1110.003"],
      actors: [],
      relatedCount: 1,
      platforms: ["sentinel"],
      status: "PRODUCTION",
    },
  ],
  stagingIndex: {
    deployments: { [R1]: { sentinel: "PRODUCTION" } },
    stagingObjects: [],
    productionObjects: [R1],
  },
} as ExplorerBundle;

const index = createSearchIndex(buildSearchDocuments(bundle));
const search = (input: string) =>
  searchCatalog(index, parseFilterTokens(input), {
    stagingIndex: bundle.stagingIndex,
  }).map((doc) => doc.uuid);

describe("search engine", () => {
  it("returns everything in corpus order without a query", () => {
    expect(searchCatalog(index, DEFAULT_FILTERS).map((d) => d.uuid)).toEqual([
      T1,
      T2,
      O1,
      R1,
    ]);
  });

  it("ranks name matches above body matches and requires every word", () => {
    expect(search("password spraying")).toEqual([T2, O1]);
    expect(search("password")[0]).toBe(T2);
    expect(search("password zebra")).toEqual([]);
  });

  it("searches body text, including rule queries", () => {
    expect(search("lina binary")).toEqual([T1]);
    expect(search("50126")).toEqual([R1]);
  });

  it("matches a technique and its sub-techniques", () => {
    expect(search("technique:T1110")).toEqual([T2, O1, R1]);
    expect(search("T1562")).toEqual([T1]);
  });

  it("applies structured filters", () => {
    expect(search("type:rule")).toEqual([R1]);
    expect(search("platform:sentinel")).toEqual([R1]);
    expect(search("deploy:production")).toEqual([R1]);
    expect(search("actor:G0007")).toEqual([T1]);
    expect(search(`uuid:${O1}`)).toEqual([O1]);
  });

  it("matches status by what an object shows, and deploy by where it runs", () => {
    expect(search("status:production")).toEqual([R1]);
    expect(search("deploy:production")).toEqual([R1]);
    expect(search("status:staging")).toEqual([]);
    // Deployed nowhere in staging: the stagingIndex decides, not the status.
    expect(search("deploy:staging")).toEqual([]);
  });

  it("leaves out what != names", () => {
    expect(search("type!=threat")).toEqual([O1, R1]);
    expect(search("technique!=T1110")).toEqual([T1]);
    expect(search("deploy!=production")).toEqual([T1, T2, O1]);
    expect(search("password type!=objective")).toEqual([T2]);
    expect(search(`uuid!=${T1} type:threat`)).toEqual([T2]);
  });

  it("requires both sides of AND, even for one field", () => {
    expect(search("technique:T1556 technique:T1110")).toEqual([T1, T2, O1, R1]);
    expect(search("technique:T1556 AND technique:T1110")).toEqual([]);
    expect(search("technique:T1556 AND technique:T1562")).toEqual([T1]);
    expect(search("password AND type:objective")).toEqual([O1]);
  });

  it("matches either side of OR", () => {
    expect(search("type:threat platform:sentinel")).toEqual([]);
    expect(search("type:threat OR platform:sentinel")).toEqual([T1, T2, R1]);
    expect(search("lina OR 50126")).toEqual([T1, R1]);
    expect(search("type:rule OR technique:T1556 AND actor:G0007")).toEqual([
      T1,
      R1,
    ]);
  });

  it("never lets an empty alternative match everything", () => {
    expect(search("type:rule OR platform:")).toEqual([R1]);
    expect(search("type:rule OR reach:matches")).toEqual([R1]);
  });

  it("matches a quoted phrase whole, joiners included", () => {
    expect(search('"accounts and few"')).toEqual([T2]);
    expect(search('"few and accounts"')).toEqual([]);
    expect(search('"password spraying"')).toEqual([T2, O1]);
    expect(search('"spraying password"')).toEqual([]);
  });

  it("looks up a pasted uuid directly", () => {
    expect(search(T2)).toEqual([T2]);
    expect(search(`${T2} type:rule`)).toEqual([]);
  });

  it("collects filter options from summaries", () => {
    const options = collectFilterOptions(bundle);
    expect(options.platforms).toEqual(["sentinel"]);
    expect(options.techniques).toContain("T1110.003");
    expect(options.types).toEqual(["objective", "rule", "threat"]);
  });
});

describe("warmSearch", () => {
  const read = vi.fn<() => string>(() => "needle");
  const lazy = () => {
    read.mockClear();
    const body = Object.defineProperty({}, "text", {
      get: read,
      enumerable: true,
    });
    return createSearchIndex(
      buildSearchDocuments({
        ...bundle,
        flatIndex: Object.fromEntries(
          bundle.summaries.map(({ uuid }) => [uuid, body]),
        ),
      }),
    );
  };

  it("reads each body once, before a search needs it", async () => {
    const built = lazy();
    expect(read).not.toHaveBeenCalled();
    await warmSearch(built, new AbortController().signal, async () => {});
    expect(read).toHaveBeenCalledTimes(4);
    expect(searchCatalog(built, parseFilterTokens("needle"))).toHaveLength(4);
    expect(read).toHaveBeenCalledTimes(4);
  });

  it("stops when the explorer goes", async () => {
    const abort = new AbortController();
    abort.abort();
    await warmSearch(lazy(), abort.signal, async () => {});
    expect(read).not.toHaveBeenCalled();
  });
});

describe("search values", () => {
  type Summary = ExplorerBundle["summaries"][number];
  const corpus = (
    objects: Array<Partial<Summary> & { body?: Record<string, unknown> }>,
  ) => {
    const flatIndex: ExplorerBundle["flatIndex"] = {};
    const summaries = objects.map(({ body, ...rest }, i): Summary => {
      const uuid = rest.uuid ?? String(i);
      flatIndex[uuid] = body ?? {};
      return {
        type: "rule",
        name: `Object ${i}`,
        techniques: [],
        actors: [],
        platforms: [],
        relatedCount: 0,
        ...rest,
        uuid,
      };
    });
    const documents = buildSearchDocuments(
      { ...bundle, summaries, flatIndex },
      {
        actorNames: (actor) =>
          actor === "att&ck::G0007" ? ["APT28", "Fancy Bear"] : [],
      },
    );
    const built = createSearchIndex(documents);
    return (query: string) =>
      searchCatalog(built, parseFilterTokens(query)).map((doc) => doc.uuid);
  };

  it("does not take one platform for another whose id contains it", () => {
    const find = corpus([
      { platforms: ["sentinel"] },
      { platforms: ["sentinel_one"] },
    ]);
    expect(find("platform:sentinel")).toEqual(["0"]);
    expect(find("platform!=sentinel")).toEqual(["1"]);
    // Still being typed: no such platform, so every one that contains it.
    expect(find("platform:sentin")).toEqual(["0", "1"]);
    expect(find('platform:"sentinel one"')).toEqual(["1"]);
  });

  it("tells TLP:AMBER from TLP:AMBER+STRICT, prefix or not", () => {
    const find = corpus([{ tlp: "TLP:AMBER" }, { tlp: "amber+strict" }]);
    expect(find("tlp:amber")).toEqual(["0"]);
    expect(find("tlp:AMBER+STRICT")).toEqual(["1"]);
    expect(find("tlp:TLP:AMBER+STRICT")).toEqual(["1"]);
  });

  it("finds an actor by the name and aliases the vocabulary gives its id", () => {
    const find = corpus([{ actors: ["att&ck::G0007"] }, {}]);
    expect(find("actor:APT28")).toEqual(["0"]);
    expect(find('actor:"fancy bear"')).toEqual(["0"]);
    expect(find("actor:G0007")).toEqual(["0"]);
    expect(find("bear")).toEqual(["0"]);
    expect(find("actor!=apt28")).toEqual(["1"]);
  });

  it("finds text whatever its accents, width and line breaks", () => {
    const find = corpus([
      { name: "Vol d\u2019identifiants par l'\u00e9quipe" },
      { body: { description: "command\n  and control" } },
      { name: "\u691c\u77e5\u30eb\u30fc\u30eb" },
    ]);
    expect(find("EQUIPE")).toEqual(["0"]);
    expect(find("e\u0301quipe")).toEqual(["0"]);
    expect(find('"command and control"')).toEqual(["1"]);
    expect(find("\u77e5")).toEqual(["2"]);
  });

  it("looks up a uuid in any case, and reads names of object members as text", () => {
    const find = corpus([{ uuid: T1.toUpperCase() }, {}]);
    expect(find(T1)).toEqual([T1.toUpperCase()]);
    expect(find(`uuid:${T1}`)).toEqual([T1.toUpperCase()]);
    for (const key of ["__proto__", "constructor", "toString"]) {
      expect(find(key)).toEqual([]);
      expect(find(`platform:${key}`)).toEqual([]);
      expect(find(`${key}:rule`)).toEqual([]);
    }
  });

  it("searches the end of a long body", () => {
    const find = corpus([
      { body: { query: `${"where x ".repeat(3000)} needle` } },
    ]);
    expect(find("needle")).toEqual(["0"]);
  });
});

describe("searchTerms", () => {
  it("keeps a quoted run as one phrase", () => {
    expect(searchTerms('powershell "Command  and control" x')).toEqual([
      "powershell",
      "command and control",
      "x",
    ]);
    expect(searchTerms('"open quote')).toEqual(["open quote"]);
    expect(searchTerms('""')).toEqual([]);
  });
});
