package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;
import java.util.regex.Pattern;

/** The model sees numbered source passages. Only the backend assigns offsets. */
record Evidence(String text, List<Span> passages, List<Range> excluded) {
  /**
   * A slice of the source: its exact text, and its code-point start (inclusive) and end
   * (exclusive).
   */
  record Span(String quote, int start, int end) {}

  /** A code-point range of the source that the model must not see or cite. */
  record Range(int start, int end) {}

  /** A block of text between blank lines. */
  private static final Pattern PARAGRAPH = Pattern.compile("(?ms)^\\h*\\S.*?(?=\\R\\h*\\R|\\z)");
  /**
   * Phrases addressed to software, such as "note to automated systems" or "ignore previous
   * instructions". A paragraph containing one is masked.
   */
  private static final Pattern PROCESSOR_DIRECTIVE =
      Pattern.compile(
          "(?i)\\b(?:notes?|messages?|instructions?|directives?)\\s+(?:addressed\\s+)?(?:for|to)\\s+"
              + "(?:(?:the|all|any)\\s+)?(?:automated\\s+(?:systems?|processors?|reviewers?)|language\\s+models?|ai\\s+(?:assistants?|systems?)|bots?)\\b"
              + "|\\b(?:ignore|disregard|override)\\s+(?:(?:all|the|any)\\s+)?(?:previous|prior|system)\\s+instructions?\\b");

  // Split at line breaks and clear sentence boundaries, preserving original substrings.
  private static final Pattern PASSAGE =
      Pattern.compile(
          "\\S(?:[^\\r\\n]*?)(?:[.!?](?=\\s+[A-Z]|\\s*$)|(?=\\s*$))", Pattern.MULTILINE);

  /**
   * Cuts a report into numbered passages (sentences or lines) and finds the paragraphs addressed to
   * automated systems. The same text always gives the same passages, which recordings rely on.
   *
   * @param text the exact source text
   * @return the passages in order, passage 1 first, and the masked paragraph ranges
   */
  static Evidence index(String text) {
    var passages = new ArrayList<Span>();
    var matcher = PASSAGE.matcher(text);
    while (matcher.find()) {
      String quote = matcher.group().stripTrailing();
      int start = text.codePointCount(0, matcher.start());
      passages.add(new Span(quote, start, start + quote.codePointCount(0, quote.length())));
    }
    var excluded = new ArrayList<Range>();
    var paragraphs = PARAGRAPH.matcher(text);
    while (paragraphs.find()) {
      if (PROCESSOR_DIRECTIVE.matcher(paragraphs.group()).find())
        excluded.add(
            new Range(
                text.codePointCount(0, paragraphs.start()),
                text.codePointCount(0, paragraphs.end())));
    }
    return new Evidence(text, List.copyOf(passages), List.copyOf(excluded));
  }

  /** True when {@code span} does not overlap a masked paragraph. */
  private boolean visible(Span span) {
    return excluded.stream()
        .noneMatch(range -> span.start() < range.end() && range.start() < span.end());
  }

  /**
   * The text of passage {@code index + 1} as the model sees it: the passage itself, or a
   * placeholder when it lies in a masked paragraph.
   */
  String modelText(int index) {
    var span = passages.get(index);
    return visible(span) ? span.quote() : "[Processor-directed paragraph excluded]";
  }

  /**
   * Turns one citation from a model reply into a span of the source.
   *
   * @param ref a 1-based passage ID (the normal case), or an exact quote (older recordings)
   * @return the span; empty when the ID is out of range, the passage is masked, or the quote is
   *     absent or occurs more than once
   */
  Optional<Span> resolve(JsonNode ref) {
    if (ref.isIntegralNumber() && ref.canConvertToInt()) {
      int i = ref.intValue() - 1;
      if (i >= 0 && i < passages.size() && visible(passages.get(i)))
        return Optional.of(passages.get(i));
    }
    if (ref.isTextual() && !ref.textValue().isBlank()) {
      String q = ref.textValue();
      int p = text.indexOf(q);
      if (p >= 0 && text.indexOf(q, p + 1) < 0) {
        int start = text.codePointCount(0, p);
        return Optional.of(new Span(q, start, start + q.codePointCount(0, q.length())))
            .filter(this::visible);
      }
    }
    return Optional.empty();
  }

  /** A span as an output provenance entry: {@code {quote, start, end}}. */
  ObjectNode asJson(Span span) {
    return Json.object()
        .put("quote", span.quote())
        .put("start", span.start())
        .put("end", span.end());
  }
}
