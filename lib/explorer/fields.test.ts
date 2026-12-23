import { describe, expect, it } from "vitest";
import {
  dayText,
  otherFields,
  rawFields,
  valueQuery,
} from "@/lib/explorer/fields";

describe("rawFields", () => {
  it("writes nested settings as rows, in file order", () => {
    expect(
      rawFields({
        scheduling: { frequency: "1h", lookback: 60 },
        enabled: false,
        empty: "",
        none: null,
        fields: ["host", "user"],
        entities: [
          { entity: "Host", mappings: [{ identifier: "Name", column: "h" }] },
        ],
      }),
    ).toEqual([
      {
        path: "scheduling.frequency",
        label: "scheduling, frequency",
        values: ["1h"],
      },
      {
        path: "scheduling.lookback",
        label: "scheduling, lookback",
        values: ["60"],
      },
      { path: "enabled", label: "enabled", values: ["false"] },
      { path: "fields", label: "fields", values: ["host", "user"] },
      {
        path: "entities",
        label: "entities",
        values: ["entity: Host · mappings: identifier: Name · column: h"],
      },
    ]);
  });

  it("reads anything that is not a mapping as no rows", () => {
    for (const value of [null, undefined, "text", 4, ["a"]]) {
      expect(rawFields(value)).toEqual([]);
    }
  });

  it("does not follow a mapping without end", () => {
    let deep: Record<string, unknown> = { value: "end" };
    for (let i = 0; i < 40; i++) deep = { next: deep };
    const [row] = rawFields(deep);
    expect(row!.path).toBe("next.next.next.next");
    expect(row!.values[0]).toContain("value: end");
  });
});

describe("otherFields", () => {
  it("keeps what no section shows, and only that", () => {
    const rows = otherFields("rule", {
      name: "R",
      description: "D",
      metadata: { uuid: "u", classification: "internal" },
      configurations: { splunk: { query: "q" } },
      response: { alert_severity: "High", false_positives: ["Backups"] },
      ticket: 42,
    });
    expect(rows.map(({ path, values }) => [path, values])).toEqual([
      ["metadata.classification", ["internal"]],
      ["response.false_positives", ["Backups"]],
      ["ticket", ["42"]],
    ]);
  });
});

describe("valueQuery", () => {
  it("writes a clause where the search has the field", () => {
    expect(valueQuery("threat.actors.name", "misp::1")).toBe("actor:misp::1");
    expect(valueQuery("metadata.tlp", "clear")).toBe("tlp:clear");
  });

  it("searches the text only for values that mean something in it", () => {
    expect(valueQuery("threat.unknown", "OS::Windows Server")).toBe(
      '"OS::Windows Server"',
    );
    expect(valueQuery("threat.unknown", "High")).toBeNull();
  });
});

it("writes dates out and leaves other text alone", () => {
  expect(dayText("2026-04-28")).toBe("28 April 2026");
  expect(dayText("2026-04-28T10:00:00Z")).toBe("28 April 2026");
  expect(dayText("2026-99-99")).toBe("2026-99-99");
  expect(dayText("last week")).toBe("last week");
  expect(dayText(20260428)).toBeNull();
});
