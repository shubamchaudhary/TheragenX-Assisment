package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;
import java.util.regex.Pattern;

/** The model sees numbered source passages. Only the backend assigns offsets. */
record Evidence(String text, List<Span> passages) {
    record Span(String quote, int start, int end) {}
    // Split at line breaks and clear sentence boundaries, preserving original substrings.
    private static final Pattern PASSAGE = Pattern.compile("\\S(?:[^\\r\\n]*?)(?:[.!?](?=\\s+[A-Z]|\\s*$)|(?=\\s*$))", Pattern.MULTILINE);
    static Evidence index(String text) {
        var passages = new ArrayList<Span>();
        var matcher = PASSAGE.matcher(text);
        while (matcher.find()) {
            String quote = matcher.group().stripTrailing();
            int start = text.codePointCount(0, matcher.start());
            passages.add(new Span(quote, start, start + quote.codePointCount(0, quote.length())));
        }
        return new Evidence(text, List.copyOf(passages));
    }
    Optional<Span> resolve(JsonNode ref) {
        if (ref.isIntegralNumber() && ref.canConvertToInt()) {
            int i = ref.intValue() - 1;
            if (i >= 0 && i < passages.size()) return Optional.of(passages.get(i));
        }
        if (ref.isTextual() && !ref.textValue().isBlank()) {
            String q = ref.textValue();
            int p = text.indexOf(q);
            if (p >= 0 && text.indexOf(q, p + 1) < 0) {
                int start = text.codePointCount(0, p);
                return Optional.of(new Span(q, start, start + q.codePointCount(0, q.length())));
            }
        }
        return Optional.empty();
    }
    ObjectNode asJson(Span span) {
        return Json.object().put("quote", span.quote()).put("start", span.start()).put("end", span.end());
    }
}
