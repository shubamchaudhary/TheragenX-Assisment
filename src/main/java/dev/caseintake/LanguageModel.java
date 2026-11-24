package dev.caseintake;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;

interface LanguageModel {
    record Prediction(String model, JsonNode reply) {}
    Prediction predict(Path fixture, String digest, JsonNode catalog, String text) throws Exception;
}
