"use client";

import { useMemo, useState } from "react";
import { useCatalog } from "@/components/shell/explorer-state";
import { CheckIcon, CloseIcon, DownIcon } from "@/components/shell/icons";
import { Popover } from "@/components/shell/popover";
import { plural } from "@/components/ui/plural";
import { libraryActors } from "@/lib/explorer/coverage-models";
import type { AttackShow } from "@/lib/explorer/route";
import type { AttackMatrixModel } from "@/lib/graph/attack-mapping";
import { actorStanding, type ActorStanding } from "@/lib/graph/attack-overlay";
import { foldText } from "@/lib/search/text";

/** More than anyone reads: past this, a letter or two finds the actor. */
const SHOWN = 100;

interface Choice {
  name: string;
  standing: ActorStanding;
}

/** Whose techniques to look at: each actor with how many of its techniques no rule looks for. */
export function ActorMenu({
  model,
  picked,
  onPick,
}: {
  model: AttackMatrixModel;
  picked: readonly string[];
  onPick: (actors: string[]) => void;
}) {
  const label =
    picked.length > 1 ? `${picked.length} actors` : (picked[0] ?? "Actors");
  return (
    <Popover
      button={
        <>
          <span className="cut">{label}</span> <DownIcon />
        </>
      }
      buttonClass={picked.length ? "btn cov-picked" : "btn"}
      label="Actors"
      className="cov-actors"
    >
      {() => <Choices model={model} picked={picked} onPick={onPick} />}
    </Popover>
  );
}

function Choices({
  model,
  picked,
  onPick,
}: {
  model: AttackMatrixModel;
  picked: readonly string[];
  onPick: (actors: string[]) => void;
}) {
  const catalog = useCatalog();
  const [text, setText] = useState("");
  /** Those picked when the menu opened stay on top; a click moves nothing. */
  const [first] = useState(() => new Set(picked));
  const choices = useMemo(
    () =>
      [...libraryActors(catalog)]
        .flatMap(([name, techniques]): Choice[] => {
          const standing = actorStanding(model, techniques);
          return standing.techniques ? [{ name, standing }] : [];
        })
        .toSorted(
          (a, b) =>
            Number(first.has(b.name)) - Number(first.has(a.name)) ||
            b.standing.techniques - a.standing.techniques ||
            a.name.localeCompare(b.name, "en"),
        ),
    [catalog, model, first],
  );
  const word = foldText(text.trim());
  const matching = choices.filter(
    ({ name }) => !word || foldText(name).includes(word),
  );
  return (
    <>
      <input
        className="input lib-typeahead"
        data-autofocus=""
        type="text"
        aria-label="Find an actor"
        placeholder="Type to find"
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown") return;
          event.preventDefault();
          event.currentTarget.parentElement
            ?.querySelector<HTMLElement>("[role^=menuitem]")
            ?.focus();
        }}
      />
      <p className="menu-head cov-actor-head">
        Techniques of the threats that name them <span>no rule</span>
      </p>
      <div role="menu" aria-label="Actors">
        {matching.slice(0, SHOWN).map(({ name, standing }) => {
          const on = picked.includes(name);
          return (
            <button
              key={name}
              type="button"
              role="menuitemcheckbox"
              aria-checked={on}
              className="menu-item"
              onClick={() =>
                onPick(
                  on
                    ? picked.filter((other) => other !== name)
                    : [...picked, name],
                )
              }
            >
              <span className="lib-check">{on ? <CheckIcon /> : null}</span>
              <span className="cut">{name}</span>
              <span className="n">
                {standing.techniques - standing.rules} of {standing.techniques}
              </span>
            </button>
          );
        })}
      </div>
      {matching.length > SHOWN ? (
        <p className="menu-head">
          {matching.length - SHOWN} more. Type to find them.
        </p>
      ) : null}
      {matching.length ? null : (
        <p className="menu-head">
          {word
            ? `No actor matches “${text.trim()}”.`
            : "No threat with a technique of this matrix names an actor."}
        </p>
      )}
    </>
  );
}

/** The actors picked, and what the library has against them. */
export function ActorStrip({
  model,
  theirs,
  picked,
  platform,
  show,
  onPick,
  onShow,
}: {
  model: AttackMatrixModel;
  theirs: ReadonlySet<string>;
  picked: readonly string[];
  /** The one platform whose rules count, by name; null when all do. */
  platform: string | null;
  show: AttackShow;
  onPick: (actors: string[]) => void;
  onShow: (show: AttackShow) => void;
}) {
  const { techniques, gaps, objective, rules } = actorStanding(model, theirs);
  const on = platform ? ` on ${platform}` : "";
  const pick = (value: AttackShow, says: string) => (
    <button
      type="button"
      className="cov-says"
      aria-pressed={show === value}
      onClick={() => onShow(value)}
    >
      {says}
    </button>
  );
  return (
    <div className="cov-strip">
      {picked.map((name) => (
        <span key={name} className="chip">
          <span className="cut">{name}</span>
          <button
            type="button"
            className="x"
            aria-label={`Remove ${name}`}
            onClick={() => onPick(picked.filter((other) => other !== name))}
          >
            <CloseIcon size={12} />
          </button>
        </span>
      ))}
      <span>
        {picked.length > 1 ? "use" : "uses"}{" "}
        {pick("used", plural(techniques, "technique"))} here:{" "}
        {pick("gaps", `${gaps} without an objective`)},{" "}
        {pick("objective", `${objective} with an objective, no rule${on}`)},{" "}
        {pick("rules", `${rules} with a rule${on}`)}
      </span>
      <span className="mut cov-basis">
        From the threats that name {picked.length > 1 ? "them" : "it"}
      </span>
    </div>
  );
}
