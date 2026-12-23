"use client";
import type { View } from "@/lib/explorer/route";

export function ChecksView({
  view,
}: {
  view: Extract<View, { page: "checks" }>;
}) {
  return <div className="notice">ChecksView</div>;
}
