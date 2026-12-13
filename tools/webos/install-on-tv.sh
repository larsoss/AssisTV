#!/bin/sh
# Runs ON the TV (root, Homebrew Channel). Installs /tmp/assistv.ipk next to the other apps:
# no reboot, no reset, other apps (CleanYourTV, …) untouched.
#   scp assistv.ipk install-on-tv.sh root@<tv>:/tmp/ && ssh root@<tv> sh /tmp/install-on-tv.sh
IPK=${1:-/tmp/assistv.ipk}
ID=io.github.indoor25.assistv
[ -f "$IPK" ] || { echo "no $IPK"; exit 1; }
timeout 120 luna-send -i luna://com.webos.appInstallService/dev/install \
  "{\"id\":\"com.ares.defaultName\",\"ipkUrl\":\"$IPK\",\"subscribe\":true}" > /tmp/assistv-install.log 2>&1 &
PID=$!
i=0
while [ $i -lt 110 ]; do
  if grep -q '"installed"' /tmp/assistv-install.log 2>/dev/null; then echo "installed"; break; fi
  if grep -qiE '"(failed|error)"|errorCode|"returnValue": *false' /tmp/assistv-install.log 2>/dev/null; then echo "FAILED"; cat /tmp/assistv-install.log; kill $PID 2>/dev/null; exit 1; fi
  sleep 1; i=$((i+1))
done
kill $PID 2>/dev/null
ls /media/developer/apps/usr/palm/applications/$ID/appinfo.json >/dev/null 2>&1 && echo "app present: $ID" || { echo "app missing"; cat /tmp/assistv-install.log; exit 1; }
rm -f "$IPK"
