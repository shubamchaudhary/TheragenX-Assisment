package dev.caseintake;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

class ConfidenceTest {
  private final List<Evidence.Span> spans =
      List.of(new Evidence.Span("The amount was 25 mg on 2 March 2026.", 0, 37));

  @Test
  void keepsDirectNumbersAndExplicitUnambiguousDatesHigh() {
    assertThat(Confidence.direct(Json.parse("25"), spans, "number")).isTrue();
    assertThat(Confidence.direct(Json.parse("5"), spans, "number")).isFalse();
    assertThat(Confidence.direct(Json.parse("\"2026-03-02\""), spans, "date")).isTrue();
  }

  @Test
  void indirectCategoryAndUnsupportedListMembersNeedAttention() {
    assertThat(Confidence.direct(Json.parse("\"physician\""), spans, "coded")).isFalse();
    assertThat(Confidence.direct(Json.parse("[\"amount\",\"unmentioned\"]"), spans, "string_list"))
        .isFalse();
  }
}
