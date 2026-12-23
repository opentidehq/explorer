import type { Metadata } from "next";
import { ExplorerApp } from "@/components/shell/explorer-app";
import {
  loadBundleSync,
  objectMetadataSync,
  objectRouteParams,
} from "@/lib/data/server";
import { TYPE_LABELS } from "@/lib/opentide/type-names";
import type { ObjectType } from "@/lib/opentide/types";
import { openGraph, siteName } from "../../open-graph";

const ROUTE_TYPES: Record<string, ObjectType> = {
  threats: "threat",
  objectives: "objective",
  signals: "signal",
  rules: "rule",
};

type Params = { type: string; uuid: string };

// Permalinks exist for every object in the bundle, and only for those.
export const dynamicParams = false;

export function generateStaticParams(): Params[] {
  return objectRouteParams(loadBundleSync());
}

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { type, uuid } = await params;
  const found = objectMetadataSync(uuid);
  if (!found || ROUTE_TYPES[type] !== found.summary.type) return {};
  const { summary, description } = found;
  const title = summary.name;
  const lead = `${TYPE_LABELS[summary.type]} in ${siteName()}`;
  return {
    title,
    description: description ?? lead,
    openGraph: { ...openGraph(), title, description: description ?? lead },
  };
}

export default async function ObjectRoutePage({
  params,
}: {
  params: Promise<Params>;
}) {
  const { uuid } = await params;
  const found = objectMetadataSync(uuid);
  return (
    <ExplorerApp
      title={found?.summary.name ?? siteName()}
      lead={found?.description}
    />
  );
}
