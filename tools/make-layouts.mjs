// Writes the dashboard layouts of the signal sets, web/demo/layouts/<set>.json:
// three views (one on top, two side by side below) and the script runs that
// feed them. The docking state extends the one captured from the dashboard
// for web/demo/layout.json (same window names, so the same window IDs).
//   node tools/make-layouts.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "web", "demo", "layouts");

const win = (name, pos, size, dock) =>
  `[Window][${name}]\nPos=${pos}\nSize=${size}\nCollapsed=0\n${dock ? `DockId=${dock}\n` : ""}`;
const IMGUI_INI = [
  win("Sources", "0,21", "281,567", "0x00000003,0"),
  win("Scripts", "0,21", "281,567", "0x00000003,1"),
  win("Timeline", "0,590", "1280,130", "0x00000002,0"),
  win("Views", "283,21", "997,284", "0x00000005,0"),
  win("WindowOverViewport_11111111", "0,21", "1280,699"),
  win("view1", "283,21", "997,284", "0x00000005,1"),
  win("view2", "283,307", "497,281", "0x00000007,0"),
  win("view3", "782,307", "498,281", "0x00000008,0"),
  `[Docking][Data]
DockSpace       ID=0x08BD597D Window=0x1BBC0F80 Pos=0,21 Size=1280,699 Split=Y
  DockNode      ID=0x00000001 Parent=0x08BD597D SizeRef=1280,588 Split=X
    DockNode    ID=0x00000003 Parent=0x00000001 SizeRef=281,588 Selected=0x514630F6
    DockNode    ID=0x00000004 Parent=0x00000001 SizeRef=997,588 Split=Y Selected=0x4CCC18C3
      DockNode  ID=0x00000005 Parent=0x00000004 SizeRef=997,284 CentralNode=1 Selected=0xE1A88A8B
      DockNode  ID=0x00000006 Parent=0x00000004 SizeRef=997,281 Split=X
        DockNode ID=0x00000007 Parent=0x00000006 SizeRef=497,281 Selected=0xA99B3A7F
        DockNode ID=0x00000008 Parent=0x00000006 SizeRef=498,281
  DockNode      ID=0x00000002 Parent=0x08BD597D SizeRef=1280,130 Selected=0x4F89F0DC
`,
].join("\n");

// a run of `script` on the field `input`, named as the dashboard names it
const run = (script, input) => ({
  script, input, enabled: true,
  output: `~${script}:` + input.slice(1).replace(/[/[]/g, ".").replace(/]/g, ""),
});
const ts = (id, sources) => ({ type: "Time series", id, sources, options: { cursor: false, snap: false, markers: false } });
const view = (type, id, sources, options) => ({ type, id, sources, ...(options ? { options } : {}) });
const o = (r, field) => `/${r.output}/${field}`;

const sets = {};
{
  const sm = run("stats_smooth", "/stats/level"), ch = run("stats_change", "/stats/level"), co = run("stats_corr", "/stats/pair");
  sets.stats = { scripts: [sm, ch, co], views: [
    ts(1, ["/stats/level", o(sm, "ewma"), o(sm, "mmedian"), o(sm, "band_hi"), o(sm, "band_lo")]),
    ts(2, [o(ch, "p"), o(ch, "drifted"), o(ch, "pos"), o(ch, "neg")]),
    ts(3, [o(co, "corr"), o(co, "cov")]),
  ] };
}
{
  const h = run("filt_hum", "/filters/hum"), s = run("filt_spikes", "/filters/spiky"), c = run("filt_calculus", "/filters/ramp");
  sets.filters = { scripts: [h, s, c], views: [
    ts(1, ["/filters/hum", o(h, "notch"), o(h, "butter"), o(h, "fir")]),
    ts(2, ["/filters/spiky", o(s, "median"), o(s, "hampel"), o(s, "savgol")]),
    ts(3, ["/filters/ramp", o(c, "deriv"), o(c, "sg_deriv")]),
  ] };
}
{
  const t = run("spec_tones", "/spectral/tones"), w = run("waterfall", "/spectral/sweep"), a = run("spec_arma", "/spectral/ar");
  sets.spectral = { scripts: [t, w, a], views: [
    // an XY curve takes the x array and the y array, and draws one curve
    view("XY curve", 1, [o(t, "spectrum") + "/x", o(t, "spectrum") + "/y"]),
    view("Heatmap", 2, [o(w, "waterfall")], { auto_range: true }),
    view("XY curve", 3, [o(a, "pacf") + "/x", o(a, "pacf") + "/y"]),
  ] };
}
{
  const e = run("events", "/events/wave"), tm = run("ev_timing", "/events/wave"),
    p = run("ev_pulses", "/events/pulses"), v = run("ev_vectors", "/events/vec");
  sets.events = { scripts: [e, tm, p, v], views: [
    ts(1, ["/events/wave", o(e, "state"), o(e, "peak"), o(tm, "resampled")]),
    ts(2, ["/events/pulses", o(p, "state"), o(p, "duty")]),
    ts(3, [o(v, "norm"), o(v, "dot"), o(v, "cross_z")]),
  ] };
}
{
  const f = run("grid_frames", "/grid/vi"), p = run("grid_power", "/grid/vi"), m = run("grid_meter", "/grid/vi");
  const alpha = o(f, "alpha"), beta = o(f, "beta");
  sets.grid = { scripts: [f, p, m], views: [
    ts(1, ["/grid/vi[0]", "/grid/vi[1]", "/grid/vi[2]", "/grid/vi[3]"]),
    ts(2, [o(f, "d"), o(f, "q"), o(p, "p"), o(p, "q")]),
    view("XY", 3, [alpha, beta], { series: [[{ key: alpha, index: -1 }, { key: beta, index: -1 }]], fade: true, markers: false }),
  ] };
}
{
  const k = run("lin_kalman", "/linalg/pos"), p = run("lin_poly", "/linalg/pos"),
    r = run("lin_rls", "/linalg/plant"), l = run("lin_lms", "/linalg/anc");
  const xy = (x, y) => [{ key: x, index: -1 }, { key: y, index: -1 }];
  sets.linalg = { scripts: [k, p, r, l], views: [
    // measured (noisy), Kalman estimate, polyfit 0.5 s ahead
    view("XY", 1, ["/linalg/pos", o(k, "x"), o(k, "y"), o(p, "px"), o(p, "py")], { series: [
      [{ key: "/linalg/pos", index: 0 }, { key: "/linalg/pos", index: 1 }],
      xy(o(k, "x"), o(k, "y")), xy(o(p, "px"), o(p, "py")),
    ], fade: true, markers: false }),
    ts(2, [o(r, "a"), o(r, "a_avg"), o(r, "b"), o(r, "a_ls")]),
    ts(3, ["/linalg/anc[0]", o(l, "cleaned")]),
  ] };
}

mkdirSync(out, { recursive: true });
for (const [name, s] of Object.entries(sets)) {
  const layout = { format: 1, window: 20, buffer: 120, scripts: s.scripts, views: s.views, imgui_ini: IMGUI_INI };
  writeFileSync(join(out, `${name}.json`), JSON.stringify(layout, null, 2) + "\n");
  console.log(`${name}.json: ${s.views.length} views, ${s.scripts.length} runs`);
}
