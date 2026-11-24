#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
catalog=${1:-catalog/field_catalog.json}
if [ -z "${JAVA_HOME:-}" ] && [ -s .local/java-home ]; then
  JAVA_HOME=$(cat .local/java-home); export JAVA_HOME
fi
if [ -n "${JAVA_HOME:-}" ]; then
  if command -v cygpath >/dev/null 2>&1; then JAVA_HOME=$(cygpath -u "$JAVA_HOME"); export JAVA_HOME; fi
  PATH="$JAVA_HOME/bin:$PATH"; export PATH
fi
# Compile the shared source directly. A fresh checkout needs only the JDK.
classes=target/offline-replay
mkdir -p "$classes"
javac --release 21 -encoding UTF-8 -proc:none -classpath 'tools/replay-lib/*' \
  -sourcepath src/main/java -d "$classes" src/main/java/dev/caseintake/OfflineReplay.java
case "$(uname -s)" in
  CYGWIN*|MINGW*|MSYS*) separator=';' ;;
  *) separator=':' ;;
esac
exec java -classpath "$classes${separator}tools/replay-lib/*" dev.caseintake.OfflineReplay "$catalog"
