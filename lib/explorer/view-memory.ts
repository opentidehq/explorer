import { useState } from "react";
import type { Catalog } from "@/lib/explorer/catalog";

const kept = new WeakMap<Catalog, Map<string, unknown>>();

/**
 * State a view finds again when the reader comes back to it: its filter, its order. What a
 * link should carry belongs in the address instead (route.ts). Lost with the page.
 */
export function useViewMemory<T>(
  catalog: Catalog,
  key: string,
  initial: T,
): [T, (next: T) => void] {
  let values = kept.get(catalog);
  if (!values) kept.set(catalog, (values = new Map()));
  const memory = values;
  const [value, setValue] = useState<T>(() =>
    memory.has(key) ? (memory.get(key) as T) : initial,
  );
  return [
    value,
    (next) => {
      memory.set(key, next);
      setValue(next);
    },
  ];
}
