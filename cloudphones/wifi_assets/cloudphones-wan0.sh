#!/system/bin/sh
# Docker creates the uplink as eth0. Rename it before netd enumerates
# interfaces, so Android does not expose an Ethernet transport to apps.
# The address and routes are attached to the netdev and survive the rename.
if [ -e /sys/class/net/wan0 ]; then
    exit 0
fi
i=0
while [ "$i" -lt 200 ]; do
    if [ -e /sys/class/net/eth0 ]; then
        ip link set eth0 down
        ip link set eth0 name wan0
        ip link set wan0 up
        exit 0
    fi
    sleep 0.05
    i=$((i + 1))
done
exit 1
