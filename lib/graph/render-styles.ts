/** Graph layout topology — how nodes are positioned in space. */
export type GraphLayoutTopology = "force" | "circular" | "type-bands" | "grid";

/**
 * How far an edge bows from the straight line, as a share of its length. Sigma's curved
 * path and the focus overlay's SVG curves both read it, so the two stay on one line.
 */
export const EDGE_CURVATURE = 0.25;

export const VOCAB_NODE_SIZE = 6;

export const TOPOLOGY_PRESETS: {
  id: GraphLayoutTopology;
  label: string;
  description: string;
}[] = [
  {
    id: "force",
    label: "Force-directed",
    description: "Organic clusters via ForceAtlas2",
  },
  {
    id: "circular",
    label: "Circular",
    description: "Nodes arranged on a ring",
  },
  {
    id: "type-bands",
    label: "Type bands",
    description: "Horizontal bands by object type",
  },
  {
    id: "grid",
    label: "Grid",
    description: "Even rows and columns",
  },
];
