"use client";

import { lazy, Suspense, useMemo } from "react";
import type { Components, Options } from "react-markdown";
import { OBJECT_HREF, remarkCorpus } from "@/lib/explorer/prose";
import { safeMarkdownHref } from "@/lib/opentide/safe-href";

// Markdown only renders once an object is open; keep its parser out of the first load.
const ReactMarkdown = lazy(() => import("react-markdown"));

/** Draws the link to an object the prose names by its id. */
export type ObjectLinker = (id: string) => React.ReactNode | null;

interface MarkdownNode {
  type: string;
  depth?: number;
  children?: MarkdownNode[];
}

/** Headings by how they nest, whatever levels the author began at or left out. */
function remarkHeadings() {
  return (root: MarkdownNode) => {
    const over: number[] = [];
    for (const node of root.children ?? []) {
      if (node.type !== "heading") continue;
      const depth = node.depth ?? 1;
      while (over.length && over.at(-1)! >= depth) over.pop();
      over.push(depth);
      node.depth = Math.min(over.length, 4);
    }
  };
}

function componentsFor(linkObject: ObjectLinker | undefined): Components {
  return {
    a: ({ node: _node, href, ...props }) => {
      if (linkObject && href?.startsWith(OBJECT_HREF)) {
        return linkObject(href.slice(OBJECT_HREF.length));
      }
      const safe = safeMarkdownHref(href);
      if (!safe) return <span {...props} />;
      return (
        // The link text arrives in `props.children`.
        // oxlint-disable-next-line jsx-a11y/anchor-has-content
        <a {...props} href={safe} target="_blank" rel="noopener noreferrer" />
      );
    },
    // The object's name is a level 1 heading and its sections level 2: prose starts under them.
    h1: ({ children }) => <h3>{children}</h3>,
    h2: ({ children }) => <h4>{children}</h4>,
    h3: ({ children }) => <h5>{children}</h5>,
    h4: ({ children }) => <h6>{children}</h6>,
    // A picture is somebody else's server told who reads this: its address stays a link.
    img: ({ src, alt }) => {
      const safe = typeof src === "string" ? safeMarkdownHref(src) : null;
      return safe ? (
        <a href={safe} target="_blank" rel="noopener noreferrer">
          {alt || safe}
        </a>
      ) : (
        <span>{alt}</span>
      );
    },
    table: ({ node: _node, ...props }) => (
      <div className="prose-table">
        <table {...props} />
      </div>
    ),
  };
}

/**
 * Object prose: descriptions, terrain, procedures. Raw HTML is never rendered. With a
 * `linkObject`, an id it knows (`isObject`) reads as a link to that object.
 */
export function Markdown({
  children,
  className,
  isObject,
  linkObject,
}: {
  children: string;
  className?: string;
  isObject?: (id: string) => boolean;
  linkObject?: ObjectLinker;
}) {
  const plugins = useMemo(
    () => [remarkHeadings, remarkCorpus(isObject)] as Options["remarkPlugins"],
    [isObject],
  );
  const components = useMemo(() => componentsFor(linkObject), [linkObject]);
  return (
    <div className={className ? `prose ${className}` : "prose"}>
      <Suspense fallback={<p className="prose-plain">{children}</p>}>
        <ReactMarkdown remarkPlugins={plugins} components={components}>
          {children}
        </ReactMarkdown>
      </Suspense>
    </div>
  );
}
