import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const maxPcm = 16000 * 2 * 30; // 30 seconds, mono signed 16-bit, 16 kHz
const script = fileURLToPath(
  new URL("../../../scripts/lume-stt.py", import.meta.url),
);
const ffmpegBinary = "/opt/homebrew/bin/ffmpeg";
const pythonBinary = "/opt/homebrew/opt/python@3.11/bin/python3.11";
let busy = false;

/** Local MLX Whisper STT requires macOS native binaries and the bundled script. */
export function voiceAvailable() {
  return (
    process.platform === "darwin" &&
    existsSync(ffmpegBinary) &&
    existsSync(pythonBinary) &&
    existsSync(script)
  );
}

// No inherited credentials, filenames supplied by the client or audio files on disk.
function run(
  binary: string,
  args: string[],
  input: Buffer,
  signal: AbortSignal,
  limit: number,
): Promise<Buffer> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, {
      env: {
        HOME: homedir(),
        PATH: "/opt/homebrew/bin:/usr/bin:/bin",
        LANG: "en_US.UTF-8",
        HF_HUB_OFFLINE: "1",
      },
      stdio: ["pipe", "pipe", "ignore"],
    });
    const chunks: Buffer[] = [];
    let bytes = 0;
    const stop = () => {
      child.kill("SIGKILL");
    };
    signal.addEventListener("abort", stop, { once: true });
    let failed = false;
    child.on("error", () => {
      failed = true;
    });
    child.stdin.on("error", () => {
      failed = true;
    });
    child.stdout.on("error", () => {
      failed = true;
      stop();
    });
    child.stdout.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > limit) return stop();
      chunks.push(chunk);
    });
    child.on("close", (code) => {
      signal.removeEventListener("abort", stop);
      if (signal.aborted) return reject(signal.reason);
      if (bytes > limit) return reject(new Error("LUME_STT_LIMIT"));
      if (failed || code !== 0) return reject(new Error("LUME_STT_FAILED"));
      resolve(Buffer.concat(chunks));
    });
    child.stdin.end(input);
  });
}

export async function transcribe(
  audio: Buffer,
  signal: AbortSignal,
): Promise<string> {
  signal.throwIfAborted();
  if (busy) throw new Error("LUME_STT_BUSY");
  if (audio.length < 12 || audio.length > 4 * 1024 * 1024)
    throw new Error("LUME_STT_LIMIT");
  const format =
    audio.readUInt32BE(0) === 0x1a45dfa3
      ? "matroska"
      : audio.toString("ascii", 4, 8) === "ftyp"
        ? "mov"
        : null;
  if (!format) throw new Error("LUME_STT_FORMAT");
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(45000)]);
  busy = true;
  try {
    const pcm = await run(
      "/opt/homebrew/bin/ffmpeg",
      [
        "-v",
        "error",
        "-nostdin",
        "-protocol_whitelist",
        "pipe",
        "-threads",
        "1",
        "-f",
        format,
        "-i",
        "pipe:0",
        "-map",
        "0:a:0",
        "-t",
        "31",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-f",
        "s16le",
        "pipe:1",
      ],
      audio,
      deadline,
      maxPcm,
    );
    if (pcm.length < 6400) throw new Error("LUME_STT_EMPTY");
    const text = (
      await run(
        "/opt/homebrew/opt/python@3.11/bin/python3.11",
        ["-B", script],
        pcm,
        deadline,
        8192,
      )
    )
      .toString("utf8")
      .trim();
    if (!text) throw new Error("LUME_STT_EMPTY");
    return text;
  } finally {
    busy = false;
  }
}
