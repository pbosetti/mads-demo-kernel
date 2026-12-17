#!/bin/bash
# Started by the page: an X server on the guest framebuffer (/dev/fb0),
# then mads-dashboard, shrunk to the screen once its window appears.
D=/opt/mads-demo
# Xorg's libinput driver only takes input devices that udev has initialized
if [ -x /usr/lib/systemd/systemd-udevd ]; then
  sudo /usr/lib/systemd/systemd-udevd --daemon
  sudo udevadm trigger --subsystem-match=input --action=add
  sudo udevadm settle --timeout=10
fi
sudo Xorg :0 -config $D/xorg.conf -nolisten tcp -noreset -novtswitch -sharevts > /tmp/xorg.log 2>&1 &
for i in $(seq 150); do [ -S /tmp/.X11-unix/X0 ] && break; sleep 0.2; done
export DISPLAY=:0
xsetroot -solid '#15181d'

# the broker serves the settings: wait until it listens
for i in $(seq 600); do ss -ltn 2>/dev/null | grep -q ':9092 ' && break; sleep 0.2; done

# Script folders: the installed examples ($(mads -p)/share/mads-dashboard/
# scripts, root's, always listed first) plus the siglua examples, copied into
# a folder of the user's own so that they can be edited without sudo. install
# sets the mode: a cp would keep the read-only mode of the page's mount.
EX=${HOME:-/home/user}/siglua-examples
if [ ! -d "$EX" ]; then
  mkdir -p "$EX"
  for f in $D/siglua/*.lua; do install -m 644 "$f" "$EX/"; done
fi
mkdir -p "${HOME:-/home/user}/.config/mads-dashboard"
printf '["%s"]\n' "$EX" > "${HOME:-/home/user}/.config/mads-dashboard/script_folders.json"

# GL through the page's WebGL2 (virglrenderer); the driver reports GL 2.1,
# the dashboard asks for 3.0: what ImGui and ImPlot use is within GLES 3.0.
# (The image has no llvmpipe: its libLLVM is a stub, see image/llvm-stub.)
export LIBGL_ALWAYS_SOFTWARE=1 GALLIUM_DRIVER=virpipe
export MESA_GL_VERSION_OVERRIDE=3.0 MESA_GLSL_VERSION_OVERRIDE=130
mads-dashboard --verbose --stats --layout $D/layout.json -s tcp://localhost:9092 > /tmp/dashboard.log 2>&1 &
DASH=$!
for i in $(seq 300); do
  WIN=$(xdotool search --name 'MADS Dashboard' 2>/dev/null | head -1)
  [ -n "$WIN" ] && break; sleep 0.2
done
[ -n "$WIN" ] && xdotool windowmove "$WIN" 0 0 windowsize "$WIN" 1280 720
echo "dashboard window: ${WIN:-not found}"
wait $DASH
echo "dashboard exited: $?"
tail -20 /tmp/dashboard.log
