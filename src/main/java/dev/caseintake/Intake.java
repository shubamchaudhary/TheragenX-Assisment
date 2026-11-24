package dev.caseintake;

import java.net.URI;
import java.nio.file.*;
import java.util.*;
import org.springframework.boot.*;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class Intake {
  public static void main(String[] args) throws Exception {
    var options = new DefaultApplicationArguments(args);
    if (!options.containsOption("mode")) {
      SpringApplication.run(Intake.class, args);
      return;
    }
    var mode = option(options, "mode", "");
    LanguageModel provider =
        switch (mode) {
          case "replay" -> new Recording();
          case "live" ->
              new HttpModel(
                  URI.create(env("MODEL_ENDPOINT", "http://127.0.0.1:8931/v1/chat/completions")),
                  env("MODEL_PROVIDER", "llama.cpp"),
                  env("MODEL_NAME", "qwen2.5-7b-instruct"),
                  env("MODEL_API_KEY", ""),
                  Long.parseLong(env("MODEL_INTERVAL_MS", "1000")));
          default -> throw new IllegalArgumentException("Use --mode=live or --mode=replay.");
        };
    var catalog = Json.read(Path.of(option(options, "catalog", "catalog/field_catalog.json")));
    var sources = Sources.discover(Path.of(option(options, "docs", "documents")));
    if (sources.isEmpty())
      throw new IllegalArgumentException("No TXT or PDF reports in the documents directory.");
    String only = option(options, "only", "");
    if (!only.isEmpty() && !sources.containsKey(only))
      throw new IllegalArgumentException("Unknown document " + only);
    for (var source : sources.entrySet()) {
      String id = source.getKey();
      if (!only.isEmpty() && !id.equals(only)) continue;
      var path = source.getValue();
      System.out.println(mode + " " + id);
      var dest = Path.of(option(options, "out", "out")).resolve(id + ".json");
      var sourceText = Sources.read(path);
      if (sourceText.isEmpty()) {
        var out =
            Json.object()
                .put("document_id", id)
                .put("catalog_version", catalog.required("catalog_version").asText());
        out.putArray("flags").add("unsupported_format");
        out.putArray("cases");
        Json.write(dest, out);
        continue;
      }
      var input = sourceText.get();
      var text = input.text();
      var fixture = Path.of(option(options, "fixtures", "fixtures")).resolve(id + ".json");
      var prediction = provider.predict(fixture, input.digest(), catalog, text);
      CaseRepair.apply(
          provider, prediction.reply(), fixture.getParent(), id, input.digest(), catalog, text);
      Json.write(dest, Extraction.build(id, text, catalog, prediction.model(), prediction.reply()));
    }
    var directory = Path.of(option(options, "out", "out"));
    Json.write(
        directory.resolve("duplicates.json"),
        Duplicates.find(directory, sources.keySet(), catalog));
  }

  private static String option(ApplicationArguments args, String name, String fallback) {
    if (!args.containsOption(name)) return fallback;
    var values = args.getOptionValues(name);
    if (values.size() != 1 || values.getFirst().isBlank())
      throw new IllegalArgumentException("Supply one value for --" + name);
    return values.getFirst();
  }

  private static String env(String key, String fallback) {
    return System.getenv().getOrDefault(key, fallback);
  }
}
