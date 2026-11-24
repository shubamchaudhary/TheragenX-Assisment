package dev.caseintake;

import java.net.URI;
import java.nio.file.*;
import java.time.Duration;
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
                  Long.parseLong(env("MODEL_INTERVAL_MS", "1000")),
                  Duration.ofMinutes(Long.parseLong(env("MODEL_TIMEOUT_MINUTES", "60"))),
                  Integer.parseInt(
                      env("MODEL_MAX_TOKENS", String.valueOf(Prompt.DEFAULT_MAX_TOKENS))));
          default -> throw new IllegalArgumentException("Use --mode=live or --mode=replay.");
        };
    new Pipeline(
            Path.of(option(options, "docs", "documents")),
            Path.of(option(options, "catalog", "catalog/field_catalog.json")),
            Path.of(option(options, "fixtures", "fixtures")),
            Path.of(option(options, "out", "out")))
        .run(mode, provider, option(options, "only", ""));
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
