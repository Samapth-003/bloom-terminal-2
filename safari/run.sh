set -u
D=$1; UDID=
if [ $D != mac ]; then
  UDID=$(xcrun simctl list devices available | sed -n '/-- iOS 26/,/-- [tvw]/p' | grep -E "$([ $D = iPhone ] && echo 'iPhone 1[67]e' || echo 'iPad mini')" | grep -oE '[0-9A-F-]{36}' | tail -1); xcrun simctl list devices available | grep $UDID
  xcrun simctl boot $UDID; xcrun simctl bootstatus $UDID -b > /dev/null; xcrun simctl openurl $UDID https://example.com; sleep 25
fi
export UDID
mkdir -p /tmp/out; node tools/serve.mjs 8320 & 
sudo safaridriver --enable; safaridriver -p 4444 & sleep 2
node safari/check.mjs $D; X=$?
for f in home-live banks-live plan-live 21 banks; do [ -f /tmp/out/$f.png ] && sips -Z 1000 -s format jpeg -s formatOptions 40 /tmp/out/$f.png --out /tmp/x.jpg >/dev/null && echo "@@$D-$f $(base64 -i /tmp/x.jpg | tr -d '\n')"; done
exit $X
