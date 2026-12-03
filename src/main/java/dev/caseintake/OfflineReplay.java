package dev.caseintake;

import java.nio.file.Path;

/** Cold-checkout entry point used by replay.sh. All extraction logic is shared with Spring Boot. */
public final class OfflineReplay {
  /**
   * Replays every report from {@code fixtures/} into {@code out/}, or into the folder named by
   * {@code -Dreplay.out}.
   *
   * @param args optionally one catalog path; the committed catalog by default
   */
  public static void main(String[] args) throws Exception {
    if (args.length > 1) throw new IllegalArgumentException("Usage: ./replay.sh [catalog-path]");
    Path catalog = Path.of(args.length == 1 ? args[0] : "catalog/field_catalog.json");
    // -Dreplay.out=<dir> writes elsewhere, so a check can compare without touching out/.
    Path out = Path.of(System.getProperty("replay.out", "out"));
    new Pipeline(Path.of("documents"), catalog, Path.of("fixtures"), out)
        .run("replay", new Recording(), "");
  }
}
