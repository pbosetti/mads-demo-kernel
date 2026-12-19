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
  // the signal-set agent: started by the drop-down (see SETS), idle at first
  { id: "sigset", cmd: "# pick a signal set above: its signals.plugin agent runs here" },
];

// Signal sets: each is a [sig_<set>] section of mads.ini (one signals.plugin
// agent, named after it), a dashboard layout (views and script runs) and the
// demo scripts of one group of siglua functions (siglua-demos/).
const DEMOS = "/home/user/siglua-demos";
const SETS = {
  "": { title: "temperature & pressure", layout: "/opt/mads-demo/layout.json",
    info: "The default: the Source agent's temperature and pressure, the lowpass.plugin output and siglua's butter_drift. Pick a set to explore a group of siglua functions." },
  stats: { title: "Statistics", section: "sig_stats", topic: "stats", open: "stats_smooth.lua",
    info: "<code>sig.stats</code>, <code>ewma</code>, <code>mstats</code> follow a level with steps; <code>drift</code> and <code>cusum</code> tell when it changed; <code>cov</code> correlates two channels." },
  filters: { title: "Filters", section: "sig_filters", topic: "filters", open: "filt_hum.lua",
    info: "<code>notch</code>, <code>butter</code>, <code>fir</code>, <code>lowpass</code> against a 10 Hz hum; <code>median</code>, <code>hampel</code>, <code>savgol</code> against spikes; <code>deriv</code>, <code>integ</code>, <code>highpass</code> on a ramp." },
  spectral: { title: "Spectral & correlation", section: "sig_spectral", topic: "spectral", open: "spec_tones.lua",
    info: "<code>amp</code>, <code>peakfreq</code>, <code>goertzel</code>, <code>welch</code> on two tones; <code>stft</code> (siglua's waterfall) on a chirp sweeping 1–20 Hz and back; <code>autocorr</code> (ACF, PACF) on an AR(2) process." },
  events: { title: "Events & time", section: "sig_events", topic: "events", open: "ev_pulses.lua",
    info: "<code>zerocross</code>, <code>peaks</code>, <code>schmitt</code> (siglua's events) on a sine and a pulse train; <code>rate</code>, <code>resample</code> on the clock; <code>norm</code>, <code>dot</code>, <code>cross</code> on a 3-D vector." },
  grid: { title: "Three-phase", section: "sig_grid", topic: "grid", open: "grid_meter.lua",
    info: "A 2 Hz three-phase grid with a 5th harmonic and a sag: <code>pll</code>, <code>clarke</code>, <code>park</code> (the α–β circle), <code>pq</code> power, and <code>grid</code>, a power-quality meter." },
  // held (not in the menu, lin_*.lua not in siglua-demos/index.json) until a
  // dashboard release ships siglua with sig.rls fixed (P loses symmetry and,
  // with lambda < 1, diverges after a minute on arm64)
  linalg: { held: true, title: "Linear algebra & estimation", section: "sig_linalg", topic: "linalg", open: "lin_kalman.lua",
    info: "<code>kalman</code> tracks a noisy figure-of-eight through sensor dropouts, <code>polyfit</code>/<code>polyval</code> look 0.5 s ahead; <code>rls</code> (λ 0.98 vs 1), <code>lstsq</code> and <code>svd</code> fit a plant whose gain switches; <code>lms</code> cancels a hum with a reference sensor." },
};
for (const k of Object.keys(SETS)) SETS[k].layout ??= `/opt/mads-demo/layouts/${k}.json`;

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

// ---- signal sets ---------------------------------------------------------------
// Picking a set stops the set's agent (Ctrl-C in its terminal), starts the new
// one there, restarts the dashboard with the set's layout and opens the set's
// main script in the scripts panel.
function startSignalSets(vm) {
  const select = document.getElementById("sigset");
  const info = document.getElementById("sigset-info");
  const cmdEl = document.getElementById("cmd-sigset");
  const t = terms.get("sigset");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const agentRunning = async () =>
    (await vm.exec("pgrep", ["-f", "signals.plugin -n sig_"]).catch(() => ({ exitCode: 1 }))).exitCode === 0;

  async function stopAgent() {
    for (let i = 0; i < 2 && await agentRunning(); i++) { // a second Ctrl-C forces it
      await t.pty.write("\x03");
      for (let k = 0; k < 40 && await agentRunning(); k++) await sleep(250);
    }
  }

  async function switchTo(key) {
    const set = SETS[key];
    select.disabled = true;
    info.innerHTML = set.info;
    status(`Switching to ${set.title}: restarting the dashboard…`);
    try {
      await stopAgent();
      if (set.section) {
        const cmd = `mads source signals.plugin -n ${set.section} -s tcp://localhost:9092`;
        cmdEl.textContent = cmd;
        await t.pty.write(cmd + "\n");
      } else cmdEl.textContent = "";
      // a set's dashboard subscribes to the set's topic only (its section's pub_topic)
      const topics = set.section ? [set.topic] : [];
      const r = await vm.exec("bash", ["/opt/mads-demo/run-dashboard.sh", set.layout, ...topics], { timeout: 120000 });
      if (r.exitCode !== 0) throw new Error(r.stderr || `run-dashboard.sh: exit ${r.exitCode}`);
      if (set.open && window.scripts) {
        await window.scripts.refresh();
        await window.scripts.open(`${DEMOS}/${set.open}`);
      }
      status(`Running: broker, source, filter, dashboard${set.section ? ` and the ${set.title} set` : ""}`, "ok");
    } catch (e) {
      status(`Switching to ${set.title} failed: ${e.message}`, "err");
    } finally {
      select.disabled = false;
    }
  }

  select.addEventListener("change", () => switchTo(select.value));
  select.disabled = false;
  window.switchSet = (key) => { select.value = key; return switchTo(key); }; // for tests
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
  const folder = async (dir) => Object.fromEntries(await Promise.all(
    JSON.parse(await text(`demo/${dir}/index.json`)).files
      .map(async (f) => [f, await text(`demo/${dir}/${f}`)])));
  const files = {
    "mads.ini": await text("demo/mads.ini"),
    "layout.json": await text("demo/layout.json"),
    "xorg.conf": await text("demo/xorg.conf"),
    "start-dashboard.sh": await text("demo/start-dashboard.sh"),
    "run-dashboard.sh": await text("demo/run-dashboard.sh"),
    // the siglua examples (tools/fetch-siglua-examples.sh) and the demo
    // scripts of the signal sets: start-dashboard.sh copies them into script
    // folders of the user's own
    siglua: await folder("siglua"),
    "siglua-demos": await folder("siglua-demos"),
    layouts: Object.fromEntries(await Promise.all(
      Object.keys(SETS).filter((k) => k && !SETS[k].held).map(async (k) => [`${k}.json`, await text(`demo/layouts/${k}.json`)]))),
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
  await attachShell(vm, "sigset", AGENTS[3].cmd);
  window.scripts = await startScriptsPanel(vm);
  startSignalSets(vm);
}

main().catch((e) => fail("The demo stopped: " + (e?.message ?? e), e));
