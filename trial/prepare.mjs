// Package only a trusted, synthetic Kinpage trial export. Its verify.js runs
// in both the browser and the Worker, so never use untrusted site files.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { gzipSync } from "node:zlib";

const [site, deadline] = process.argv.slice(2);
const expiresAt = Date.parse(deadline);
const remaining = expiresAt - Date.now();
if (!site || !(remaining > 0 && remaining <= 72 * 3600_000)) {
  throw new Error("Usage: node prepare.mjs SITE EXPIRY_ISO (next 72 hours)");
}

const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const articles = readdirSync(site, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && idPattern.test(entry.name));
if (articles.length !== 1) throw new Error("Expected one trial article");
const id = articles[0].name;
const page = readFileSync(join(site, id, "index.html"), "utf8");
const config = page.match(/<script type="application\/json" data-comment-config>([^<]+)<\/script>/);
if (!config || !page.includes("This is a synthetic article published by Kinpage")) {
  throw new Error("Expected Kinpage TestNostrTrialSnapshot output");
}
const { topic, relay } = JSON.parse(config[1]);
const { origin, host, protocol } = new URL(topic);
if (protocol !== "https:" || topic !== origin + "/" + id.toLowerCase() + "/" ||
    relay !== "wss://" + host + "/relay") {
  throw new Error("Expected a single HTTPS trial origin and its WSS /relay");
}

const plugin = "kinpage-plugins/nostr-comments/";
const types = {
  ".html": "text/html", ".css": "text/css", ".js": "text/javascript",
  ".json": "application/json", ".txt": "text/plain", ".xml": "application/rss+xml",
};
const assets = {};
const verify = readFileSync(join(site, plugin, "verify.js"));
for (const file of [
  "index.html", "archive.html", "tags.html", "rss.xml", "robots.txt",
  "assets/base.css", "assets/style.css", id + "/index.html", id + "/comments.json",
  plugin + "comments.js", plugin + "comments.css", plugin + "verify.js",
  plugin + "LICENSE-noble-curves.txt", plugin + "LICENSE-noble-hashes.txt",
]) {
  const data = file === plugin + "verify.js" ? verify : readFileSync(join(site, file));
  assets["/" + file] = [types[extname(file)] + "; charset=UTF-8", gzipSync(data).toString("base64")];
}
for (const alias of [id.toLowerCase(), "field-note"]) {
  assets["/" + alias + "/index.html"] = assets["/" + id + "/index.html"];
}

const out = new URL("./generated/", import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL("verify.js", out), verify);
writeFileSync(new URL("snapshot.mjs", out),
  "export const { assets, topic, origin, expiresAt } = " +
  JSON.stringify({ assets, topic, origin, expiresAt }) + ";\n");
console.log({ id, topic, relay, expiresAt: new Date(expiresAt).toISOString() });
