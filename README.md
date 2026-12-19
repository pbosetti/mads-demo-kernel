# MADS web demo

A MADS v3 network that runs entirely in the browser: a broker, a
`signals.plugin` source, a custom `lowpass.plugin` filter (one terminal each)
and `mads-dashboard` (X11, on the guest framebuffer), with an editor for the
dashboard's Lua scripts below it. The Linux kernel is
[unkernel](https://github.com/pithings/unkernel) (Linux compiled to
WebAssembly); the userland is Debian 13 arm64 with the stock MADS v3.1.1
`.deb`. Nothing is installed and no server is needed: the page is static.

## Layout

```
web/                     the static site (publish this folder)
  index.html, demo.js    page and boot logic
  scripts-panel.js       the Lua scripts panel (see below)
  chunked-disk.js        read-only disk over an image split in parts
  demo/                  files mounted at /opt/mads-demo in the guest
    mads.ini             broker, [signals], [lowpass] and the [sig_*] signal sets
    layout.json          dashboard layout (two time series, raw vs filtered)
    layouts/             one dashboard layout per signal set (tools/make-layouts.mjs)
    xorg.conf            Xorg on /dev/fb0 with the unkernel keyboard/tablet
    start-dashboard.sh   starts Xorg, the script folders, then run-dashboard.sh
    run-dashboard.sh     (re)starts mads-dashboard with a layout, sized to the screen
    siglua/              siglua's example scripts (tools/fetch-siglua-examples.sh)
    siglua-demos/        the scripts of the signal sets
  img/                   the root image in 45 MB parts (Git LFS), manifest, prefetch trace
  vendor/unkernel/       unkernel web SDK (npm `unkernel`, MIT + GPL-2.0)
  vendor/xterm/          xterm.js 5.5 + fit addon (MIT)
  vendor/codemirror/     CodeMirror 5.65 with its Lua mode (MIT)
plugins/lowpass/         the demo filter plugin (C++, MADS plugin API P9)
plugins/build-plugins.sh cross-compiles signals.plugin and lowpass.plugin (aarch64)
image/                   image build: build-image.sh (host) + guest-build.sh (guest)
image/llvm-stub/         the stand-in for libLLVM (see below) and its generator
tools/                   record-trace.cjs (prefetch trace), check-page.cjs (headless check),
                         fetch-siglua-examples.sh, make-layouts.mjs
.github/workflows/       pages.yml: publishes web/ to GitHub Pages
serve.mjs                local static server with HTTP Range support
split-image.mjs          splits the image under GitHub's 100 MB file limit
```

The files under `web/demo/` are mounted into the guest by the page, so the
settings, the layout, the start script and the siglua examples can change
without rebuilding the image.

## Signal sets

The fourth terminal, **Signal set**, demonstrates the siglua functions built
into the dashboard, one group at a time. Picking a set in its drop-down
stops the set's agent (Ctrl-C), starts `mads source signals.plugin -n
sig_<set>` there (the agent name picks the `[sig_<set>]` section of
`mads.ini`), restarts the dashboard with `layouts/<set>.json` (views and
script runs), subscribed to the set's topic only, and opens the set's main
script in the scripts panel. The restart takes 5 to 10 s.

| Set | Signals (topic) | Scripts (siglua functions) |
|---|---|---|
| Statistics | `stats`: a level with steps and a random walk; two correlated channels | `stats_smooth` (stats, ewma, mstats), `stats_change` (drift, cusum), `stats_corr` (cov) |
| Filters | `filters`: a sine with a 10 Hz hum; a sine with spikes; a triangle | `filt_hum` (notch, butter, fir, lowpass), `filt_spikes` (median, hampel, savgol), `filt_calculus` (deriv, integ, highpass, savgol derivative) |
| Spectral & correlation | `spectral`: two tones; a chirp sweeping 1–20 Hz and back; an AR(2) | `spec_tones` (amp, peakfreq, goertzel, welch), siglua's `waterfall` (stft), `spec_arma` (autocorr: ACF, PACF) |
| Events & time | `events`: a noisy sine; a pulse train; a 3-D vector | siglua's `events` (zerocross, peaks, schmitt), `ev_timing` (rate, resample), `ev_pulses` (schmitt edges, duty), `ev_vectors` (norm, dot, cross) |
| Three-phase | `grid`: a 2 Hz grid, va vb vc with a 5th harmonic and a sag of b, ia ib ic lagging | `grid_frames` (pll, clarke, park), `grid_power` (pq), `grid_meter` (grid: RMS, THD, power factor, sag events) |
| Linear algebra & estimation (held, see below) | `linalg`: a noisy figure-of-eight `[x, y]`; a plant `[u, y]` whose gain switches between 1 and 3; `[primary, reference]` of a wave under a hum | `lin_kalman` (kalman: constant-velocity tracker, dropouts, NIS), `lin_poly` (polyfit, polyval: 0.5 s look-ahead), `lin_rls` (rls with λ 0.98 and 1, lstsq, svd), `lin_lms` (lms noise cancellation) |

All sets run at 50 Hz with `track_period = false`, so their generators step
exactly 1/50 s per sample and the scripts can assume `fs = 50`; frequencies
stay below 25 Hz (hence a 2 Hz grid, which `pll` and `grid` accept at 25
samples per cycle). The chirp needs signals.plugin built on SigGen 0.3
(`SIGNALS_REV` in `plugins/build-plugins.sh`), the linear-algebra functions
the siglua inside the MADS v3.1.1 dashboard. That siglua's `sig.rls`
diverges after about a minute with `lambda < 1` on arm64 (rounding leaves P
slightly asymmetric and the division by lambda amplifies the asymmetry at
every sample), so the linear-algebra set is held: its section, layout and
`lin_*.lua` scripts are in the repo, but the set is not in the menu. To
enable it, once a dashboard release carries the fixed siglua: rebuild the
image, add `<option value="linalg">` to `index.html`, the `lin_*.lua` files
to `siglua-demos/index.json`, and drop `held: true` in `demo.js`. The views are generated: edit `tools/make-layouts.mjs` and
run it. Its docking state extends the one captured from the dashboard
(three views: one on top, two below).

## The Lua scripts panel

mads-dashboard 3.1 runs Lua scripts on received fields (see the
[dashboard guide](https://mads-net.github.io/guides/dashboard.html)), and
reloads a script about a second after its file changes. The panel below the
dashboard edits the scripts of its three folders (the third, `/home/user/siglua-demos`,
holds the scripts of the signal sets, the user's own like the siglua examples):

- **Installed examples**, `/usr/local/share/mads-dashboard/scripts`: put
  there by the MADS package, owned by root (files 0644, folder 0755), while
  the dashboard and the shells run as `user`. The panel saves them through
  `sudo`, overwriting each file in place (`sudo sh -c 'cat > file'`), so the
  owner and the mode stay root's 0644; it shows both next to each file and
  checks them again after every save. A new script there is made by root,
  0644, like the installed ones.
- **siglua examples**, `/home/user/siglua-examples`: the example scripts of
  [siglua](https://github.com/pbosetti/siglua) (the `sig` library built into
  the dashboard), copied there by `start-dashboard.sh` with mode 0644 and
  listed in the dashboard's `~/.config/mads-dashboard/script_folders.json`.
  They are the user's own, so the panel saves them without sudo.

Edits live in the tab's memory (the root's changes are an overlay in RAM):
reloading the page restores the originals. **Download** saves a copy of the
open script on the visitor's computer. `tools/fetch-siglua-examples.sh`
refreshes the siglua examples from their repository.

## Run locally

The image parts under `web/img/` are stored with Git LFS: install it
(`git lfs install`) before cloning, or run `git lfs pull` afterwards.

```sh
node serve.mjs web 8080      # then open http://localhost:8080/
```

`python -m http.server` does not work: it ignores HTTP Range requests.
`DELAY=40 node serve.mjs ...` adds 40 ms to every response, to see the page
as a visitor on a real network does.

URL parameters, for testing: `?image=URL` boots another image (`.json`
manifest or plain `.erofs`), `?prefetch=0` turns off the prefetch trace,
`?block=N` changes the disk's block size (bytes; 65536 by default).

## Building the image

The image is Debian 13 (unkernel's `debian` distro) plus:

- `Mads-v3.1.1-Linux-aarch64.deb` (GUI build, includes mads-dashboard;
  `MADS_VERSION=v3.x.y image/build-image.sh ...` builds another release)
- `xserver-xorg-core xserver-xorg-video-fbdev xserver-xorg-input-libinput
  xinit x11-xserver-utils libgl1 libglx-mesa0 libgl1-mesa-dri mesa-utils
  fonts-dejavu-core xterm xdotool` (`--no-install-recommends`)
- `signals.plugin` and `lowpass.plugin` in `/usr/local/lib`
- a stub in place of `libLLVM.so.19.1` (and no `libz3`), see below

Steps (on Linux x86-64, Node 24):

```sh
plugins/build-plugins.sh            # cross-compiles signals.plugin and lowpass.plugin
image/build-image.sh build/plugins/signals/signals.plugin build/plugins/lowpass/lowpass.plugin
node serve.mjs web 8080 &           # then record the prefetch trace for the new image:
node tools/record-trace.cjs http://localhost:8080/ web/img/mads-demo.trace.json
```

`build-image.sh` boots unkernel's Debian with the Node CLI, runs
`image/guest-build.sh` inside it (apt-get, trimming, then `mkfs.erofs` of the
guest's own root) and splits the result into `web/img/` (45 MB parts and
`mads-demo.json`). It takes about 45 minutes, almost all of it compression
(on 4 emulated CPUs).

The image must be **zstd**-compressed erofs, labelled `kwroot`: unkernel's
kernel has no lzma support, and its lz4 path traps in `z_erofs_gbuf_growsize`
(both found while building this). Ubuntu 24.04's erofs-utils (1.7) has no
zstd, which is why the image is built inside the guest with Debian's.

**The LLVM stub.** Debian's Mesa (`libgallium`) links LLVM for llvmpipe,
which the demo never uses: its GL goes through virgl. Loading the real
library still made every visitor download about 25 MB of it (the dynamic
loader touches a third of its 117 MB). `image/llvm-stub/llvm-stub.c` defines
the 317 symbols libgallium imports: functions abort with their name, data is
zero-filled, and `LLVMIsMultithreaded()` answers yes, for the static
constructor in Mesa's gallivm that every process loading libgallium runs.
`guest-build.sh` installs it and fails the build if `ldd -r` finds a symbol
missing; after a Mesa or LLVM update, regenerate the stub with
`image/llvm-stub/generate.sh <libgallium-*.so> <libLLVM.so.19.1>`.

**The prefetch trace.** The kernel reads the disk one block at a time, so on
a real network the boot waits for one round trip per block (about 600 of
them). `web/img/mads-demo.trace.json` lists the blocks a session reads, in
the order of first use; `chunked-disk.js` fetches them ahead, merged into
runs, 8 requests at a time. It is tied to the image (by its SHA-256): record
it again after every image build, or the page ignores it.

Commit the new parts, manifest and trace as usual: `.gitattributes` sends
`web/img/*.erofs.*` to LFS. Every image version stays in the repository's LFS
storage.

## Deployment

`.github/workflows/pages.yml` publishes `web/` to GitHub Pages on every push
to `main` that touches `web/`. It checks out the LFS objects, so Pages serves
the real image parts. One-time setup in the repository settings:
**Pages → Build and deployment → Source: GitHub Actions**.

Each deployment downloads the image once from LFS (about 137 MB of the LFS
bandwidth quota); visitors load it from Pages, which does not count against
LFS.

## Notes

- A first visit reads about 37 MB of the 90 MB image, plus the kernel and the
  page (about 5 MB more as GitHub Pages compresses them). Measured in
  headless Chromium with 40 ms added to every response: the dashboard draws
  after 11 s (33 s without the prefetch trace), at 9 to 12 fps with software
  WebGL (SwiftShader); a real GPU does better.
- The page runs the kernel on its own thread (GitHub Pages cannot send the
  cross-origin isolation headers needed for worker/SMP mode), on one CPU.
- `mads-dashboard` asks for an OpenGL 3.0 context; the guest's GL goes through
  virglrenderer on the page's WebGL2, which reports GL 2.1, so
  `start-dashboard.sh` sets `MESA_GL_VERSION_OVERRIDE=3.0`.
- The dashboard window is fixed at 1600x1000; `xdotool` shrinks it to the
  1280x720 screen (unkernel caps the framebuffer at 1 Mpixel).
- Browsers: JSPI is required (Chrome/Edge 137+, Firefox 153+, Safari 27+).
- Licenses: unkernel's kernel is GPL-2.0 (source:
  https://github.com/pithings/unkernel), its SDK MIT; the image contains
  Debian packages under their own licenses; MADS is Apache-2.0.
