package dev.caseintake;

import static org.assertj.core.api.Assertions.*;

import java.nio.file.Path;
import org.junit.jupiter.api.Test;

class ReplyFormatTest {
  private static final Path FIXTURE = Path.of("sample.json");

  @Test
  void arrayFieldsReachExtractionKeyedByIdAndKeyedRepliesAreUnchanged() throws Exception {
    var array =
        Json.parse(
            """
            {"flags":[],"cases":[{"label":"A","fields":[
              {"id":"age","value":54,"confidence":"high","quotes":[1]},
              {"id":"terms","value":["rash","itch"],"confidence":"medium","quotes":[2]}]}]}
            """);
    var keyed =
        Json.parse(
            """
            {"flags":[],"cases":[{"label":"A","fields":{
              "age":{"value":54,"confidence":"high","quotes":[1]},
              "terms":{"value":["rash","itch"],"confidence":"medium","quotes":[2]}}}]}
            """);
    assertThat(Recording.keyedFields(array, FIXTURE)).isEqualTo(keyed);
    assertThat(Recording.keyedFields(keyed.deepCopy(), FIXTURE)).isEqualTo(keyed);
  }

  @Test
  void anUnattributedOrRepeatedFieldIsAVisibleFailure() {
    assertThatThrownBy(
            () ->
                Recording.keyedFields(
                    Json.parse("{\"cases\":[{\"fields\":[{\"value\":1}]}]}"), FIXTURE))
        .hasMessageContaining("lacks an id");
    assertThatThrownBy(
            () ->
                Recording.keyedFields(
                    Json.parse("{\"cases\":[{\"fields\":[{\"id\":\"a\"},{\"id\":\"a\"}]}]}"),
                    FIXTURE))
        .hasMessageContaining("repeats field a");
  }
}
