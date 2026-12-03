package dev.caseintake;

import java.net.URI;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import org.springframework.boot.*;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * Entry point of the single jar. With {@code --mode=live} or {@code --mode=replay} it runs the
 * extraction pipeline once and exits; without {@code --mode} it starts the Spring Boot server that
 * serves the review API and the UI.
 */
@SpringBootApplication
public class Intake {
  /**
   * Chooses what to run. Live mode builds an {@link HttpModel} from the {@code MODEL_*} environment
   * variables; replay mode uses {@link Recording}. Both then run the same {@link Pipeline}.
   *
   * @param args {@code --mode}, and optionally {@code --only}, {@code --docs}, {@code --catalog},
   *     {@code --fixtures} and {@code --out}
   */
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

  /**
   * The single value of a command-line option, or {@code fallback} when the option is absent. An
   * empty or repeated value is an error.
   */
  private static String option(ApplicationArguments args, String name, String fallback) {
    if (!args.containsOption(name)) return fallback;
    var values = args.getOptionValues(name);
    if (values.size() != 1 || values.getFirst().isBlank())
      throw new IllegalArgumentException("Supply one value for --" + name);
    return values.getFirst();
  }

  /** An environment variable, or {@code fallback} when it is not set. */
  private static String env(String key, String fallback) {
    return System.getenv().getOrDefault(key, fallback);
  }
}
