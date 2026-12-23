"use client";

import { FloatingCard, type Anchor } from "@/components/code/floating-card";
import { Markdown } from "@/components/ui/markdown";
import {
  SEVERITY_LABEL,
  severityOf,
  type Diagnostic,
  type Position,
} from "@/lib/lsp/protocol";

export interface HoverState {
  /** The panel position the card describes. */
  position: Position;
  markdown: string | null;
  findings: Diagnostic[];
  anchor: Anchor;
}

/** What the language server knows about a token, and the findings on it. */
export function HoverCard({
  id,
  state,
  onPointerEnter,
  onPointerLeave,
}: {
  id?: string;
  state: HoverState;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}) {
  return (
    <FloatingCard
      id={id}
      anchor={state.anchor}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      {state.findings.map((finding, i) => {
        const label = SEVERITY_LABEL[severityOf(finding)];
        return (
          <p key={i} className="hov-finding" data-s={label}>
            <b>{label}</b> {finding.message}{" "}
            {finding.code === undefined ? null : (
              <code>{String(finding.code)}</code>
            )}
          </p>
        );
      })}
      {state.markdown ? <Markdown>{state.markdown}</Markdown> : null}
    </FloatingCard>
  );
}
