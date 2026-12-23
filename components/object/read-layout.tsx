import type { ReactNode } from "react";

/**
 * The reading view's parts. Narrow, they follow one another: what the object is about first,
 * its facts, its text, then where it comes from. Wide, the facts stand beside the rest.
 */
export function ReadLayout({
  top,
  facts,
  about,
  children,
}: {
  top?: ReactNode;
  facts: ReactNode;
  about: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="ob-read">
      <div className="ob-column">
        <div className="ob-top">{top}</div>
        <div className="ob-main">{children}</div>
      </div>
      <div className="ob-column">
        <div className="ob-side">{facts}</div>
        <div className="ob-about">{about}</div>
      </div>
    </div>
  );
}
