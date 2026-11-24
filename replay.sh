#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
catalog=${1:-catalog/field_catalog.json}
if [ -n "${JAVA_HOME:-}" ]; then
  if command -v cygpath >/dev/null 2>&1; then JAVA_HOME=$(cygpath -u "$JAVA_HOME"); export JAVA_HOME; fi
  PATH="$JAVA_HOME/bin:$PATH"; export PATH
fi
# A fresh jar can also be in use by the running desk on Windows.
if [ ! -f target/case-intake.jar ] || [ -n "$(find src/main pom.xml -newer target/case-intake.jar -print -quit)" ]; then
  ./mvnw -o -q -DskipTests package
fi
exec java -jar target/case-intake.jar --mode=replay "--catalog=$catalog"
