#!/bin/bash
# (Re)starts mads-dashboard with a layout and shrinks its fixed 1600x1000
# window to the 1280x720 screen. The page runs it at start and whenever the
# signal set changes (each set has its layout: views and script runs).
#   run-dashboard.sh [layout.json [topic...]]
# Topics limit what the dashboard subscribes to (default: everything); a
# signal set passes its own, so the dashboard does not also ingest the
# default pipeline's 100 messages per second that its layout never shows.
LAYOUT=${1:-/opt/mads-demo/layout.json}
shift
export DISPLAY=:0

if pgrep -x mads-dashboard > /dev/null; then
  pkill -x mads-dashboard                 # SIGTERM: saves its session, exits
  for i in $(seq 50); do pgrep -x mads-dashboard > /dev/null || break; sleep 0.2; done
  pkill -9 -x mads-dashboard 2> /dev/null
fi

# GL through the page's WebGL2 (virglrenderer); the driver reports GL 2.1,
# the dashboard asks for 3.0: what ImGui and ImPlot use is within GLES 3.0.
# (The image has no llvmpipe: its libLLVM is a stub, see image/llvm-stub.)
export LIBGL_ALWAYS_SOFTWARE=1 GALLIUM_DRIVER=virpipe
export MESA_GL_VERSION_OVERRIDE=3.0 MESA_GLSL_VERSION_OVERRIDE=130
# in its own session, so that it outlives this script
setsid -f mads-dashboard --verbose --stats --layout "$LAYOUT" -s tcp://localhost:9092 "$@" \
  > /tmp/dashboard.log 2>&1 < /dev/null

for i in $(seq 300); do
  WIN=$(xdotool search --onlyvisible --name 'MADS Dashboard' 2> /dev/null | head -1)
  [ -n "$WIN" ] && break; sleep 0.2
done
# A loaded guest can be slow to set the window up, and a resize sent too
# early is undone when the dashboard applies its own 1600x1000: resize until
# 1280x720 holds on two checks in a row.
size() { xdotool getwindowgeometry "$WIN" 2> /dev/null | awk '/Geometry/{print $2}'; }
held=0
for i in $(seq 40); do
  [ -n "$WIN" ] || break
  if [ "$(size)" = "1280x720" ]; then
    held=$((held + 1)); [ $held -ge 2 ] && break
  else
    held=0; xdotool windowmove "$WIN" 0 0 windowsize "$WIN" 1280 720
  fi
  sleep 0.5
done
echo "dashboard window: ${WIN:-not found} $(size) ($LAYOUT)"
