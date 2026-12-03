// One command an agent (or a person) runs after any change: npm run verify
// Runs every acceptance check without a key or network and never modifies out/.
// Pass --online to let Maven resolve dependencies on a cold machine.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const win = process.platform === "win32";
const online = process.argv.includes("--online");
const localJava = ".local/java-home";
const javaHome =
  process.env.JAVA_HOME ||
  (existsSync(localJava) ? readFileSync(localJava, "utf8").trim() : "");
const bin = (tool) =>
  javaHome ? join(javaHome, "bin", win ? tool + ".exe" : tool) : tool;
const env = { ...process.env, ...(javaHome ? { JAVA_HOME: javaHome } : {}) };
delete env.MODEL_ENDPOINT; // never call a model while verifying
const python = win ? "python" : "python3";
const sep = win ? ";" : ":";

/** Runs one command and returns whether it succeeded, with its output. */
function run(command, args) {
  if (win && /\.(cmd|bat)$/.test(command)) {
    args = ["/d", "/c", command, ...args];
    command = process.env.ComSpec || "cmd.exe";
  }
  const r = spawnSync(command, args, { env, encoding: "utf8" });
  return { ok: r.status === 0, out: (r.stdout || "") + (r.stderr || "") };
}

const scratch = ".local/verify";
const steps = [
  [
    "Backend tests",
    () =>
      run(win ? ".\\mvnw.cmd" : "./mvnw", [
        ...(online ? [] : ["-o"]),
        "-q",
        "test",
      ]),
  ],
  ["Type check", () => run(win ? "npx.cmd" : "npx", ["tsc", "--noEmit"])],
  ["UI tests", () => run(win ? "npx.cmd" : "npx", ["vitest", "run"])],
  [
    "Offline replay reproduces out/",
    () => {
      rmSync(scratch, { recursive: true, force: true });
      mkdirSync(scratch + "/classes", { recursive: true });
      const lib = `tools/replay-lib/*`;
      const compiled = run(bin("javac"), [
        "--release", "21", "-encoding", "UTF-8", "-proc:none",
        "-classpath", lib, "-sourcepath", "src/main/java",
        "-d", scratch + "/classes",
        "src/main/java/dev/caseintake/OfflineReplay.java",
      ]);
      if (!compiled.ok) return compiled;
      const replayed = run(bin("java"), [
        `-Dreplay.out=${scratch}/out`,
        "-classpath", `${scratch}/classes${sep}${lib}`,
        "dev.caseintake.OfflineReplay",
      ]);
      if (!replayed.ok) return replayed;
      return run(python, ["tools/verify.py", "--compare", `${scratch}/out`]);
    },
  ],
  [
    "Public answers score",
    () =>
      run(python, [
        "tools/check.py", "--catalog", "catalog/field_catalog.json",
        "--answers", "answers", "--out", "out", "--docs", "documents", "--quiet",
      ]),
  ],
];

let failed = 0;
for (const [name, step] of steps) {
  const started = Date.now();
  const { ok, out } = step();
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} (${seconds}s)`);
  const summary = out
    .split("\n")
    .filter((l) => /Field points|Tests |Test Files|documents=|exact_spans|ERROR|FAIL|error TS|Assertion|differs/.test(l))
    .slice(0, ok ? 3 : 25);
  for (const line of summary) console.log("      " + line.replace(/\x1b\[[0-9;]*m/g, "").trim());
  if (!ok) failed++;
}
console.log(failed ? `\n${failed} step(s) failed.` : "\nAll checks passed. out/ was not modified.");
process.exit(failed ? 1 : 0);
