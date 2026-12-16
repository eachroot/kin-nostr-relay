import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { Script } from "node:vm";

const site = new URL("../site/", import.meta.url);
const origin = "https://kintalk.eachroot.org/";
const read = file => readFileSync(new URL(file, site), "utf8");

function filesUnder(dir = "") {
  return readdirSync(new URL(dir, site), { withFileTypes: true }).flatMap(entry => {
    const name = dir + entry.name;
    if (entry.isDirectory()) return filesUnder(name + "/");
    assert.ok(entry.isFile(), name);
    return name;
  });
}

test("the Pages artifact contains only public site files", () => {
  assert.deepEqual(filesUnder().sort(), [
    "assets/Inter-LICENSE.txt", "assets/InterVariable.woff2", "assets/eachroot.svg",
    "assets/icon.svg", "assets/kintalk.svg", "assets/landscape.svg", "assets/site.css", "assets/site.js",
    "apple-touch-icon.png", "favicon.ico", "index.html", "robots.txt", "share.png", "sitemap.xml", "zh/index.html",
  ].sort());
  new Script(read("assets/site.js"));
  assert.ok(read("robots.txt").includes(origin + "sitemap.xml"));
});

test("the standalone relay embeds the same symbol and small icon as the product site", () => {
  const relay = readFileSync(new URL("../deploy/index.html", import.meta.url), "utf8");
  const symbol = read("assets/kintalk.svg").match(/<path\b[^>]* d="([^"]+)"/)[1];
  const small = read("assets/icon.svg").match(/<path\b[^>]* d="([^"]+)"/)[1];
  const brand = relay.match(/<div class="brand">([\s\S]*?)<\/div>/)[1];
  const favicon = relay.match(/href="data:image\/svg\+xml,([^"]+)"/)[1];
  assert.ok(brand.includes(symbol));
  assert.ok(decodeURIComponent(favicon).includes(small));
});

for (const [lang, prefix] of [["en", ""], ["zh-CN", "zh/"]]) {
  test(lang + " header and browser icons use the KinTalk artwork", () => {
    const html = read(prefix + "index.html");
    const base = prefix ? "../" : "./";
    assert.ok(html.includes(`<img src="${base}assets/kintalk.svg" alt="KinTalk"`));
    assert.ok(html.includes(`rel="icon" href="${base}assets/icon.svg"`));
    assert.ok(html.includes(`rel="icon" href="${base}favicon.ico"`));
    assert.ok(html.includes(`rel="apple-touch-icon" href="${base}apple-touch-icon.png"`));
  });

  test(lang + " metadata, relative assets, navigation and primary action", () => {
    const html = read(prefix + "index.html");
    assert.ok(html.includes(`href="https://docs.eachroot.org/${prefix}kintalk/embed.html"`));
    assert.ok(!html.includes(String.fromCodePoint(0x2197)));
    assert.ok(!html.includes("M6 18 18 6M6 6h12v12"));
    assert.ok(html.includes('property="og:image" content="' + origin + 'share.png"'));
    assert.ok(html.includes(`<html lang="${lang}">`));
    assert.ok(html.includes(`rel="canonical" href="${origin + prefix}"`));
    assert.ok(read("sitemap.xml").includes(`<loc>${origin + prefix}</loc>`));
    assert.equal(html.match(/<h1>/g)?.length, 1);
    for (const host of ["eachroot.org", "kinpin.eachroot.org"]) {
      assert.ok(html.includes(`href="https://${host}/${prefix}"`), host);
    }
    const ids = [...html.matchAll(/<[^>]*? id="([^"]+)"/g)].map(m => m[1]);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ["guide", "how", "faq", "source", "copy", "language", "menu", "nav", "demo", "nostr-comments"]) {
      assert.ok(ids.includes(id), id);
    }
    for (const [, ref] of html.matchAll(/ (?:href|src)="([^"]+)"/g)) {
      if (ref.startsWith("#")) assert.ok(ids.includes(ref.slice(1)), ref);
      else if (!ref.startsWith("https://")) {
        const local = new URL(ref, "https://example.org/project/" + prefix);
        assert.ok(local.pathname.startsWith("/project/"), ref);
        const path = local.pathname.slice("/project/".length);
        assert.ok(filesUnder().includes(path.endsWith("/") || !path ? path + "index.html" : path), ref);
      }
    }
    assert.ok(html.includes(`id="language" href="${prefix ? "../" : "./zh/"}"`));
    assert.ok(html.includes('id="source">&lt;script src="https://cdn.eachroot.com/kintalk/v1/comments.js" defer&gt;&lt;/script&gt;</code>'));
    assert.doesNotMatch(html, /<script[^>]+src="https?:/);
    assert.ok(html.includes("https://github.com/eachroot/kintalk-kit"));
    assert.ok(html.includes(prefix ? "访客" : "guest"));
    assert.ok(html.includes("KinTalk-kit 1.1"));
  });
}

test("both languages use the same existing demo thread and relay", () => {
  const client = read("assets/site.js");
  assert.ok(client.includes("https://comments.ethna.me/69f57512-9393-41fe-b2a3-0546c4ca4f52/"));
  assert.ok(client.includes("wss://kintalk.eachroot.com/"));
  assert.ok(client.includes("https://cdn.eachroot.com/kintalk/v1/comments.js"));
});

test("the hosted kit recognizes the KinTalk article panel and uses the official relay", () => {
  const bundle = readFileSync(new URL("../deploy/v1/comments.js", import.meta.url), "utf8");
  assert.ok(bundle.includes("[data-kintalk-comments]"));
  assert.ok(bundle.includes("data-identity"));
  assert.ok(bundle.includes("kintalk-guest"));
  assert.ok(bundle.includes("NIP-07"));
  assert.ok(bundle.includes("wss://kintalk.eachroot.com/"));
});
