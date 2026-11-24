package dev.caseintake;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Path;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

class CaseRepairTest {
  @Test
  void repairsMalformedFieldsOnceAndKeepsAlreadyStructuredPredictions() throws Exception {
    var reply =
        Json.parse(
            """
            {"cases":[{"label":"First","fields":{"x":{"value":"old"}}},
            {"label":"Second","fields":{"x":"cited","y":{"value":"keep"},"withheld":null,"disputed":"other"}}]}
            """);
    var calls = new AtomicInteger();
    LanguageModel model =
        (path, digest, catalog, text, selector) -> {
          calls.incrementAndGet();
          assertThat(selector.index()).isEqualTo(1);
          return new LanguageModel.Prediction(
              "test",
              Json.parse(
                  """
                  {"cases":[{"label":"Second","fields":{"x":{"value":"cited","quotes":[1]},"y":{"value":"replace"},"withheld":{"value":7},"disputed":{"value":"changed","quotes":[1]}}}]}
                  """));
        };
    CaseRepair.apply(model, reply, Path.of("fixtures"), "demo", "digest", Json.object(), "source");
    assertThat(reply.at("/cases/1/fields/withheld").isNull()).isTrue();
    assertThat(reply.at("/cases/1/fields/disputed/status").asText()).isEqualTo("unknown");
    assertThat(calls.get()).isEqualTo(1);
    assertThat(reply.at("/cases/1/fields/x/value").asText()).isEqualTo("cited");
    assertThat(reply.at("/cases/1/fields/y/value").asText()).isEqualTo("keep");
  }
}
