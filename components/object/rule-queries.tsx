"use client";

import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { ObjectAnalysis } from "@/components/code/use-object-analysis";
import { RawFields } from "@/components/object/details";
import { sentence, type ObjectProps } from "@/components/object/parts";
import { QueryBox } from "@/components/object/query-box";
import { PlatformLogo } from "@/components/platform-logo";
import {
  platformQueries,
  platformSettings,
  queryLanguage,
} from "@/lib/explorer/queries";
import { asRecord, asText } from "@/lib/opentide/json";
import { platformLabel } from "@/lib/opentide/platforms";

function PlatformName({ platform }: { platform: string }) {
  return (
    <>
      <PlatformLogo platform={platform} size={20} decorative />
      <b>{platformLabel(platform)}</b>
    </>
  );
}

/** The platforms a rule is written for, as the tabs of its query's box. */
function PlatformTabs({
  platforms,
  shown,
  panel,
  onShow,
}: {
  platforms: readonly string[];
  shown: string;
  panel: string;
  onShow: (platform: string) => void;
}) {
  if (platforms.length === 1) {
    return (
      <span className="ob-platform">
        <PlatformName platform={shown} />
      </span>
    );
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const at = platforms.indexOf(shown);
    const to = {
      ArrowRight: at + 1,
      ArrowLeft: at - 1,
      Home: 0,
      End: -1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    onShow(platforms.at(to % platforms.length)!);
  };
  return (
    <span className="ob-platform-tabs" role="tablist" aria-label="Platform">
      {platforms.map((platform) => (
        <button
          key={platform}
          type="button"
          role="tab"
          title={platformLabel(platform)}
          aria-selected={platform === shown}
          aria-controls={panel}
          tabIndex={platform === shown ? 0 : -1}
          onClick={() => onShow(platform)}
          onKeyDown={onKeyDown}
        >
          <PlatformName platform={platform} />
        </button>
      ))}
    </span>
  );
}

/** Settings shown before the rest is asked for: when it runs and what makes it fire. */
const SETTINGS = 6;

/** What the rule runs on each platform: its queries first, then how it is set up there. */
export function RuleQueries({
  summary,
  body,
  document,
}: ObjectProps & { document: ObjectAnalysis }) {
  const configurations = asRecord(body["configurations"]);
  const platforms = Object.keys(configurations ?? {});
  const [chosen, setChosen] = useState<string | null>(null);
  const platform = chosen ?? platforms[0];
  const queries = useMemo(
    () => (platform ? platformQueries(body, platform) : []),
    [body, platform],
  );
  const panel = useId();
  const root = useRef<HTMLDivElement>(null);
  // Another platform is another box, tabs included: the focus goes on to its tab.
  useLayoutEffect(() => {
    if (!chosen) return;
    root.current
      ?.querySelector<HTMLElement>("[role=tab][aria-selected=true]")
      ?.focus({ preventScroll: true });
  }, [chosen]);
  if (!platform) {
    return (
      <p className="ob-none">This rule is not written for a platform yet.</p>
    );
  }

  const status = asText(asRecord(configurations?.[platform])?.["status"]);
  const settings = platformSettings(body, platform);
  const tabs = (
    <PlatformTabs
      platforms={platforms}
      shown={platform}
      panel={panel}
      onShow={setChosen}
    />
  );
  const statusNote = status ? <span>{sentence(status)}</span> : null;
  return (
    <div className="ob-queries" ref={root}>
      <div
        className="ob-boxes"
        id={panel}
        role={platforms.length > 1 ? "tabpanel" : undefined}
        aria-label={platformLabel(platform)}
      >
        {queries.map((query, i) => {
          const language = queryLanguage(body, platform, query);
          return (
            <QueryBox
              key={`${platform} ${query.path.join(".")}`}
              id={summary.uuid}
              query={query}
              document={document}
              label={`${platformLabel(platform)}, ${query.name}`}
              title={
                <>
                  {i ? null : tabs}
                  {queries.length > 1 ? <em>{query.name}</em> : null}
                </>
              }
              note={
                <>
                  {i ? null : statusNote}
                  {language ? <span>{language}</span> : null}
                </>
              }
            />
          );
        })}
        {queries.length ? null : (
          <div className="code">
            <div className="code-bar">
              {tabs}
              <span className="code-tools">{statusNote}</span>
            </div>
            <p className="code-none">No query is written for it.</p>
          </div>
        )}
      </div>
      {settings.length ? (
        <RawFields key={platform} fields={settings} first={SETTINGS} />
      ) : null}
    </div>
  );
}
