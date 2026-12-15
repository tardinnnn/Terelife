import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildRoadGraph,
  nearestNode,
  nodeKeyOf,
  shortestPath,
} from "../web/src/world/roadGraph.js";

const seg = (ax, az, bx, bz, highway = "residential") => ({
  ax,
  az,
  bx,
  bz,
  len: Math.hypot(bx - ax, bz - az),
  width: 6,
  highway,
});

function fakeChunks() {
  // duas quadras ligadas: (0,0)-(100,0)-(100,100)
  return new Map([
    ["0,0", { segs: [seg(0, 0, 100, 0), seg(100, 0, 100, 100)] }],
  ]);
}

test("nodeKeyOf é estável e distingue pontos distantes", () => {
  assert.equal(nodeKeyOf(3, 4), nodeKeyOf(3, 4));
  assert.notEqual(nodeKeyOf(0, 0), nodeKeyOf(100, 0));
});

test("buildRoadGraph monta nós e arestas dos blocos", () => {
  const g = buildRoadGraph(fakeChunks());
  assert.ok(g.nodes.size >= 3);
  assert.equal(g.edges.length, 2);
  // via bidirecional: o nó do meio acumula as duas arestas
  const mid = g.nodes.get(nodeKeyOf(100, 0));
  assert.ok(mid.segs.length >= 2);
});

test("nearestNode acha o nó mais perto", () => {
  const g = buildRoadGraph(fakeChunks());
  const n = nearestNode(g, 2, 3);
  assert.ok(Math.hypot(n.x - 0, n.z - 0) < 10);
});

test("shortestPath liga ponta a ponta pela quadra", () => {
  const g = buildRoadGraph(fakeChunks());
  const path = shortestPath(g, nodeKeyOf(0, 0), nodeKeyOf(100, 100));
  assert.ok(path && path.length === 2);
});
