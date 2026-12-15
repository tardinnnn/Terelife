import assert from "node:assert/strict";
import { test } from "node:test";
import { Input } from "../web/src/core/input.js";

test("ação contínua lê o conjunto de teclas (W e seta)", () => {
  const input = new Input();
  assert.equal(input.actionDown("forward"), false);
  input.keys.add("KeyW");
  assert.equal(input.actionDown("forward"), true);
  input.keys.delete("KeyW");
  input.keys.add("ArrowUp");
  assert.equal(
    input.actionDown("forward"),
    true,
    "alias de seta continua funcionando",
  );
});

test("actionFor casa o código da vez com o binding", () => {
  const input = new Input();
  assert.equal(input.actionFor("KeyF", "toggleVehicle"), true);
  assert.equal(input.actionFor("KeyF", "forward"), false);
  assert.equal(input.actionFor("F3", "diag"), true);
});

test("remapear uma ação troca a tecla sem apagar as outras", () => {
  const input = new Input();
  input.bind("forward", ["KeyI"]);
  input.keys.add("KeyW");
  assert.equal(input.actionDown("forward"), false);
  input.keys.add("KeyI");
  assert.equal(input.actionDown("forward"), true);
  assert.equal(input.actionFor("KeyI", "forward"), true);
});

test("ação desconhecida não quebra", () => {
  const input = new Input();
  assert.equal(input.actionDown("naoExiste"), false);
  assert.equal(input.actionFor("KeyW", "naoExiste"), false);
});
