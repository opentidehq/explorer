import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ExplorerProvider,
  routeIn,
  useCopy,
  useExplorerActions,
  useExplorerStore,
} from "@/components/shell/explorer-state";
import { searchView } from "@/lib/explorer/route";
import { AXIOS, makeCatalog, makeLibrary } from "@/lib/explorer/test-fixtures";

const address = () => window.location.pathname + window.location.search;

function openWindow(at: string) {
  window.history.replaceState(null, "", at);
  const probe = {} as {
    actions: ReturnType<typeof useExplorerActions>;
    store: ReturnType<typeof useExplorerStore>;
    copy: ReturnType<typeof useCopy>;
  };
  function Probe() {
    const actions = useExplorerActions();
    const store = useExplorerStore();
    const copy = useCopy();
    return (
      <i ref={() => void Object.assign(probe, { actions, store, copy })} />
    );
  }
  const { unmount } = render(
    <ExplorerProvider catalog={makeLibrary()}>
      <Probe />
    </ExplorerProvider>,
  );
  return { probe, unmount };
}

/** The browser goes back: it has the address before the page hears of it. */
const back = (to: string) =>
  act(async () => {
    window.history.replaceState(null, "", to);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
const type = (probe: ReturnType<typeof openWindow>["probe"], query: string) =>
  act(async () => {
    probe.actions.navigate({ view: searchView(query) }, { replace: true });
  });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("an address that waits for the reader to pause", () => {
  it("does not overwrite the one that Back leads to", async () => {
    const { probe } = openWindow("/?q=a");
    await type(probe, "axios");
    await back("/attack/");
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(address()).toBe("/attack/");
    expect(probe.store.get().route.view.page).toBe("attack");
  });

  it.each(["pagehide", "unmount"])("is written on %s", async (way) => {
    const { probe, unmount } = openWindow("/");
    await type(probe, "axios");
    expect(address()).toBe("/");
    if (way === "unmount") unmount();
    else window.dispatchEvent(new Event("pagehide"));
    expect(address()).toBe("/?q=axios&show=all");
  });
});

describe("Back and Forward", () => {
  it("keep the view, not only what it says, when only the pane changes", async () => {
    const { probe } = openWindow("/?q=axios");
    const { view } = probe.store.get().route;
    await back(`/threats/${AXIOS}/?q=axios`);
    const { route } = probe.store.get();
    expect(route.open).toMatchObject({ id: AXIOS });
    expect(route.view).toBe(view);
  });
});

it("finds the ends of a path whatever case their ids are in", () => {
  const id = "abcdef00-0000-4000-8000-000000000001";
  const { view } = routeIn(
    makeCatalog([{ id, type: "threat", name: "A", body: {} }]),
    {
      pathname: "/graph/",
      search: `?as=paths&at=${id.toUpperCase()}&to=${id.toUpperCase()}`,
    },
  );
  expect(view).toMatchObject({ at: id, to: id });
});

it("says so when the page has no clipboard to copy to", async () => {
  const { probe } = openWindow("/");
  vi.stubGlobal("navigator", {});
  await act(async () => probe.copy("text", "Copied"));
  expect(probe.store.get().toast?.text).toBe(
    "The browser did not allow copying",
  );
});
