#!/usr/bin/env node
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

// Digital silence reads about -91 dB; anything peaking this low is inaudible.
const SILENT_PEAK_DB = -60;

const HELP = `Usage: node intro_video.mjs <command> [options]

Commands:
  check <mp4>                             Stream summary and volumedetect; fails without an audible audio stream
  poster <mp4> [--at 00:00:06] [--out <png>]
                                          Save one frame (default: <mp4 name>-poster.png beside the video)
  master <input> --out <mp4> [--lufs -14] Two-pass loudnorm to H.264 yuv420p + AAC with +faststart
  readme-embed --video <path> --poster <path>
                                          Print the README markdown snippet (paths relative to the README, or URLs)

Options:
  -h, --help   Show this help

Env vars: none. check, poster and master need ffmpeg and ffprobe on PATH.
Exit codes: 0 success, 1 failed check or ffmpeg error, 2 bad usage or ffmpeg missing.`;

class Failure extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

const usage = (message) => new Failure(`${message}\nRun with --help for usage.`, 2);

async function tool(name, args) {
  try {
    return await run(name, args, { maxBuffer: 32 * 1024 * 1024 });
  } catch (err) {
    if (err.code === "ENOENT") {
      throw new Failure(`${name} was not found on PATH. Install ffmpeg (which includes ffprobe) and run again.`, 2);
    }
    throw new Failure(`${name} failed:\n${String(err.stderr || err.message).trim().slice(-800)}`);
  }
}

function parseArgs(argv, allowed) {
  const positional = [];
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("-")) {
      positional.push(arg);
      continue;
    }
    if (!allowed.includes(arg)) throw usage(`Unknown option: ${arg}`);
    const value = argv[++i];
    // A loudness target such as -14 starts with a dash and is still a value.
    if (value === undefined || allowed.includes(value)) throw usage(`Missing value for ${arg}`);
    options[arg.slice(2)] = value;
  }
  return { positional, options };
}

function inputFile(positional) {
  if (positional.length !== 1) throw usage("Expected exactly one input file");
  const file = path.resolve(positional[0]);
  if (!existsSync(file)) throw new Failure(`File not found: ${positional[0]}`);
  return file;
}

async function probe(file) {
  const { stdout } = await tool("ffprobe", [
    "-v", "error",
    "-show_entries", "format=duration:stream=codec_type,codec_name,pix_fmt,width,height,r_frame_rate,sample_rate,channels",
    "-of", "json",
    file,
  ]);
  const data = JSON.parse(stdout);
  const streams = data.streams ?? [];
  return {
    streams,
    duration: Number(data.format?.duration),
    video: streams.find((s) => s.codec_type === "video"),
    audio: streams.find((s) => s.codec_type === "audio"),
  };
}

async function volume(file) {
  const { stderr } = await tool("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-map", "0:a:0", "-af", "volumedetect", "-f", "null", "-"]);
  const read = (key) => {
    const found = new RegExp(`${key}:\\s*(-?(?:inf|[0-9.]+))\\s*dB`).exec(stderr);
    if (!found) return null;
    return found[1].endsWith("inf") ? -Infinity : Number(found[1]);
  };
  return { mean: read("mean_volume"), max: read("max_volume") };
}

async function requireAudible(file, info) {
  if (!info.audio) throw new Failure("FAIL: no audio stream. An intro video must never be silent.");
  const levels = await volume(file);
  if (levels.max === null || levels.max <= SILENT_PEAK_DB) {
    throw new Failure(`FAIL: audio is silent (max_volume ${levels.max ?? "unreadable"} dB).`);
  }
  return levels;
}

async function check(argv) {
  const { positional } = parseArgs(argv, []);
  const file = inputFile(positional);
  const info = await probe(file);
  for (const s of info.streams) {
    const detail =
      s.codec_type === "video"
        ? `${s.width}x${s.height} ${s.r_frame_rate} fps ${s.pix_fmt ?? ""}`
        : s.codec_type === "audio"
          ? `${s.sample_rate} Hz ${s.channels} ch`
          : "";
    console.log(`stream  ${s.codec_type}  ${s.codec_name}  ${detail}`.trimEnd());
  }
  console.log(`duration  ${Number.isFinite(info.duration) ? info.duration.toFixed(2) : "unknown"} s`);
  if (!info.video) console.log("WARN: no video stream");
  const levels = await requireAudible(file, info);
  console.log(`mean_volume  ${levels.mean} dB`);
  console.log(`max_volume  ${levels.max} dB`);
  console.log("PASS: audible audio stream present");
}

async function poster(argv) {
  const { positional, options } = parseArgs(argv, ["--at", "--out"]);
  const file = inputFile(positional);
  const at = options.at ?? "00:00:06";
  if (!/^(?:(?:\d+:)?[0-5]?\d:[0-5]?\d|\d+)(?:\.\d+)?$/.test(at)) throw usage(`--at must be seconds or hh:mm:ss, got ${at}`);
  const out = path.resolve(options.out ?? path.join(path.dirname(file), `${path.parse(file).name}-poster.png`));
  if (path.extname(out).toLowerCase() !== ".png") throw usage("--out must end in .png");
  if (out === file) throw usage("--out must differ from the input");

  mkdirSync(path.dirname(out), { recursive: true });
  // ffmpeg exits 0 without writing when --at is past the end, so a stale poster must not count as success.
  const partial = `${out}.partial-${process.pid}.png`;
  try {
    await tool("ffmpeg", ["-v", "error", "-y", "-ss", at, "-i", file, "-frames:v", "1", "-q:v", "2", "-update", "1", partial]);
    if (!existsSync(partial)) throw new Failure(`No frame at ${at}; pick a time inside the video.`);
    renameSync(partial, out);
  } finally {
    rmSync(partial, { force: true });
  }
  console.log(`Poster written: ${out}`);
}

async function master(argv) {
  const { positional, options } = parseArgs(argv, ["--out", "--lufs"]);
  if (!options.out) throw usage("master needs --out <mp4>");
  const lufs = Number(options.lufs ?? -14);
  if (!(lufs >= -70 && lufs <= -5)) throw usage("--lufs must be from -70 to -5");
  const file = inputFile(positional);
  const out = path.resolve(options.out);
  if (out === file) throw usage("--out must differ from the input");

  const info = await probe(file);
  if (!info.video) throw new Failure("FAIL: input has no video stream.");
  await requireAudible(file, info);

  const target = `loudnorm=I=${lufs}:TP=-1.5:LRA=11`;
  const first = await tool("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-map", "0:a:0", "-af", `${target}:print_format=json`, "-f", "null", "-"]);
  const json = /\{[^{}]*"input_i"[^{}]*\}/.exec(first.stderr);
  if (!json) throw new Failure("Could not read the loudnorm measurement from ffmpeg.");
  const m = JSON.parse(json[0]);
  const measured = [m.input_i, m.input_tp, m.input_lra, m.input_thresh, m.target_offset].map(Number);
  if (!measured.every(Number.isFinite)) throw new Failure("FAIL: audio is too quiet to measure loudness.");
  const [i, tp, lra, thresh, offset] = measured;
  const filter = `${target}:measured_I=${i}:measured_TP=${tp}:measured_LRA=${lra}:measured_thresh=${thresh}:offset=${offset}:linear=true`;

  mkdirSync(path.dirname(out), { recursive: true });
  await tool("ffmpeg", [
    "-v", "error", "-y", "-i", file,
    "-map", "0:v:0", "-map", "0:a:0",
    "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18",
    "-af", filter,
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
    "-movflags", "+faststart",
    out,
  ]);
  console.log(`Mastered to ${lufs} LUFS (input ${i} LUFS): ${out}`);
}

function embedPath(value) {
  if (/^https?:\/\//i.test(value)) return value.replaceAll('"', "%22").replaceAll(" ", "%20");
  return encodeURI(value.replaceAll("\\", "/")).replaceAll("(", "%28").replaceAll(")", "%29").replaceAll("#", "%23");
}

function readmeEmbed(argv) {
  const { positional, options } = parseArgs(argv, ["--video", "--poster"]);
  if (positional.length || !options.video || !options.poster) throw usage("readme-embed needs --video <path> and --poster <path>");
  const video = embedPath(options.video);
  const image = embedPath(options.poster);
  console.log(`## Intro Video

[![Watch the intro video](${image})](${video})

<video src="${video}" poster="${image}" controls playsinline width="100%"></video>`);
}

const COMMANDS = { check, poster, master, "readme-embed": readmeEmbed };

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (process.argv.slice(2).some((a) => a === "-h" || a === "--help")) {
    console.log(HELP);
    return;
  }
  if (!Object.hasOwn(COMMANDS, command ?? "")) throw usage(command ? `Unknown command: ${command}` : "Missing command");
  await COMMANDS[command](rest);
}

main().catch((err) => {
  console.error(`intro_video.mjs: ${err.message}`);
  process.exit(err.code === 2 ? 2 : 1);
});
