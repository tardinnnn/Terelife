// Lint honesto do projeto hoje: sintaxe de todos os .js do jogo (fora vendor/).
// Sem dependências novas — o three/rapier são vendored e não há ESLint no repo;
// subir um ESLint real é trabalho à parte (centenas de avisos legados).
// Uso: node tools/check-syntax.mjs   (ou: npm run lint, a partir de web/)
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEB = join(ROOT, "web");

function* walkJs(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "vendor" || e.name === "node_modules") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walkJs(p);
    else if (e.name.endsWith(".js")) yield p;
  }
}

const tmp = mkdtempSync(join(tmpdir(), "terelife-lint-"));
let total = 0,
  fail = 0;
try {
  for (const f of walkJs(WEB)) {
    total++;
    const out = join(tmp, `f${total}.mjs`);
    copyFileSync(f, out); // .mjs: node --check trata como módulo (import/export)
    try {
      execFileSync(process.execPath, ["--check", out], { stdio: "pipe" });
    } catch (err) {
      fail++;
      console.error("FAIL", f.slice(ROOT.length + 1));
      console.error(
        String(err.stderr || err.message)
          .split("\n")
          .slice(0, 4)
          .join("\n"),
      );
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(`syntax: ${total - fail}/${total} arquivos OK`);
process.exit(fail ? 1 : 0);
