import { createHash, randomUUID } from "node:crypto";
import { on, once } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { schnorr } from "@noble/curves/secp256k1.js";

const hex = bytes => Buffer.from(bytes).toString("hex");
const other = () => `https://unregistered.invalid/${randomUUID()}/`;
const tag = (event, name) => event.tags.find(t => t[0] === name)?.[1];

function hash({ pubkey, created_at, kind, tags, content }) {
  const wire = JSON.stringify([0, pubkey, created_at, kind, tags, content]);
  return createHash("sha256").update(wire).digest();
}

function sign(topic, relay, parent, kind = 1111) {
  const { publicKey, secretKey } = schnorr.keygen();
  const tags = [["I", topic], ["K", "web"]];
  if (parent) tags.push(["e", parent.id, relay, parent.pubkey], ["k", "1111"], ["p", parent.pubkey]);
  else tags.push(["i", topic], ["k", "web"]);
  const event = {
    pubkey: hex(publicKey), created_at: Math.floor(Date.now() / 1000), kind, tags,
    content: parent ? "Kinpage 中继验收 · 回复" : "Kinpage 中继验收 · 留言",
  };
  const digest = hash(event);
  return { ...event, id: hex(digest), sig: hex(schnorr.sign(digest, secretKey)) };
}

export function verify(event, topic) {
  const digest = hash(event);
  if (event.kind !== 1111 || tag(event, "I") !== topic || tag(event, "K") !== "web") {
    throw new Error("收到其他文章或类型的事件，检查 #I 过滤");
  }
  if (event.id !== hex(digest) || !/^[a-f0-9]{64}$/.test(event.pubkey) || !/^[a-f0-9]{128}$/.test(event.sig) ||
      !schnorr.verify(Buffer.from(event.sig, "hex"), digest, Buffer.from(event.pubkey, "hex"))) {
    throw new Error("事件 ID 或签名无效");
  }
}

function checkTopic(topic) {
  const url = new URL(topic);
  if (url.protocol !== "https:" || url.username || url.password || /[?#]/.test(topic) ||
      !topic.endsWith("/") || Buffer.byteLength(topic) > 255) {
    throw new Error("请使用以 / 结尾、最多 255 字节的完整 HTTPS 文章标识");
  }
}

// A write uses two connections so the subscriber must see a real broadcast.
// Keep a queue for EVENTs arriving before the publisher receives its OK.
async function session(relay, Socket, work) {
  const url = new URL(relay);
  const local = url.protocol === "ws:" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname);
  if ((!local && url.protocol !== "wss:") || url.username || url.password || /[?#]/.test(relay)) {
    throw new Error("请使用 wss:// 或本机 ws:// 中继地址，且不要包含凭据、查询或片段");
  }
  const socket = new Socket(relay);
  const signal = AbortSignal.timeout(15000);
  const frames = on(socket, "message", { signal, close: ["close", "error"] });
  try {
    await Promise.race([
      once(socket, "open", { signal }),
      once(socket, "error", { signal }).then(() => { throw new Error("无法连接中继"); }),
    ]);
    await work({
      send: (...frame) => socket.send(JSON.stringify(frame)),
      async next() {
        const { value, done } = await frames.next();
        if (done) throw new Error("中继提前断开");
        const frame = JSON.parse(value[0].data);
        if (!Array.isArray(frame)) throw new Error("中继消息格式错误");
        if (["NOTICE", "CLOSED"].includes(frame[0])) throw new Error(String(frame.at(-1)));
        return frame;
      },
    });
  } catch (error) {
    if (signal.aborted) throw new Error("中继探测超时，请检查回执、EOSE 和实时推送");
    throw error;
  } finally {
    await frames.return();
    socket.close();
  }
}

async function subscribe(reader, id, topic) {
  reader.send("REQ", id, { kinds: [1111], "#I": [topic], limit: 200 });
  const ids = new Set();
  while (true) {
    const [type, sub, event] = await reader.next();
    if (sub !== id) continue;
    if (type === "EOSE") return ids;
    if (type === "EVENT") {
      verify(event, topic);
      ids.add(event.id);
    }
  }
}

async function publish(writer, event, label, accept) {
  writer.send("EVENT", event);
  const [type, id, ok, message] = await writer.next();
  if (type !== "OK" || id !== event.id || ok !== accept ||
      (!accept && !/^(?:blocked|invalid):/.test(message))) {
    throw new Error(`${label}回执异常，收到 ${type} ${ok} ${message ?? ""}`);
  }
}

export async function readProbe(relay, pair, Socket = WebSocket) {
  const [first, reply] = pair;
  const topic = tag(first, "I");
  checkTopic(topic);
  verify(first, topic);
  verify(reply, topic);
  if (pair.length !== 2 || tag(first, "k") !== "web" || tag(first, "i") !== topic ||
      tag(reply, "k") !== "1111" || tag(reply, "e") !== first.id ||
      tag(reply, "p") !== first.pubkey || first.pubkey === reply.pubkey) {
    throw new Error("验收记录的作者或回复关系无效");
  }
  await session(relay, Socket, async reader => {
    const history = await subscribe(reader, "history", topic);
    reader.send("CLOSE", "history");
    if (!pair.every(event => history.has(event.id))) throw new Error("#I 最近 200 条历史中缺少验收事件");
    const unrelated = await subscribe(reader, "isolation", other());
    reader.send("CLOSE", "isolation");
    if (unrelated.size) throw new Error("未登记的文章下查询到了评论");
  });
}

export async function writeProbe(relay, topic, Socket = WebSocket, allSites = false) {
  checkTopic(topic);
  const first = sign(topic);
  const pair = [first, sign(topic, relay, first)];
  await session(relay, Socket, async reader => {
    await subscribe(reader, "live", topic);
    await session(relay, Socket, async writer => {
      for (const event of pair) {
        await publish(writer, event, "正常评论", true);
        while (true) {
          const [type, id, received] = await reader.next();
          if (type !== "EVENT" || id !== "live") continue;
          verify(received, topic);
          if (received.id === event.id) break;
        }
      }
      reader.send("CLOSE", "live");
      await publish(writer, sign(topic, relay, null, 1), "非评论", false);
      if (allSites) {
        await publish(writer, sign(other() + "not-an-article/"), "无效文章标识", false);
      } else {
        await publish(writer, sign(other()), "未登记的文章", false);
      }
      await publish(writer, { ...sign(topic), sig: "0".repeat(128) }, "无效签名", false);
    });
  });
  await readProbe(relay, pair, Socket);
  return pair;
}

// Move a small, already public Kinpage archive through the normal write
// policy. Keep the exact original event, even the relay hint in the e tag.
export async function replay(relay, topic, events, Socket = WebSocket) {
  checkTopic(topic);
  if (!Array.isArray(events) || !events.length || events.length > 100) {
    throw new Error("试点迁移只接受单篇文章的 1 至 100 条公开签名事件");
  }
  const byID = new Map();
  for (const event of events) {
    verify(event, topic);
    const { kind, id, created_at, tags, pubkey, sig, content } = event;
    byID.set(id, { kind, id, created_at, tags, pubkey, sig, content });
  }
  const ordered = new Map();
  function visit(event) {
    if (ordered.has(event.id)) return;
    const parent = byID.get(tag(event, "e"));
    if (tag(event, "k") === "1111") {
      if (!parent || tag(event, "p") !== parent.pubkey) throw new Error("缺少父评论或父作者不匹配");
      visit(parent);
    } else if (tag(event, "k") !== "web" || tag(event, "i") !== topic) {
      throw new Error("文章根标签不匹配");
    }
    ordered.set(event.id, event);
  }
  for (const event of byID.values()) visit(event);
  async function history() {
    let ids;
    await session(relay, Socket, async reader => {
      ids = await subscribe(reader, "archive", topic);
      reader.send("CLOSE", "archive");
    });
    return ids;
  }
  const saved = await history();
  const pending = [...ordered.values()].filter(event => !saved.has(event.id));
  if (pending.length) {
    await session(relay, Socket, async writer => {
      for (const event of pending) await publish(writer, event, "迁移 " + event.id, true);
    });
    const restored = await history();
    for (const id of ordered.keys()) if (!restored.has(id)) throw new Error("新节点未返回原事件 " + id);
  }
  return { sent: pending.length, verified: ordered.size };
}

async function main(args) {
  const [mode, relay, topicOrFile, file] = args;
  if ((mode === "write" || mode === "write-open") && args.length === 4) {
    if (existsSync(file)) throw new Error("验收记录已存在，请换用新文件名");
    const pair = await writeProbe(relay, topicOrFile, WebSocket, mode === "write-open");
    writeFileSync(file, JSON.stringify(pair, null, 2) + "\n", { flag: "wx" });
    console.log("通过留言、回复、实时推送、策略拒绝、签名、#I 历史与隔离验证。记录已保存", file);
  } else if (mode === "replay" && args.length === 4) {
    console.log(await replay(relay, topicOrFile, JSON.parse(readFileSync(file, "utf8"))));
  } else if (mode === "read" && args.length === 3) {
    await readProbe(relay, JSON.parse(readFileSync(topicOrFile, "utf8")));
    console.log("只读复验通过。已确认原始留言和回复、签名与 #I 隔离。");
  } else {
    throw new Error("node tools/probe.mjs write|write-open <relay> <topic> <new.json>\nnode tools/probe.mjs read <relay> <saved.json>\nnode tools/probe.mjs replay <relay> <topic> <comments.json>");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
