package dev.caseintake;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class CorpusReplayTest {
  @TempDir Path rebuilt;

  @Test
  void allCommittedJsonFilesAreReproducibleWithoutAProvider() throws Exception {
    Intake.main(new String[] {"--mode=replay", "--out=" + rebuilt});
    Path committed = Path.of("out");
    assertThat(jsonNames(rebuilt)).containsExactlyElementsOf(jsonNames(committed));
    for (String name : jsonNames(committed)) {
      assertThat(Files.readString(rebuilt.resolve(name))).as(name).doesNotContain("\r");
      assertThat(Json.read(rebuilt.resolve(name)))
          .as(name)
          .isEqualTo(Json.read(committed.resolve(name)));
    }
  }

  private List<String> jsonNames(Path directory) throws Exception {
    try (var paths = Files.list(directory)) {
      return paths
          .map(p -> p.getFileName().toString())
          .filter(n -> n.endsWith(".json"))
          .sorted()
          .toList();
    }
  }
}
