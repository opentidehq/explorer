import { expect, it } from "vitest";
import { platformId, platformLabel } from "./platforms";

it("knows a platform by its identifier, its spaced form and its product name", () => {
  for (const name of [
    "google_secops",
    "google secops",
    "Google-SecOps",
    "Google Security Operations",
  ]) {
    expect(platformId(name)).toBe("google_secops");
    expect(platformLabel(name)).toBe("Google Security Operations");
  }
  expect(platformLabel("crowdstrike")).toBe("CrowdStrike Falcon");
});

it("keeps a platform plugin's own name", () => {
  expect(platformId("My Plugin")).toBe("my_plugin");
  expect(platformLabel("my_plugin")).toBe("my plugin");
  expect(platformLabel("constructor")).toBe("constructor");
});
