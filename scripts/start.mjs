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
function run(command, args, options = {}) {
  const r = spawnSync(command, args, { env, stdio: "inherit", ...options });
  if (r.error) console.error(r.error.message);
  if (r.status !== 0) process.exit(r.status ?? 1);
}
const javaVersion =
  spawnSync(java, ["-version"], { encoding: "utf8" }).stderr ?? "";
if (Number(/version "(\d+)/.exec(javaVersion)?.[1] ?? 0) < 21) {
  console.error("Set JAVA_HOME to a JDK 21 installation. See README.md.");
  process.exit(1);
}
if (!existsSync("node_modules/vite"))
  run(win ? "npm.cmd" : "npm", ["ci"], { shell: win });
run(win ? "npm.cmd" : "npm", ["run", "build"], { shell: win });
run(win ? "mvnw.cmd" : "./mvnw", ["-q", "-DskipTests", "package"], {
  shell: win,
});
console.log("Opening the review service at http://127.0.0.1:8080");
const service = spawn(java, ["-jar", "target/case-intake.jar"], {
  stdio: "inherit",
  env,
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => service.kill(signal));
service.on("exit", (code) => (process.exitCode = code ?? 0));
