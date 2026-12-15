// Smoke test: abre o jogo num Chrome/Edge headless via CDP e falha se houver
// qualquer erro de console ou se o jogo não ficar pronto (window.__terelife +
// tela de loading escondida) dentro do timeout.
// Uso: node tools/smoke.mjs [--timeout=90000]   (ou: npm run smoke, a partir de web/)
// Sobe o serve.py se a porta 8765 estiver livre; usa TERELIFE_BROWSER p/ forçar o executável.
import { spawn, execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const GAME_URL = "http://127.0.0.1:8765/";
const TIMEOUT_MS = Number(
  process.argv.find((a) => a.startsWith("--timeout="))?.slice(10) ||
    process.env.SMOKE_TIMEOUT_MS ||
    90000,
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findBrowser() {
  if (process.env.TERELIFE_BROWSER) return process.env.TERELIFE_BROWSER;
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  if (process.platform !== "win32")
    candidates.push("google-chrome", "chromium", "microsoft-edge", "chrome");
  for (const c of candidates) {
    if (c.includes("\\") && existsSync(c)) return c;
    if (!c.includes("\\")) return c; // nome no PATH (linux/mac): deixa o spawn decidir
  }
  return null;
}

async function serverUp() {
  try {
    const r = await fetch(GAME_URL, { signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch {
    return false;
  }
}

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const v = await fn().catch(() => null);
    if (v) return v;
    await sleep(500);
  }
  throw new Error(`timeout esperando ${label} (${timeoutMs}ms)`);
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const r = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails)
      throw new Error(r.exceptionDetails.text || "evaluate falhou");
    return r.result?.value;
  }
}

let serverProc = null,
  browserProc = null,
  profileDir = null;
async function cleanup() {
  const killTree = (proc) => {
    if (!proc?.pid) return;
    if (process.platform === "win32")
      execFile("taskkill", ["/T", "/F", "/PID", String(proc.pid)], () => {});
    else proc.kill("SIGKILL");
  };
  killTree(browserProc);
  killTree(serverProc);
  if (profileDir)
    setTimeout(() => rmSync(profileDir, { recursive: true, force: true }), 500);
}

async function main() {
  const exe = findBrowser();
  if (!exe) {
    console.error(
      "[smoke] nenhum Chrome/Edge encontrado (defina TERELIFE_BROWSER)",
    );
    process.exit(2);
  }
  if (!(await serverUp())) {
    console.log("[smoke] servidor fora do ar — subindo tools/serve.py");
    serverProc = spawn(
      process.platform === "win32" ? "py" : "python3",
      ["tools/serve.py"],
      { cwd: ROOT, stdio: "ignore" },
    );
    await waitFor(serverUp, 20000, "servidor responder");
  }
  profileDir = mkdtempSync(join(tmpdir(), "terelife-smoke-"));
  browserProc = spawn(
    exe,
    [
      "--headless=new",
      "--remote-debugging-port=9229",
      `--user-data-dir=${profileDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-dev-shm-usage",
      "--use-angle=swiftshader",
      "--window-size=1280,720",
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  const target = await waitFor(
    async () => {
      const r = await fetch("http://127.0.0.1:9229/json/list", {
        signal: AbortSignal.timeout(2000),
      });
      const list = await r.json();
      return (
        list.find((t) => t.type === "page" && t.webSocketDebuggerUrl) || null
      );
    },
    30000,
    "CDP do navegador",
  );

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res);
    ws.addEventListener("error", rej);
  });
  const cdp = new Cdp(ws);
  await cdp.send("Runtime.enable");
  await cdp.send("Page.enable");
  await cdp.send("Log.enable");
  const t0 = Date.now();
  await cdp.send("Page.navigate", { url: GAME_URL });

  const ready = await waitFor(
    async () => {
      const v = await cdp.evaluate(
        `!!(window.__terelife && document.getElementById('loading')?.style.display === 'none')`,
      );
      return v || null;
    },
    TIMEOUT_MS,
    "jogo pronto (__terelife + loading oculto)",
  ).catch(() => null);

  await sleep(1500); // deixa renderizar e coletar erros tardios
  const errors = [];
  for (const ev of cdp.events) {
    if (ev.method === "Runtime.exceptionThrown") {
      errors.push(
        "exception: " +
          (ev.params.exceptionDetails?.exception?.description ||
            ev.params.exceptionDetails?.text ||
            ""),
      );
    } else if (
      ev.method === "Runtime.consoleAPICalled" &&
      ev.params.type === "error"
    ) {
      errors.push(
        "console.error: " +
          ev.params.args.map((a) => a.value ?? a.description ?? "").join(" "),
      );
    } else if (
      ev.method === "Log.entryAdded" &&
      ev.params.entry.level === "error"
    ) {
      const text = ev.params.entry.text || "";
      const url = ev.params.entry.url || "";
      if (!/favicon/.test(url) && !/favicon/.test(text))
        errors.push("log: " + text + (url ? ` (${url})` : ""));
    }
  }
  const info = ready
    ? await cdp
        .evaluate(
          `({
    title: document.title,
    chunks: window.__terelife.loadedChunks.size,
    preset: window.__terelife.qualityPreset,
  })`,
        )
        .catch(() => null)
    : null;

  console.log(
    `[smoke] pronto=${!!ready} em ${Date.now() - t0}ms · info=${JSON.stringify(info)}`,
  );
  if (errors.length) {
    console.error("[smoke] FALHOU com erros de console:");
    for (const e of errors.slice(0, 20)) console.error("  -", e.slice(0, 300));
  }
  await cleanup();
  process.exit(ready && !errors.length ? 0 : 1);
}

main().catch(async (err) => {
  console.error("[smoke] erro:", err.message);
  await cleanup();
  process.exit(2);
});
