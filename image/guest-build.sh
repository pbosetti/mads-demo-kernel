#!/bin/bash
# Runs INSIDE the unkernel Debian guest (see build-image.sh): installs MADS,
# Xorg and Mesa on top of unkernel's Debian 13, then writes the whole root as
# a zstd erofs image to /mnt/w/mads-demo.erofs.
# Expects in /mnt/w: mads-gui.deb (Mads-v3.0.0-Linux-aarch64.deb),
# signals.plugin and lowpass.plugin (aarch64).
set -ex
exec > /mnt/w/guest-build.log 2>&1

sudo apt-get update -q
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends \
  /mnt/w/mads-gui.deb \
  xserver-xorg-core xserver-xorg-video-fbdev xserver-xorg-input-libinput xinit \
  x11-xserver-utils libgl1 libglx-mesa0 libgl1-mesa-dri mesa-utils \
  fonts-dejavu-core xterm xdotool erofs-utils
sudo cp /mnt/w/signals.plugin /mnt/w/lowpass.plugin /usr/local/lib/
sudo ldconfig
if ldd /usr/local/bin/mads-dashboard | grep "not found"; then exit 1; fi

# trim what the demo never uses
sudo apt-get clean
sudo rm -rf /var/lib/apt/lists/* /usr/share/doc/* /usr/share/man/* /usr/share/info/* \
  /var/log/*.log /var/log/apt/* /tmp/* /home/user/.bash_history
sudo find /usr/share/locale -mindepth 1 -maxdepth 1 ! -name 'en*' ! -name 'locale.alias' -exec rm -rf {} +
sudo rm -f /usr/libexec/gcc/aarch64-linux-gnu/14/cc1 /usr/lib/udev/hwdb.bin
sudo rm -rf /usr/lib/udev/hwdb.d

# the root as the guest sees it (overlay of the distro image and the data
# disk), without the other mounts; zstd is the one compressor unkernel's
# kernel reads (no lzma; lz4 traps in z_erofs_gbuf_growsize)
sudo mkdir -p /mnt/root
sudo mount --bind / /mnt/root
sudo mkfs.erofs -L kwroot -zzstd,12 -C65536 -Efragments,dedupe -T0 \
  --workers="$(nproc)" --quiet /mnt/w/mads-demo.erofs /mnt/root
sudo umount /mnt/root
ls -la /mnt/w/mads-demo.erofs
