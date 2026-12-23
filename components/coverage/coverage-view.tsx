"use client";
import type { View } from "@/lib/explorer/route";

export function CoverageView({
  view,
}: {
  view: Extract<View, { page: "coverage" }>;
}) {
  return <div className="notice">CoverageView</div>;
}
