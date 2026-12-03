// npm start: builds the UI and the jar, then starts the review desk on
// http://127.0.0.1:8080 (SERVER_PORT to change it). npm run live does the same
// with .env loaded, so Ask the report can answer new questions.
import { spawnSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const win = process.platform === "win32";
const localJava = ".local/java-home";
const configured =
  process.env.JAVA_HOME ||
  (existsSync(localJava) ? readFileSync(localJava, "utf8").trim() : "");
const java = configured
  ? join(configured, "bin", win ? "java.exe" : "java")
  : "java";
const env = {
  ...process.env,
  ...(configured ? { JAVA_HOME: configured } : {}),
};
/**
 * Runs a command in the foreground and exits with its code when it fails. On
 * Windows, a .cmd file runs through cmd.exe.
 */
function run(command, args) {
  if (win && command.endsWith(".cmd")) {
    args = ["/d", "/c", command, ...args];
    command = process.env.ComSpec || "cmd.exe";
  }
  const r = spawnSync(command, args, { env, stdio: "inherit" });
  if (r.error) console.error(r.error.message);
  if (r.status !== 0) process.exit(r.status ?? 1);
}
const javaVersion =
  spawnSync(java, ["-version"], { encoding: "utf8" }).stderr ?? "";
if (Number(/version "(\d+)/.exec(javaVersion)?.[1] ?? 0) < 21) {
  console.error("Set JAVA_HOME to a JDK 21 installation. See README.md.");
  process.exit(1);
}
if (!existsSync("node_modules/vite")) run(win ? "npm.cmd" : "npm", ["ci"]);
run(win ? "npm.cmd" : "npm", ["run", "build"]);
// An explicit path: Windows may be configured not to search the current folder.
run(win ? ".\\mvnw.cmd" : "./mvnw", ["-q", "-DskipTests", "package"]);
console.log(
  `Starting the review desk at http://127.0.0.1:${env.SERVER_PORT || "8080"}`,
);
console.log(
  env.MODEL_ENDPOINT
    ? `Ask the report: live via ${env.MODEL_PROVIDER || "provider"}/${env.MODEL_NAME || "model"}`
    : "Ask the report: offline, recorded answers only. Use npm run live to load .env.",
);
const service = spawn(java, ["-jar", "target/case-intake.jar"], {
  stdio: "inherit",
  env,
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => service.kill(signal));
service.on("exit", (code) => (process.exitCode = code ?? 0));
