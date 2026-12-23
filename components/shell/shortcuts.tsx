"use client";

import { Dialog } from "@/components/shell/dialog";
import {
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { navItems } from "@/components/shell/nav";
import { useModKey } from "@/components/shell/use-mod-key";

/** Every key the explorer listens to (use-shortcuts.ts), and what it does. */
export function Shortcuts() {
  const catalog = useCatalog();
  const { setOverlay } = useExplorerActions();
  const mod = useModKey();
  const close = () => setOverlay(null);
  const keys: Array<[string, string[]]> = [
    ["Go to an object, a technique or a view", [mod, "K"]],
    ["Search and filter the library", ["/"]],
    ["Next and previous in the list", ["J", "K"]],
    ["Read what is open", ["Enter"]],
    ["Close what is open", ["Esc"]],
    ["Switch an object between its text and its file", ["F"]],
    ["Library as a list or as a map", ["M"]],
    ["What is open, or what was searched, in the graph", ["G"]],
    ["Attack paths through what is open", ["P"]],
    ["Walk the graph along its links", ["←", "↑", "→", "↓"]],
    ["Open and fold the links of an object in the graph", ["Space"]],
    ["Zoom the graph, and see all of it", ["+", "−", "0"]],
    ["The graph as a list", ["L"]],
    ...navItems(catalog).map(({ label }, i): [string, string[]] => [
      label,
      [String(i + 1)],
    ]),
    ["These shortcuts", ["?"]],
  ];
  return (
    <Dialog label="Keyboard shortcuts" className="keys" onClose={close}>
      <div className="keys-top">
        <h2>Keyboard shortcuts</h2>
        <button type="button" className="btn ghost" onClick={close}>
          Close
        </button>
      </div>
      <dl>
        {keys.map(([what, combo]) => (
          <div key={what}>
            <dt>{what}</dt>
            <dd>
              {combo.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
