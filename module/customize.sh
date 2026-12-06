#!/system/bin/sh
SKIPUNZIP=0
ui_print "****************************************"
ui_print "  LinkeTun 2.1 (Xray)"
ui_print "  Xray-core + hev-socks5-tunnel"
ui_print "****************************************"
DIR=/data/adb/linketun
mkdir -p $DIR/bin $DIR/conf $DIR/geo $DIR/logs $DIR/run
cp -f $MODPATH/bin/xray $DIR/bin/xray
cp -f $MODPATH/bin/hev-socks5-tunnel $DIR/bin/hev-socks5-tunnel
cp -f $MODPATH/bin/dnsproxy $DIR/bin/dnsproxy
cp -f $MODPATH/conf/tunnel.yml $DIR/conf/tunnel.yml
cp -f $MODPATH/conf/up.sh $DIR/conf/up.sh
cp -f $MODPATH/conf/down.sh $DIR/conf/down.sh
[ -f $DIR/conf/apps.conf ] || printf "blacklist\n" > $DIR/conf/apps.conf
[ -f $DIR/conf/ipv6_bypass ] || printf "0\n" > $DIR/conf/ipv6_bypass
[ -f $DIR/conf/mode ] || printf "rule\n" > $DIR/conf/mode
cp -f $MODPATH/geo/geoip.dat $DIR/geo/geoip.dat
cp -f $MODPATH/geo/geosite.dat $DIR/geo/geosite.dat
cp -f $MODPATH/ctl.sh $DIR/ctl.sh
cp -f $MODPATH/update_xray.sh $DIR/update_xray.sh
cp -f $MODPATH/update_geo.sh $DIR/update_geo.sh
chmod 755 $DIR/bin/xray $DIR/bin/hev-socks5-tunnel $DIR/bin/dnsproxy $DIR/conf/up.sh $DIR/conf/down.sh $DIR/ctl.sh $DIR/update_xray.sh
[ -f $DIR/.version ] || echo "26.11.9" > $DIR/.version
chmod 755 $MODPATH/action.sh 2>/dev/null
ui_print "- 安装完成，重启后自动启动"
