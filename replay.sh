#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
catalog=${1:-catalog/field_catalog.json}
if [ -n "${JAVA_HOME:-}" ]; then PATH="$JAVA_HOME/bin:$PATH"; export PATH; fi
# The initial online setup in README caches the wrapper and packaging dependencies.
./mvnw -o -q -DskipTests package
exec java -jar target/case-intake.jar --mode=replay "--catalog=$catalog"
