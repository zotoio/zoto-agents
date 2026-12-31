#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const pluginDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(pluginDir, "../..");
const siteOut = join(repoRoot, "site/D20-games/index.html");

function esc(s) { return s.replace(/&/g,"&amp;").replace(/</g,"&lt;"); }

const readme = join(pluginDir, "README.upstream.md");
if (!existsSync(readme)) { console.error("missing README.upstream.md"); process.exit(1); }
let md = readFileSync(readme, "utf8");
const cut = md.indexOf("\n---\n\n# D20-games");
if (cut > 0) md = md.slice(0, cut);
const body = md.split("\n").map((l) => l.trim() ? "<p>" + esc(l) + "</p>" : "").join("\n");
let commit = JSON.parse(readFileSync(join(pluginDir, "upstream.json"), "utf8")).commit;
mkdirSync(join(repoRoot, "site/D20-games"), { recursive: true });
const html = "<!DOCTYPE html><html><head><title>D20-games</title><link rel=stylesheet href=../css/style.css></head><body class=container><p><a href=../index.html>Home</a></p><h1>D20-games</h1><p>D20 @ " + commit + "</p>" + body + "</body></html>";
writeFileSync(siteOut, html);
console.log("wrote", siteOut);
