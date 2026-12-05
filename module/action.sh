#!/system/bin/sh
DIR=/data/adb/linketun
if [ "$(sh "$DIR/ctl.sh" status)" = "running" ]; then
  sh "$DIR/ctl.sh" stop
  echo "LinkeTun 内核已停止"
else
  sh "$DIR/ctl.sh" resume
  echo "LinkeTun 内核已启动"
fi
sleep 1
echo "当前状态：$(sh "$DIR/ctl.sh" status)"
