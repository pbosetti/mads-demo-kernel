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
  WIN=$(xdotool search --name 'MADS Dashboard' 2> /dev/null | head -1)
  [ -n "$WIN" ] && break; sleep 0.2
done
[ -n "$WIN" ] && xdotool windowmove "$WIN" 0 0 windowsize "$WIN" 1280 720
echo "dashboard window: ${WIN:-not found} ($LAYOUT)"
