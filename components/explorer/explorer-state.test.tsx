import { render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import {
  ExplorerProvider,
  useExplorer,
} from "@/components/explorer/explorer-state";
import { buildCatalog } from "@/lib/explorer/catalog";
import { THREAT_ID, makeGraphFixtureBundle } from "@/lib/graph/test-fixtures";

function Selected() {
  return <output data-testid="id">{useExplorer((s) => s.selectedId)}</output>;
}

afterEach(() => window.history.replaceState(null, "", "/"));

it.each([
  ["its UUID in upper case", THREAT_ID.toUpperCase(), THREAT_ID],
  ["an object the corpus lacks", "constructor", ""],
])("opens a link with %s", (_what, link, selected) => {
  window.history.replaceState(null, "", `/?o=${link}`);
  render(
    <ExplorerProvider catalog={buildCatalog(makeGraphFixtureBundle(), {})}>
      <Selected />
    </ExplorerProvider>,
  );
  expect(screen.getByTestId("id").textContent).toBe(selected);
});
