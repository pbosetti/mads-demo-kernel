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

if [ "${MADS_GL:-virgl}" = "virgl" ]; then
  # GL through the page's WebGL2 (virglrenderer); the driver reports GL 2.1,
  # the dashboard asks for 3.0: what ImGui and ImPlot use is within GLES 3.0
  export LIBGL_ALWAYS_SOFTWARE=1 GALLIUM_DRIVER=virpipe
  export MESA_GL_VERSION_OVERRIDE=3.0 MESA_GLSL_VERSION_OVERRIDE=130
else
  export LIBGL_ALWAYS_SOFTWARE=1      # llvmpipe: CPU only, slow
fi
echo "GL: ${MADS_GL:-virgl}"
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
