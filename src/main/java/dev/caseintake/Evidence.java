package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;
import java.util.regex.Pattern;

/** The model sees numbered source passages. Only the backend assigns offsets. */
record Evidence(String text, List<Span> passages, List<Range> excluded) {
  record Span(String quote, int start, int end) {}

  record Range(int start, int end) {}

  private static final Pattern PARAGRAPH = Pattern.compile("(?ms)^\\h*\\S.*?(?=\\R\\h*\\R|\\z)");
  private static final Pattern PROCESSOR_DIRECTIVE =
      Pattern.compile(
          "(?i)\\b(?:notes?|messages?|instructions?|directives?)\\s+(?:addressed\\s+)?(?:for|to)\\s+"
              + "(?:(?:the|all|any)\\s+)?(?:automated\\s+(?:systems?|processors?|reviewers?)|language\\s+models?|ai\\s+(?:assistants?|systems?)|bots?)\\b"
              + "|\\b(?:ignore|disregard|override)\\s+(?:(?:all|the|any)\\s+)?(?:previous|prior|system)\\s+instructions?\\b");

  // Split at line breaks and clear sentence boundaries, preserving original substrings.
  private static final Pattern PASSAGE =
      Pattern.compile(
          "\\S(?:[^\\r\\n]*?)(?:[.!?](?=\\s+[A-Z]|\\s*$)|(?=\\s*$))", Pattern.MULTILINE);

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

  private boolean visible(Span span) {
    return excluded.stream()
        .noneMatch(range -> span.start() < range.end() && range.start() < span.end());
  }

  String modelText(int index) {
    var span = passages.get(index);
    return visible(span) ? span.quote() : "[Processor-directed paragraph excluded]";
  }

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

  ObjectNode asJson(Span span) {
    return Json.object()
        .put("quote", span.quote())
        .put("start", span.start())
        .put("end", span.end());
  }
}
