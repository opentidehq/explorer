import type { ObjectBody } from "@/lib/opentide/types";

/**
 * Reading a corpus: third-party JSON, where any field can hold any type. These return what a
 * caller can use, or nothing, and never throw.
 */

export function asRecord(value: unknown): ObjectBody | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as ObjectBody)
    : undefined;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** The non-blank string, or undefined. */
export function asText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

/** The strings of a list; a lone string is a list of one. */
export function asStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return asArray(value).filter((v): v is string => typeof v === "string");
}

/**
 * An object to index by names from the corpus. It has no prototype, so `constructor` or
 * `__proto__` is a key like any other and is absent until it is set.
 */
export function emptyIndex<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}
