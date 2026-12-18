// Schema canvas layout helpers — the shape of what the canvas remembers:
// where every node sits plus where the user had the canvas scrolled/zoomed to.
import type { SchemaNodePositions, SchemaViewport } from "@querydeck/types";

/** Default node grid of the schema canvas. */
export const GRAPH_COLUMNS = 3;
export const NODE_GAP_X = 260;
export const NODE_GAP_Y = 220;

/** Everything the canvas remembers: where the nodes are, which are hidden and where the user looks. */
export interface CanvasLayout {
  positions: SchemaNodePositions;
  viewport: SchemaViewport | null;
  hiddenNodes: string[];
}

/** A node as far as the layout is concerned. */
interface LayoutNode {
  id: string;
  position?: { x?: number; y?: number };
}

function round(value: number): number {
  return Math.round(value);
}

function positionOf(node: LayoutNode): { x: number; y: number } {
  const x = node.position?.x;
  const y = node.position?.y;
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) {
    return { x: 0, y: 0 };
  }
  return { x: round(x), y: round(y) };
}

/** Current node positions as a plain map — every node of the canvas. */
export function collectPositions(nodes: LayoutNode[]): SchemaNodePositions {
  const out: SchemaNodePositions = {};
  for (const n of nodes) out[n.id] = positionOf(n);
  return out;
}

/**
 * Positions of every node with the dragged node's live position applied.
 * The dragged node is passed separately because React Flow reports the position of
 * the node being dragged while the node list may still hold the previous frame.
 */
export function positionsWith(nodes: LayoutNode[], dragged: LayoutNode | null | undefined): SchemaNodePositions {
  const out = collectPositions(nodes);
  if (dragged?.id) out[dragged.id] = positionOf(dragged);
  return out;
}

/** Remembered positions override the default grid; unknown nodes keep their slot. */
export function applyPositions<T extends LayoutNode>(nodes: T[], positions?: SchemaNodePositions | null): T[] {
  if (!positions) return nodes;
  const saved = Object.entries(positions);
  if (saved.length === 0) return nodes;
  return nodes.map((n) => (positions[n.id] ? { ...n, position: positions[n.id] } : n));
}

/** Default grid slot of a node — used when nothing was saved yet and on reset. */
export function defaultNodePosition(index: number): { x: number; y: number } {
  return { x: (index % GRAPH_COLUMNS) * NODE_GAP_X, y: Math.floor(index / GRAPH_COLUMNS) * NODE_GAP_Y };
}

/**
 * Hidden node ids limited to the nodes currently in the graph. Missing/empty data
 * means every node is shown, and an empty visible set falls back to showing all nodes.
 */
export function resolveHiddenNodes(hidden: string[] | null | undefined, nodeIds: string[]): string[] {
  if (!hidden?.length || nodeIds.length === 0) return [];
  const nodeSet = new Set(nodeIds);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of hidden) {
    if (typeof id === "string" && nodeSet.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  if (out.length >= nodeSet.size) return [];
  return out.sort();
}

/** Toggle one node's visibility, normalizing an all-hidden selection back to "show all". */
export function toggleNodeVisibility(hidden: string[], nodeIds: string[], nodeId: string, visible: boolean): string[] {
  const next = hidden.filter((id) => id !== nodeId);
  if (!visible) next.push(nodeId);
  return resolveHiddenNodes(next, nodeIds);
}

/** Stable key of a layout — used to skip writes that would not change anything. */
export function layoutKey(layout: CanvasLayout, scope: string): string {
  return `${scope}:${JSON.stringify(layout)}`;
}
