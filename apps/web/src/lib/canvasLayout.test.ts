import { describe, expect, test } from "bun:test";
import {
  applyPositions,
  collectPositions,
  defaultNodePosition,
  layoutKey,
  positionsWith,
  resolveHiddenNodes,
  toggleNodeVisibility,
} from "./canvasLayout";

const NODES = [
  { id: "public.users", position: { x: 0, y: 0 } },
  { id: "public.orders", position: { x: 260, y: 0 } },
  { id: "public.items", position: { x: 520, y: 220 } },
];

describe("canvas layout", () => {
  test("collects the position of every node", () => {
    expect(collectPositions(NODES)).toEqual({
      "public.users": { x: 0, y: 0 },
      "public.orders": { x: 260, y: 0 },
      "public.items": { x: 520, y: 220 },
    });
  });

  test("a drag keeps every other node in the layout", () => {
    // React Flow reports only the dragged node — the layout must still cover all nodes.
    const dragged = { id: "public.users", position: { x: 120, y: 340 } };
    const positions = positionsWith(NODES, dragged);
    expect(Object.keys(positions).sort()).toEqual(["public.items", "public.orders", "public.users"]);
    expect(positions["public.users"]).toEqual({ x: 120, y: 340 });
    expect(positions["public.orders"]).toEqual({ x: 260, y: 0 });
    expect(positions["public.items"]).toEqual({ x: 520, y: 220 });
  });

  test("positions are rounded and never NaN", () => {
    const positions = collectPositions([{ id: "a", position: { x: 10.4, y: -3.6 } }]);
    expect(positions.a).toEqual({ x: 10, y: -4 });
    const broken = collectPositions([{ id: "a", position: { x: undefined as unknown as number, y: 1 } }]);
    expect(broken.a).toEqual({ x: 0, y: 0 });
  });

  test("saved positions override the grid, unknown ids are ignored", () => {
    const nodes = applyPositions(NODES, { "public.orders": { x: 5, y: 6 } });
    expect(nodes[1].position).toEqual({ x: 5, y: 6 });
    expect(nodes[0].position).toEqual({ x: 0, y: 0 });
    // A layout for a table that no longer exists must not break the canvas.
    expect(applyPositions(NODES, { "public.gone": { x: 1, y: 1 } })[0].position).toEqual({ x: 0, y: 0 });
  });

  test("the default grid lays nodes out in rows of three", () => {
    expect(defaultNodePosition(0)).toEqual({ x: 0, y: 0 });
    expect(defaultNodePosition(2)).toEqual({ x: 520, y: 0 });
    expect(defaultNodePosition(3)).toEqual({ x: 0, y: 220 });
  });

  test("the layout key is scope aware", () => {
    const layout = { positions: { a: { x: 1, y: 2 } }, viewport: null, hiddenNodes: [] };
    expect(layoutKey(layout, "public")).not.toBe(layoutKey(layout, "billing"));
    expect(layoutKey(layout, "public")).toBe(layoutKey(layout, "public"));
  });

  test("hidden nodes are limited to the current graph and empty means show all", () => {
    const ids = ["public.users", "public.orders", "public.items"];
    expect(resolveHiddenNodes([], ids)).toEqual([]);
    expect(resolveHiddenNodes(["public.gone", "public.orders"], ids)).toEqual(["public.orders"]);
    expect(resolveHiddenNodes(["public.users", "public.orders", "public.items"], ids)).toEqual([]);
  });

  test("toggling visibility hides and shows a node, and deselecting all shows every node", () => {
    const ids = ["public.users", "public.orders"];
    const hidden = toggleNodeVisibility([], ids, "public.users", false);
    expect(hidden).toEqual(["public.users"]);
    expect(toggleNodeVisibility(hidden, ids, "public.users", true)).toEqual([]);
    expect(toggleNodeVisibility(hidden, ids, "public.orders", false)).toEqual([]);
  });
});
