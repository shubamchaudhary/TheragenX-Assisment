package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.regex.Pattern;

/** A lexical gate for high confidence. It cannot establish clinical correctness. */
final class Confidence {
  /** A number token that is not part of a word or a longer number. */
  private static final Pattern NUMBER =
      Pattern.compile(
          "(?<![\\p{L}\\p{N}.])[-+]?\\d+(?:,\\d{3})*(?:\\.\\d+)?(?![\\p{L}\\p{N}]|\\.\\d)");

  /**
   * True when the value appears literally in the cited passages: an equal number, every list member
   * as a whole word, a date in a common format without a hedge such as "about", or the text itself
   * as a whole word.
   *
   * @param value the proposed value
   * @param spans the cited passages
   * @param type the catalog type, used to recognize dates
   */
  static boolean direct(JsonNode value, Collection<Evidence.Span> spans, String type) {
    String source =
        String.join(" ", spans.stream().map(Evidence.Span::quote).toList())
            .toLowerCase(Locale.ROOT);
    if (value.isNumber()) {
      var numbers = NUMBER.matcher(source);
      while (numbers.find()) {
        if (new java.math.BigDecimal(numbers.group().replace(",", ""))
                .compareTo(value.decimalValue())
            == 0) return true;
      }
      return false;
    }
    if (value.isArray()) {
      if (value.isEmpty()) return false;
      for (var member : value) if (!contains(source, member.asText())) return false;
      return true;
    }
    if (type.equals("date")) {
      var date = LocalDate.parse(value.asText());
      if (Pattern.compile("\\b(approximately|about|around|on or about)\\b").matcher(source).find())
        return false;
      for (String format : List.of("uuuu-MM-dd", "d MMMM uuuu", "d MMM uuuu", "MMMM d, uuuu")) {
        if (contains(source, date.format(DateTimeFormatter.ofPattern(format, Locale.ENGLISH))))
          return true;
      }
      return false;
    }
    return contains(source, value.asText());
  }

  /** Whole-word, case-insensitive match; underscores in codes count as spaces. */
  private static boolean contains(String source, String value) {
    String literal = value.replace('_', ' ').toLowerCase(Locale.ROOT);
    return Pattern.compile("(?<![\\p{L}\\p{N}])" + Pattern.quote(literal) + "(?![\\p{L}\\p{N}])")
        .matcher(source)
        .find();
  }
}
