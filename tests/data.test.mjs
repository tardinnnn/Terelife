import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const readJson = (rel) =>
  JSON.parse(readFileSync(new URL(`../web/${rel}`, import.meta.url), "utf8"));

test("config.json: presets baixo<médio<alto em pós e raios coerentes", () => {
  const cfg = readJson("data/config.json");
  for (const name of ["baixo", "medio", "alto"]) {
    assert.ok(cfg.presets[name], `preset ${name} existe`);
  }
  assert.ok(cfg.presets.baixo.postMax < cfg.presets.medio.postMax);
  assert.ok(cfg.presets.medio.postMax < cfg.presets.alto.postMax);
  assert.ok(cfg.presets.baixo.load <= cfg.presets.medio.load);
  assert.ok(cfg.presets.medio.load <= cfg.presets.alto.load);
  assert.ok(cfg.roadWidths.motorway > cfg.roadWidths.footway);
  assert.ok(Math.abs(cfg.spawn.lat) > 20 && Math.abs(cfg.spawn.lon) > 40);
});

test("mission01.json: 4 estágios com textos e números jogáveis", () => {
  const m = readJson("data/missions/mission01.json");
  assert.equal(m.stages.length, 4);
  assert.ok(m.stages[0].text.includes("Caramelo"));
  assert.ok(m.stages[1].timeLimit > 0 && m.stages[1].fiscalSpeed > 0);
  assert.ok(m.stages[2].snackMaxDistance > m.stages[2].snackIdealDistance);
  assert.ok(m.stages[2].snackIdealDistance > m.stages[2].snackMinDistance);
  assert.ok(m.stages[3].duration > 0);
  assert.ok(m.complete.money > 0 && m.complete.text.includes("{name}"));
});

test("diálogos pt-br: painel de nome completo", () => {
  const d = readJson("data/dialogs/pt-br.json");
  for (const k of [
    "title",
    "prompt",
    "placeholder",
    "defaultName",
    "confirmButton",
  ]) {
    assert.ok(d.namePanel[k]?.length > 0, `namePanel.${k}`);
  }
  assert.ok(d.hud.weaponHandsEmpty?.length > 0);
});
