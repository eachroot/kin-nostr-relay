// Isolated trial relay and static snapshot host. snapshot.mjs is generated
// from the test publication, not from a user's library.
import { DurableObject } from "cloudflare:workers";
import { schnorr } from "@noble/curves/secp256k1.js";
import { assets, topic, origin, expiresAt } from "./generated/snapshot.mjs";

const key = /^[0-9a-f]{64}$/;
const encoder = new TextEncoder();
const tag = (event, name) => event.tags.find((item) => item[0] === name)?.[1] || "";
const hex = (value) => Uint8Array.from(value.match(/../g), (byte) => Number.parseInt(byte, 16));
const send = (socket, frame) => socket.send(JSON.stringify(frame));
const timedOut = () => Date.now() >= expiresAt;

async function valid(event) {
  if (!event || event.kind !== 1111 || !key.test(event.id) || !key.test(event.pubkey) ||
      !/^[0-9a-f]{128}$/.test(event.sig) || !Number.isSafeInteger(event.created_at) ||
      event.created_at <= 0 || event.created_at > Date.now() / 1000 + 300 ||
      typeof event.content !== "string" || !event.content.trim() || encoder.encode(event.content).length > 8000 ||
      !Array.isArray(event.tags) || event.tags.length > 32 ||
      !event.tags.every((item) => Array.isArray(item) && item.length <= 6 && item.length > 0 &&
        item.every((value) => typeof value === "string" && encoder.encode(value).length <= 1024))) return false;
  if (tag(event, "I") !== topic || tag(event, "K") !== "web") return false;
  const parent = tag(event, "e");
  if (parent ? tag(event, "k") !== "1111" || !key.test(parent) || !key.test(tag(event, "p")) || tag(event, "i")
             : tag(event, "k") !== "web" || tag(event, "i") !== topic) return false;
  const serialized = JSON.stringify([0, event.pubkey, event.created_at, event.kind, event.tags, event.content]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(serialized)));
  if (Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("") !== event.id) return false;
  return schnorr.verify(hex(event.sig), hash, hex(event.pubkey));
}

export class TrialRelay extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS comments (id TEXT PRIMARY KEY, author TEXT NOT NULL, published INTEGER NOT NULL, event TEXT NOT NULL)");
  }

  async fetch(request) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response(null, { status: 426 });
    if (this.ctx.getWebSockets().length >= 24) return new Response("Trial capacity reached", { status: 429 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ count: 0, subscription: "" });
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  webSocketClose(socket) {
    socket.close();
  }

  async webSocketMessage(socket, message) {
    const state = socket.deserializeAttachment();
    if (timedOut() || typeof message !== "string" || message.length > 16000 || ++state.count > 64) {
      socket.close(1008, "Trial limit reached");
      return;
    }
    socket.serializeAttachment(state);
    let frame;
    try { frame = JSON.parse(message); } catch { return; }
    if (!Array.isArray(frame)) return;
    const [type, first, second] = frame;
    if (type === "REQ" && typeof first === "string" && first.length > 0 && first.length <= 64) {
      const filter = second && typeof second === "object" ? second : {};
      state.subscription = "";
      if (Array.isArray(filter.kinds) && filter.kinds.includes(1111) &&
          Array.isArray(filter["#I"]) && filter["#I"].includes(topic)) {
        state.subscription = first;
        const limit = Number.isInteger(filter.limit) ? Math.max(0, Math.min(100, filter.limit)) : 100;
        for (const row of this.sql.exec("SELECT event FROM comments ORDER BY published DESC, id LIMIT ?", limit)) {
          send(socket, ["EVENT", first, JSON.parse(row.event)]);
        }
      }
      socket.serializeAttachment(state);
      send(socket, ["EOSE", first]);
    } else if (type === "CLOSE" && state.subscription === first) {
      state.subscription = "";
      socket.serializeAttachment(state);
    } else if (type === "EVENT" && first && key.test(first.id)) {
      let verified = false;
      try { verified = await valid(first); } catch { /* rejected below */ }
      if (!verified) {
        send(socket, ["OK", first.id, false, "invalid: event signature or discussion"]);
        return;
      }
      if (this.sql.exec("SELECT id FROM comments WHERE id = ?", first.id).toArray().length) {
        send(socket, ["OK", first.id, true, "duplicate: already saved"]);
        return;
      }
      if (tag(first, "e") && !this.sql.exec("SELECT id FROM comments WHERE id = ? AND author = ?", tag(first, "e"), tag(first, "p")).toArray().length) {
        send(socket, ["OK", first.id, false, "invalid: unknown parent"]);
        return;
      }
      const count = this.sql.exec("SELECT COUNT(*) AS total, SUM(author = ?) AS author FROM comments", first.pubkey).one();
      if (count.total >= 100 || count.author >= 12) {
        send(socket, ["OK", first.id, false, "rate-limited: trial storage limit"]);
        return;
      }
      this.sql.exec("INSERT INTO comments (id, author, published, event) VALUES (?, ?, ?, ?)", first.id, first.pubkey, first.created_at, JSON.stringify(first));
      send(socket, ["OK", first.id, true, ""]);
      for (const peer of this.ctx.getWebSockets()) {
        const subscription = peer.deserializeAttachment()?.subscription;
        if (subscription && peer.readyState === 1) send(peer, ["EVENT", subscription, first]);
      }
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/relay") {
      if (timedOut()) return new Response("The test relay has expired", { status: 410 });
      const presentedOrigin = request.headers.get("Origin");
      if (presentedOrigin && presentedOrigin !== origin) return new Response("This is a single-site relay", { status: 403 });
      if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
        return env.RELAY.getByName(topic).fetch(request);
      }
      return Response.json({ name: "KinTalk Trial", supported_nips: [1, 11] }, {
        headers: { "Content-Type": "application/nostr+json" },
      });
    }
    if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
    const path = url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname;
    const asset = assets[path];
    if (!asset) return new Response("Not found", { status: 404 });
    const [contentType, encoded] = asset;
    const headers = new Headers({
      "Content-Type": contentType,
      "Content-Encoding": "gzip",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ${origin.replace("https:", "wss:")}; base-uri 'none'; frame-ancestors 'none'; object-src 'none'`,
    });
    return new Response(request.method === "HEAD" ? null : Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0)), {
      headers, encodeBody: "manual",
    });
  },
};
