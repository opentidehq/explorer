"use client";

import {
  useId,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  anchorOf,
  FloatingCard,
  type Anchor,
} from "@/components/code/floating-card";
import { HOVER_DELAY, useCard } from "@/components/code/use-card";
import {
  RouteLink,
  useCatalog,
  useExplorerActions,
} from "@/components/shell/explorer-state";
import { OutIcon } from "@/components/shell/icons";
import { Markdown } from "@/components/ui/markdown";
import { valueQuery } from "@/lib/explorer/fields";
import { searchView } from "@/lib/explorer/route";
import { safeHttpUrl } from "@/lib/opentide/safe-href";
import type { ObjectType } from "@/lib/opentide/types";
import {
  formatActorFallbackLabel,
  formatVocabDisplayName,
  lookupVocabTerm,
  type VocabIndex,
  type VocabTerm,
} from "@/lib/opentide/vocab";

const MAX_ALIASES = 8;

/** `OS::Windows::Desktop` as it is read: `OS › Windows › Desktop`. */
const spelled = (value: string) => value.split("::").join(" › ");

/** A value as it is read: its name in the vocabulary, or its path spelled out. */
export function termLabel(
  index: VocabIndex,
  vocab: string | undefined,
  value: string,
): string {
  if (value.includes("::") && vocab !== "actors") return spelled(value);
  const term = vocab ? lookupVocabTerm(index, vocab, value) : undefined;
  return term
    ? formatVocabDisplayName(term.name)
    : formatActorFallbackLabel(value);
}

/** Where a phone shows the pane over the view, a view opened behind it would not be seen. */
function viewIsCovered(): boolean {
  const view = document.getElementById("view");
  if (!view) return false;
  const { display, visibility } = getComputedStyle(view);
  return display === "none" || visibility === "hidden";
}

/** A link to the library searched for `query`, beside what is open where there is room. */
export function SearchLink({
  query,
  show = "all",
  onClick,
  children,
  ...props
}: {
  query: string;
  show?: ObjectType | "all";
  onClick?: (event: MouseEvent) => void;
  children: ReactNode;
  "aria-describedby"?: string;
}) {
  const { navigate } = useExplorerActions();
  const view = searchView(query, show);
  return (
    <RouteLink
      {...props}
      view={view}
      onClick={(event) => {
        onClick?.(event);
        const plain = !(
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        );
        if (event.defaultPrevented || !plain || !viewIsCovered()) return;
        event.preventDefault();
        navigate({ view, open: null });
      }}
    >
      {children}
    </RouteLink>
  );
}

function TermCard({ term, label }: { term: VocabTerm; label: string }) {
  const link = safeHttpUrl(term.link);
  const aliases = (term.aliases ?? []).filter(
    (alias) => alias.toLowerCase() !== label.toLowerCase(),
  );
  return (
    <>
      <p>
        <b>{label}</b>
      </p>
      {term.description ? <Markdown>{term.description}</Markdown> : null}
      {aliases.length ? (
        <p>
          Also {aliases.slice(0, MAX_ALIASES).join(", ")}
          {aliases.length > MAX_ALIASES ? ", …" : ""}
        </p>
      ) : null}
      {link ? (
        <p>
          <a href={link} target="_blank" rel="noopener noreferrer">
            {new URL(link).hostname.replace(/^www\./, "")} <OutIcon />
          </a>
        </p>
      ) : null}
    </>
  );
}

/**
 * A vocabulary value: hover or focus says what it means, a click lists the objects of this
 * type that have it. On a touch screen, which has no hover, the first tap explains.
 */
export function Term({
  value,
  vocab,
  path,
  type,
}: {
  value: string;
  vocab?: string;
  /** The field it is written in, `threat.surface`. */
  path: string;
  type: ObjectType;
}) {
  const { vocab: index } = useCatalog();
  const term = vocab ? lookupVocabTerm(index, vocab, value) : undefined;
  const label = termLabel(index, vocab, value);
  const explained = Boolean(
    term?.description || term?.aliases?.length || term?.link,
  );
  const query = valueQuery(path, value);

  const { card, open, keep, close, closeSoon } = useCard<Anchor>();
  const ref = useRef<HTMLSpanElement>(null);
  /** The press that is under way is a finger's, on a value not explained yet. */
  const firstTap = useRef(false);
  const id = useId();
  const show = (delay: number) => {
    keep();
    if (explained && !card) open(() => anchorOf(ref.current!), delay);
  };
  const described = card ? id : undefined;

  if (!query && !explained) return <span>{label}</span>;
  return (
    <span
      ref={ref}
      className="term"
      // A finger does not hover: the mouse events a browser makes up for a tap would close
      // the card the tap has opened.
      onPointerEnter={({ pointerType }) => {
        if (pointerType !== "touch") show(HOVER_DELAY);
      }}
      onPointerLeave={({ pointerType }) => {
        if (pointerType !== "touch") closeSoon();
      }}
      onFocus={() => show(0)}
      onBlur={closeSoon}
      onPointerDown={(event) => {
        firstTap.current = event.pointerType === "touch" && explained && !card;
      }}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== "Escape" || !card) return;
        // Escape closes the card and not the pane.
        event.preventDefault();
        close();
      }}
    >
      {query ? (
        <SearchLink
          query={query}
          show={type}
          aria-describedby={described}
          onClick={(event) => {
            if (!firstTap.current) return;
            event.preventDefault();
            show(0);
          }}
        >
          {label}
        </SearchLink>
      ) : (
        <button
          type="button"
          aria-describedby={described}
          onClick={() => show(0)}
        >
          {label}
        </button>
      )}
      {card && term ? (
        <FloatingCard
          id={id}
          anchor={card}
          onPointerEnter={keep}
          onPointerLeave={closeSoon}
        >
          <TermCard term={term} label={label} />
        </FloatingCard>
      ) : null}
    </span>
  );
}
