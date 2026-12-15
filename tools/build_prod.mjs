// Build de produção: bundle + minifica o jogo (esbuild) numa pasta dist/
// espelhada em web/ — um arquivo JS só pro main e pro worker, estáticos copiados.
// Uso: node tools/build_prod.mjs   (ou: npm run build:prod, a partir de web/)
// Servir: py tools\serve.py 8765 dist
// esbuild é devDependency de web/ — import relativo porque este script mora em tools/
import * as esbuild from "../web/node_modules/esbuild/lib/main.js";
import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEB = join(ROOT, "web");
const DIST = join(ROOT, "dist");

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

const alias = {
  three: join(WEB, "vendor/three.module.js"),
  "three/addons": join(WEB, "vendor/examples/jsm"),
  "@three.ez/instanced-mesh": join(WEB, "vendor/instanced-mesh/index.js"),
  "bvh.js": join(WEB, "vendor/bvh/index.js"),
};

await esbuild.build({
  entryPoints: [join(WEB, "main.js")],
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  outfile: join(DIST, "main.bundle.js"),
  alias,
  logLevel: "info",
});
await esbuild.build({
  entryPoints: [join(WEB, "worker.js")],
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  outfile: join(DIST, "worker.js"),
  logLevel: "info",
});

// index.html sem importmap, apontando pro bundle
let html = readFileSync(join(WEB, "index.html"), "utf8");
html = html.replace(/<script type="importmap">[\s\S]*?<\/script>/, "");
html = html.replace(/src="\.\/main\.js[^"]*"/, 'src="./main.bundle.js"');
writeFileSync(join(DIST, "index.html"), html);

// estáticos (mesmas paths relativas que o jogo busca em runtime)
for (const item of ["style.css", "data", "textures", "assets", "chunks500"]) {
  cpSync(join(WEB, item), join(DIST, item), { recursive: true });
}
// decoder Draco é buscado em runtime por path fixo (./vendor/.../draco/gltf/)
cpSync(
  join(WEB, "vendor/examples/jsm/libs/draco"),
  join(DIST, "vendor/examples/jsm/libs/draco"),
  { recursive: true },
);

console.log("[prod] dist/ pronta — servir com: py tools\\serve.py 8765 dist");
