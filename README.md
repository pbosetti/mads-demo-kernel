# MADS web demo

A MADS v3 network that runs entirely in the browser: a broker, a
`signals.plugin` source, a custom `lowpass.plugin` filter (one terminal each)
and `mads-dashboard` (X11, on the guest framebuffer). The Linux kernel is
[unkernel](https://github.com/pithings/unkernel) (Linux compiled to
WebAssembly); the userland is Debian 13 arm64 with the stock MADS v3.0.0
`.deb`. Nothing is installed and no server is needed: the page is static.

## Layout

```
web/                     the static site (publish this folder)
  index.html, demo.js    page and boot logic
  chunked-disk.js        read-only disk over an image split in parts
  demo/                  files mounted at /opt/mads-demo in the guest
    mads.ini             broker, [signals] and [lowpass] settings
    layout.json          dashboard layout (two time series, raw vs filtered)
    xorg.conf            Xorg on /dev/fb0 with the unkernel keyboard/tablet
    start-dashboard.sh   starts Xorg, then mads-dashboard, sized to the screen
  img/                   the root image in 45 MB parts (Git LFS) + manifest
  vendor/unkernel/       unkernel web SDK (npm `unkernel`, MIT + GPL-2.0)
  vendor/xterm/          xterm.js 5.5 + fit addon (MIT)
plugins/lowpass/         the demo filter plugin (C++, MADS plugin API P9)
plugins/build-plugins.sh cross-compiles signals.plugin and lowpass.plugin (aarch64)
image/                   image build: build-image.sh (host) + guest-build.sh (guest)
.github/workflows/       pages.yml: publishes web/ to GitHub Pages
serve.mjs                local static server with HTTP Range support
split-image.mjs          splits the image under GitHub's 100 MB file limit
```

The files under `web/demo/` are mounted into the guest by the page, so the
settings, the layout and the start script can change without rebuilding the
image.

## Run locally

The image parts under `web/img/` are stored with Git LFS: install it
(`git lfs install`) before cloning, or run `git lfs pull` afterwards.

```sh
node serve.mjs web 8080      # then open http://localhost:8080/
```

`python -m http.server` does not work: it ignores HTTP Range requests.
URL parameters: `?gl=0` uses Mesa's llvmpipe instead of WebGL2 (much slower),
and `?image=URL` boots another image (`.json` manifest or plain `.erofs`).

## Building the image

The image is Debian 13 (unkernel's `debian` distro) plus:

- `Mads-v3.0.0-Linux-aarch64.deb` (GUI build, includes mads-dashboard)
- `xserver-xorg-core xserver-xorg-video-fbdev xserver-xorg-input-libinput
  xinit x11-xserver-utils libgl1 libglx-mesa0 libgl1-mesa-dri mesa-utils
  fonts-dejavu-core xterm xdotool` (`--no-install-recommends`)
- `signals.plugin` and `lowpass.plugin` in `/usr/local/lib`

Steps (on Linux x86-64, Node 24):

```sh
plugins/build-plugins.sh            # cross-compiles signals.plugin and lowpass.plugin
image/build-image.sh build/plugins/signals/signals.plugin build/plugins/lowpass/lowpass.plugin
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

Commit the new parts and manifest as usual: `.gitattributes` sends
`web/img/*.erofs.*` to LFS. Every image version stays in the repository's LFS
storage (about 137 MB each).

## Deployment

`.github/workflows/pages.yml` publishes `web/` to GitHub Pages on every push
to `main` that touches `web/`. It checks out the LFS objects, so Pages serves
the real image parts. One-time setup in the repository settings:
**Pages → Build and deployment → Source: GitHub Actions**.

Each deployment downloads the image once from LFS (about 137 MB of the LFS
bandwidth quota); visitors load it from Pages, which does not count against
LFS.

## Notes

- A first visit downloads about 95 MB: the kernel (12 MB) and the parts of
  the image that are read (about 80 MB of 137 MB, much of it Mesa and the
  LLVM library it links). Measured in headless Chromium: terminals running
  1 s after the download, dashboard drawing after 8 s, at 9 to 11 fps with
  software WebGL (SwiftShader); a real GPU does better.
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
