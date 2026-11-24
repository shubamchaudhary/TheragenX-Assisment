package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.*;
import java.util.*;
import java.util.stream.StreamSupport;

final class Rules {
    private Rules() {}
    static Optional<String> violation(JsonNode spec, JsonNode value) {
        String type = spec.path("type").asText();
        boolean valid = switch (type) {
            case "string" -> value.isTextual() && !value.asText().isBlank();
            case "integer" -> value.isIntegralNumber();
            case "number" -> value.isNumber() && Double.isFinite(value.doubleValue());
            case "date" -> isDate(value);
            case "coded" -> allowed(spec, value);
            case "coded_multi", "string_list" -> arrayMatches(spec, value, type.equals("coded_multi"));
            default -> throw new IllegalArgumentException("Unrecognized catalog type " + type);
        };
        if (!valid) return Optional.of("Value fails catalog type or options (" + type + ").");
        var rule = spec.path("validation");
        if (rule.has("pattern") && !value.asText().matches(rule.get("pattern").asText()))
            return Optional.of("Value fails the catalog pattern.");
        if (value.isNumber() && ((rule.has("min") && value.decimalValue().compareTo(rule.get("min").decimalValue()) < 0)
                || (rule.has("max") && value.decimalValue().compareTo(rule.get("max").decimalValue()) > 0)))
            return Optional.of("Value is outside the catalog range.");
        return Optional.empty();
    }
    private static boolean isDate(JsonNode value) {
        if (!value.isTextual() || !value.asText().matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) return false;
        try { LocalDate.parse(value.asText()); return true; }
        catch (DateTimeException invalid) { return false; }
    }
    static boolean contains(JsonNode array, String text) {
        return StreamSupport.stream(array.spliterator(), false).anyMatch(n -> n.asText().equals(text));
    }
    private static boolean allowed(JsonNode spec, JsonNode value) {
        return value.isTextual() && StreamSupport.stream(spec.path("options").spliterator(), false)
            .anyMatch(o -> o.path("code").equals(value));
    }
    private static boolean arrayMatches(JsonNode spec, JsonNode value, boolean coded) {
        if (!value.isArray() || (coded && value.isEmpty())) return false;
        var unique = new HashSet<String>();
        for (var item : value) {
            if (!item.isTextual() || item.asText().isBlank() || !unique.add(item.asText())
                || (coded && !allowed(spec, item))) return false;
        }
        return true;
    }
}
