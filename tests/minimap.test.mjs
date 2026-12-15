import assert from "node:assert/strict";
import { test } from "node:test";
import { Minimap } from "../web/src/world/minimap.js";

const stubCtx = () =>
  new Proxy(
    {},
    {
      get: () => () => {},
      set: () => true,
    },
  );
const fakeCanvas = () => ({ getContext: () => stubCtx() });
const deps = () => ({
  origin: { lat: -22.4374, lon: -42.9777 },
  metersPerDegLon: 102904,
  metersPerDegLat: 111320,
  worldHalf: 4600,
  missionTargetPos: () => null,
});

test("draw sem imagem nem base não explode (retorno cedo)", () => {
  const mm = new Minimap(fakeCanvas(), deps());
  assert.doesNotThrow(() => mm.draw({ x: 0, z: 0, heading: 0 }));
});

test("draw com base presente desenha marcador sem explodir", () => {
  const mm = new Minimap(fakeCanvas(), deps());
  mm.base = { ...fakeCanvas(), width: 440, height: 440 };
  assert.doesNotThrow(() => mm.draw({ x: 100, z: -50, heading: 1.2 }));
});

test("segmentos acumulam para a base redesenhada", () => {
  const mm = new Minimap(fakeCanvas(), deps());
  mm.segments.push([0, 0, 10, 10], [10, 10, 20, 0]);
  assert.equal(mm.segments.length, 2);
  mm.segments.length = 0;
  assert.equal(mm.segments.length, 0);
});
