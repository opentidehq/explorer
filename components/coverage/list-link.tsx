"use client";

import type { ReactNode } from "react";
import { RouteLink } from "@/components/shell/explorer-state";
import {
  listKey,
  type ListClauses,
  type ListName,
} from "@/lib/explorer/coverage-lists";

/** A number that opens the list of what it counts. Nothing to list, nothing to open. */
export function ListLink({
  count,
  list,
  clauses,
  tabIndex,
  children,
}: {
  count: number;
  list: ListName;
  clauses?: ListClauses;
  tabIndex?: 0 | -1;
  /** What stands for the number, where it is not enough. */
  children?: ReactNode;
}) {
  if (!count) return <span className="wv-zero">{children ?? 0}</span>;
  return (
    <RouteLink
      open={{ kind: "list", key: listKey(list, clauses) }}
      className="cvg-n"
      tabIndex={tabIndex}
    >
      {children ?? count}
    </RouteLink>
  );
}
