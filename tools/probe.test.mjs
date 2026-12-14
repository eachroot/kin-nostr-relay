import assert from "node:assert/strict";
import test from "node:test";
import { readProbe, writeProbe, verify, replay } from "./probe.mjs";

const relay = "ws://127.0.0.1:7777/";
const topic = "https://example.org/0a401369-464f-4da2-883f-a6ef5c721476/";

// A local WebSocket double. Synchronous pushes deliberately race ahead of OK.
function fixture(options = {}) {
  const sockets = new Set();
  const saved = [];
  const writes = [];

  class Socket extends EventTarget {
    constructor() {
      super();
      sockets.add(this);
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }

    emit(...frame) {
      this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(frame) }));
    }

    send(text) {
      const [type, data, filter] = JSON.parse(text);
      if (type === "REQ") {
        assert.deepEqual(filter.kinds, [1111]);
        assert.equal(filter.limit, 200);
        this.sub = data;
        this.topic = filter["#I"][0];
        if (this.topic === topic || options.leak) {
          for (const item of saved) this.emit("EVENT", data, item);
        }
        this.emit("EOSE", data);
      } else if (type === "CLOSE") {
        assert.equal(this.sub, data);
        this.sub = null;
      } else {
        assert.equal(type, "EVENT");
        writes.push(data);
        try {
          verify(data, topic);
        } catch {
          this.emit("OK", data.id, options.acceptInvalid ?? false, options.reason ?? "invalid: rejected");
          return;
        }
        saved.push(data);
        for (const socket of sockets) {
          if (socket.sub && socket.topic === topic) socket.emit("EVENT", socket.sub, data);
        }
        this.emit("OK", options.wrongReceipt ? "wrong" : data.id, true, "");
      }
    }

    close() {
      sockets.delete(this);
      this.dispatchEvent(new Event("close"));
    }
  }
  return { saved, writes, Socket, sockets };
}

test("two distinct signatures, live delivery, exact tags and read-only replay", async () => {
  const { saved, writes, Socket, sockets } = fixture();
  const pair = await writeProbe(relay, topic, Socket);
  const [first, reply] = pair;
  assert.deepEqual(pair, saved);
  assert.notEqual(first.pubkey, reply.pubkey);
  assert.deepEqual(first.tags, [["I", topic], ["K", "web"], ["i", topic], ["k", "web"]]);
  assert.deepEqual(reply.tags, [
    ["I", topic], ["K", "web"], ["e", first.id, relay, first.pubkey], ["k", "1111"], ["p", first.pubkey],
  ]);
  assert.deepEqual(Object.keys(first).sort(), ["content", "created_at", "id", "kind", "pubkey", "sig", "tags"]);
  assert.equal(writes[2].kind, 1);
  assert.notEqual(writes[3].tags[0][1], topic);
  assert.throws(() => verify(writes[4], topic), /签名/);
  await readProbe(relay, JSON.parse(JSON.stringify(pair)), Socket);
  assert.equal(writes.length, 5);
  assert.equal(sockets.size, 0);
});

test("open relay probe uses a non-UUID negative control", async () => {
  const { Socket, writes } = fixture();
  await writeProbe(relay, topic, Socket, true);
  assert.match(writes[3].tags[0][1], /\/not-an-article\/$/);
});

test("replay verifies before posting, orders parents, deduplicates and resumes", async () => {
  const [first, reply] = await writeProbe(relay, topic, fixture().Socket);
  const { saved, Socket } = fixture();
  await assert.rejects(replay(relay, topic, [reply], Socket), /父评论/);
  await assert.rejects(replay(relay, topic, [first, { ...reply, content: "tampered" }], Socket), /签名/);
  assert.equal(saved.length, 0);
  assert.deepEqual(await replay(relay, topic, [reply, { ...first, notes: "private" }, reply], Socket), { sent: 2, verified: 2 });
  assert.deepEqual(saved, [first, reply]);
  assert.deepEqual(await replay(relay, topic, [first, reply], Socket), { sent: 0, verified: 2 });
});

test("read rejects tampered evidence, altered server data and missing history", async () => {
  const { saved, Socket } = fixture();
  const pair = await writeProbe(relay, topic, Socket);
  await assert.rejects(readProbe(relay, [pair[0], pair[0]], Socket), /回复关系/);
  await assert.rejects(readProbe(relay, [pair[0], { ...pair[1], content: "改写" }], Socket), /签名/);
  saved[1].sig = "0".repeat(128);
  await assert.rejects(readProbe(relay, pair, Socket), /签名/);
  saved.pop();
  await assert.rejects(readProbe(relay, pair, Socket), /缺少/);
});

test("a faulty relay cannot pass via lost scoping, a mismatched OK or an outage", async () => {
  for (const [options, expected] of [
    [{ leak: true }, /过滤/], [{ wrongReceipt: true }, /回执异常/],
    [{ acceptInvalid: true }, /回执异常/], [{ reason: "error: internal error" }, /回执异常/],
  ]) {
    const { Socket, sockets } = fixture(options);
    await assert.rejects(writeProbe(relay, topic, Socket), expected);
    assert.equal(sockets.size, 0);
  }
});

test("reject unsafe URLs and unindexable #I values before writing", async () => {
  const { Socket, writes } = fixture();
  await assert.rejects(writeProbe("ws://example.org/", topic, Socket), /中继地址/);
  await assert.rejects(writeProbe("wss://user@example.org/", topic, Socket), /中继地址/);
  await assert.rejects(writeProbe(relay, topic + "a".repeat(220) + "/", Socket), /255/);
  await assert.rejects(writeProbe(relay, topic + "?query=/", Socket), /HTTPS/);
  assert.equal(writes.length, 0);
});
