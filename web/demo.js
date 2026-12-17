// MADS in-browser demo: boots Debian (arm64) on unkernel, starts a MADS
// broker, a source and a filter in three terminals, and shows mads-dashboard
// (X11 on the guest framebuffer) on a canvas.
import {
  createKernel, checkSupport, DOM_CODE_TO_LINUX, BTN_LEFT, BTN_RIGHT, BTN_MIDDLE,
} from "./vendor/unkernel/web.mjs";
import { openChunkedDisk } from "./chunked-disk.js";
import { startScriptsPanel } from "./scripts-panel.js";

const params = new URLSearchParams(location.search);
// img/mads-demo.json: the image split in parts (see chunked-disk.js);
// a plain .erofs URL is read directly.
const IMAGE = params.get("image") ?? "img/mads-demo.json";
const SCREEN = { width: 1280, height: 720 };

const AGENTS = [
  { id: "broker", cmd: "mads broker -s /opt/mads-demo/mads.ini" },
  { id: "source", cmd: "mads source signals.plugin -s tcp://localhost:9092" },
  { id: "filter", cmd: "mads filter lowpass.plugin -s tcp://localhost:9092" },
];

const statusEl = document.getElementById("status");
const overlay = document.getElementById("overlay");
function status(msg, state = "busy") {
  statusEl.textContent = msg;
  statusEl.dataset.state = state;
}
function fail(msg, err) {
  console.error(msg, err);
  status(msg, "err");
  overlay.hidden = false;
  overlay.textContent = msg;
}

// ---- terminals --------------------------------------------------------------
const TERM_THEME = { background: "#15181d", foreground: "#d6dae0", cursor: "#d6dae0" };
const TERM_ROWS = 19; // lines per terminal; the box is sized so all are whole
const terms = new Map();

function cellHeight(term) {
  const h = term._core?._renderService?.dimensions?.css?.cell?.height; // xterm 5 internals
  if (h) return h;
  const row = term.element?.querySelector(".xterm-rows > div");
  return row ? row.getBoundingClientRect().height : Math.ceil(term.options.fontSize * 1.2);
}

// Height: exactly TERM_ROWS lines plus the padding; width: as many columns as fit.
function sizeTerm(t) {
  const el = t.term.element, st = getComputedStyle(el);
  const pad = parseFloat(st.paddingTop) + parseFloat(st.paddingBottom);
  el.parentElement.style.height = `${cellHeight(t.term) * TERM_ROWS + pad}px`;
  const cols = t.fit.proposeDimensions()?.cols ?? t.term.cols;
  if (cols !== t.term.cols || t.term.rows !== TERM_ROWS) t.term.resize(cols, TERM_ROWS);
}

for (const a of AGENTS) {
  document.getElementById(`cmd-${a.id}`).textContent = a.cmd;
  const term = new Terminal({
    fontFamily: 'ui-monospace, Menlo, "DejaVu Sans Mono", monospace',
    fontSize: 12, theme: TERM_THEME, convertEol: false, scrollback: 2000, rows: TERM_ROWS,
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(document.getElementById(`term-${a.id}`));
  const t = { term, fit, pty: null };
  sizeTerm(t);
  terms.set(a.id, t);
}
// the monospace font may arrive after the first measurement
document.fonts?.ready.then(() => { for (const t of terms.values()) sizeTerm(t); });

async function attachShell(vm, id, cmd) {
  const t = terms.get(id);
  sizeTerm(t);
  const pty = await vm.spawn("bash", ["-l"], {
    cols: t.term.cols, rows: t.term.rows, cwd: "/home/user",
    env: { TERM: "xterm-256color" },
  });
  t.pty = pty;
  t.term.onData((d) => pty.write(d));
  t.term.onResize(({ cols, rows }) => pty.resize(cols, rows));
  (async () => {
    const reader = pty.output.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      t.term.write(value);
    }
    t.term.write("\r\n[shell exited]\r\n");
  })();
  await pty.write(cmd + "\n");
  return pty;
}
addEventListener("resize", () => { for (const t of terms.values()) sizeTerm(t); });

// ---- display and input -------------------------------------------------------
const canvas = document.getElementById("screen");
const ctx = canvas.getContext("2d", { alpha: false });
let lastSeq = -1;

function startDisplay(vm) {
  // Worker mode tells which frames are new (frameSeq); inline mode does not,
  // so there the canvas is refreshed at most every FRAME_MS.
  const hasSeq = typeof vm.frameSeq === "number";
  const FRAME_MS = 40;
  let buf, last = 0;
  const draw = (now) => {
    requestAnimationFrame(draw);
    if (hasSeq ? vm.frameSeq === lastSeq : now - last < FRAME_MS) {
      if (hasSeq) vm.requestFrame();
      return;
    }
    last = now;
    const f = vm.frame(buf);
    if (!f) return;
    buf = f.data;
    if (hasSeq) lastSeq = vm.frameSeq;
    if (canvas.width !== f.width || canvas.height !== f.height) {
      canvas.width = f.width; canvas.height = f.height;
    }
    ctx.putImageData(new ImageData(f.data, f.width, f.height), 0, 0);
    overlay.hidden = true;
  };
  requestAnimationFrame(draw);
}

function startInput(vm) {
  const ev = vm.evdev;
  if (!ev) return;
  // The canvas is letterboxed (object-fit: contain): map into the drawn
  // area. evdev.moveTo() takes 0..1 of the picture, not pixels.
  const toGuest = (e) => {
    const r = canvas.getBoundingClientRect();
    const s = Math.min(r.width / canvas.width, r.height / canvas.height);
    const ox = (r.width - canvas.width * s) / 2, oy = (r.height - canvas.height * s) / 2;
    const px = Math.max(0, Math.min(canvas.width - 1, Math.floor((e.clientX - r.left - ox) / s)));
    const py = Math.max(0, Math.min(canvas.height - 1, Math.floor((e.clientY - r.top - oy) / s)));
    return [(px + 0.5) / canvas.width, (py + 0.5) / canvas.height];
  };
  const BUTTONS = [BTN_LEFT, BTN_MIDDLE, BTN_RIGHT];
  canvas.addEventListener("pointermove", (e) => ev.moveTo(...toGuest(e)));
  canvas.addEventListener("pointerdown", (e) => {
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
    ev.moveTo(...toGuest(e));
    if (BUTTONS[e.button] !== undefined) ev.tabletButton(BUTTONS[e.button], true);
    e.preventDefault();
  });
  canvas.addEventListener("pointerup", (e) => {
    ev.moveTo(...toGuest(e));
    if (BUTTONS[e.button] !== undefined) ev.tabletButton(BUTTONS[e.button], false);
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("wheel", (e) => {
    ev.tabletWheel(e.deltaY < 0 ? 1 : -1);
    e.preventDefault();
  }, { passive: false });
  const key = (down) => (e) => {
    const code = DOM_CODE_TO_LINUX[e.code];
    if (code === undefined) return;
    ev.key(code, down);
    e.preventDefault();
  };
  canvas.addEventListener("keydown", key(true));
  canvas.addEventListener("keyup", key(false));
  canvas.addEventListener("blur", () => ev.releaseAll());
}

// ---- boot --------------------------------------------------------------------
const consoleLines = []; // the guest console, kept for diagnostics (window.guestConsole())
window.guestConsole = () => consoleLines.join("");

async function waitForRoot(vm, timeoutMs = 120000) {
  const t0 = performance.now();
  for (;;) {
    try {
      const r = await vm.exec("test", ["-x", "/usr/local/bin/mads"], { timeout: 5000 });
      if (r.exitCode === 0) return;
    } catch { /* kwtty restarts while init switches to the Debian root */ }
    if (performance.now() - t0 > timeoutMs)
      throw new Error("the Debian root did not come up; console: " + window.guestConsole().slice(-400));
    const mb = (window.imageBytesFetched?.() ?? 0) / 1048576;
    if (mb > 0) status(`Loading Debian and MADS… ${mb.toFixed(0)} MB`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function text(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.text();
}

async function main() {
  const support = await checkSupport();
  if (!support.ok) {
    fail("This browser cannot run the demo: " + support.problems.join("; ") +
      ". Try Chrome or Edge 137+, Firefox 153+ or Safari 27+.");
    return;
  }
  if (!document.createElement("canvas").getContext("webgl2")) {
    fail("This browser has no WebGL2, which the dashboard's OpenGL goes through. " +
      "Check that hardware acceleration is on in the browser settings.");
    return;
  }
  status("Downloading the Linux kernel…");
  const files = {
    "mads.ini": await text("demo/mads.ini"),
    "layout.json": await text("demo/layout.json"),
    "xorg.conf": await text("demo/xorg.conf"),
    "start-dashboard.sh": await text("demo/start-dashboard.sh"),
    // the siglua examples (tools/fetch-siglua-examples.sh); start-dashboard.sh
    // copies them into a script folder of the user's own
    siglua: Object.fromEntries(await Promise.all(
      JSON.parse(await text("demo/siglua/index.json")).files
        .map(async (f) => [f, await text(`demo/siglua/${f}`)]))),
  };
  let fetched = 0;
  window.imageBytesFetched = () => fetched;
  // The blocks a demo session reads, recorded by tools/record-trace.cjs: the
  // disk fetches them ahead, in parallel (?prefetch=0 turns that off).
  let trace = null;
  if (IMAGE.endsWith(".json") && params.get("prefetch") !== "0") {
    const r = await fetch(IMAGE.replace(/\.json$/, ".trace.json")).catch(() => null);
    if (r?.ok) trace = await r.json();
  }
  const distro = IMAGE.endsWith(".json")
    ? await openChunkedDisk(IMAGE, {
        onFetch: (n) => { fetched += n; },
        trace,
        ...(params.get("block") ? { blockSize: Number(params.get("block")) } : {}),
      })
    : new URL(IMAGE, location.href).href;
  window.diskStats = () => distro.stats?.();
  window.diskTrace = () => distro.trace?.();
  const t0 = performance.now();
  const vm = await createKernel({
    distro,
    // ?data=URL: a kwdata disk whose overlay is used as the root's changes
    // (testing an image's contents before it is built); writes stay in memory
    disks: params.get("data") ? [{ kind: "http", url: new URL(params.get("data"), location.href).href }] : undefined,
    memoryMiB: 512,
    display: SCREEN,
    gl: true,
    mounts: { "/opt/mads-demo": { fs: files, readOnly: true } },
    onProgress: (p) => {
      if (p.stage === "download" && p.total) status(`Downloading the Linux kernel… ${Math.round(100 * p.loaded / p.total)}%`);
      else if (p.stage === "compile") status("Compiling the kernel…");
      else if (p.stage === "instantiate" || p.stage === "start") status("Booting Linux…");
    },
    log: (m) => console.debug(m),
    onOutput: (bytes) => {
      consoleLines.push(new TextDecoder().decode(bytes));
      if (consoleLines.length > 2000) consoleLines.splice(0, 1000);
    },
  });
  window.vm = vm; // for poking around from the console
  startDisplay(vm);
  startInput(vm);
  // exec() answers as soon as the base initramfs runs; the shells need the
  // Debian root, which is mounted (from the image, by range requests) after it.
  await waitForRoot(vm);
  console.info(`Debian root up in ${Math.round(performance.now() - t0)} ms`);

  status("Starting the broker…");
  await attachShell(vm, "broker", AGENTS[0].cmd);
  overlay.textContent = "Starting the X server and mads-dashboard…";
  const dash = await vm.spawn("bash", ["/opt/mads-demo/start-dashboard.sh"], {
    pty: false, cwd: "/home/user",
  });
  (async () => {
    const dec = new TextDecoder();
    for (const s of [dash.stdout, dash.stderr]) {
      if (!s) continue;
      (async () => { for await (const c of s) console.info("[dashboard]", dec.decode(c)); })();
    }
  })();

  status("Starting the agents…");
  await attachShell(vm, "source", AGENTS[1].cmd);
  await attachShell(vm, "filter", AGENTS[2].cmd);
  status("Running: broker, source, filter and dashboard", "ok");
  window.scripts = await startScriptsPanel(vm);
}

main().catch((e) => fail("The demo stopped: " + (e?.message ?? e), e));
