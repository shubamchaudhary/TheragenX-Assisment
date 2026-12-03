// npm run model: starts a local llama.cpp server for Qwen2.5-7B on port 8931,
// from MODEL_FILE and LLAMA_SERVER or .local/model.json.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const settings = existsSync(".local/model.json")
  ? JSON.parse(readFileSync(".local/model.json", "utf8"))
  : {};
const binary = process.env.LLAMA_SERVER || settings.binary || "llama-server";
const model = process.env.MODEL_FILE || settings.file;
if (!model || !existsSync(model)) {
  console.error(
    "Set MODEL_FILE to the Qwen GGUF path and LLAMA_SERVER to llama-server. See README.md.",
  );
  process.exit(1);
}
const child = spawn(
  binary,
  [
    "-m",
    model,
    "-c",
    "12288",
    "-t",
    "4",
    "--parallel",
    "1",
    "--alias",
    "qwen2.5-7b-instruct",
    "--host",
    "127.0.0.1",
    "--port",
    "8931",
  ],
  { stdio: "inherit" },
);
child.on("error", (e) => {
  console.error(e.message);
  process.exitCode = 1;
});
child.on("exit", (code) => (process.exitCode = code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => child.kill(signal));
