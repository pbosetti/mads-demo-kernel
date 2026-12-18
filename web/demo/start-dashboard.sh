#!/bin/bash
# Started by the page: an X server on the guest framebuffer (/dev/fb0), the
# dashboard's script folders, then mads-dashboard (run-dashboard.sh).
D=/opt/mads-demo
H=${HOME:-/home/user}
# Xorg's libinput driver only takes input devices that udev has initialized
if [ -x /usr/lib/systemd/systemd-udevd ]; then
  sudo /usr/lib/systemd/systemd-udevd --daemon
  sudo udevadm trigger --subsystem-match=input --action=add
  sudo udevadm settle --timeout=10
fi
sudo Xorg :0 -config $D/xorg.conf -nolisten tcp -noreset -novtswitch -sharevts > /tmp/xorg.log 2>&1 &
for i in $(seq 150); do [ -S /tmp/.X11-unix/X0 ] && break; sleep 0.2; done
DISPLAY=:0 xsetroot -solid '#15181d'

# the broker serves the settings: wait until it listens
for i in $(seq 600); do ss -ltn 2>/dev/null | grep -q ':9092 ' && break; sleep 0.2; done

# Script folders: the installed examples ($(mads -p)/share/mads-dashboard/
# scripts, root's, always listed first), then the siglua examples and the
# demo scripts of the signal sets, copied into folders of the user's own so
# that they can be edited without sudo. install sets the mode: a cp would
# keep the read-only mode of the page's mount.
copy() { # copy <from> <to>
  [ -d "$2" ] && return
  mkdir -p "$2"
  for f in "$1"/*.lua; do install -m 644 "$f" "$2/"; done
}
copy $D/siglua "$H/siglua-examples"
copy $D/siglua-demos "$H/siglua-demos"
mkdir -p "$H/.config/mads-dashboard"
printf '["%s", "%s"]\n' "$H/siglua-examples" "$H/siglua-demos" > "$H/.config/mads-dashboard/script_folders.json"

exec bash $D/run-dashboard.sh $D/layout.json
