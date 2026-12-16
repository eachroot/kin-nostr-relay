# Protocol Scope & Limitations

**English** | [简体中文](zh-CN/protocol.md)

KinTalk implements the [NIP-22](https://github.com/nostr-protocol/nips/blob/master/22.md) web comment subset used by KinTalk-kit and KinPage. It is designed for small, single-node deployments.

## 1. Event & Tag Validation

Enforced jointly by [deploy/strfry.conf](../deploy/strfry.conf) and [policy/main.go](../policy/main.go):

- **Event Kind & Content**: Accepts only `kind:1111` with non-whitespace plain-text content (`1` to `8000` bytes). At most `32` tags per event (`maxEventSize = 32768`, `maxTagValSize = 255`, `#I` index limit `255` bytes).
- **Root Comments**: Root tags `I` and `K` (`K=web`), with child tags `i` and `k` (`k=web` and `i == I`).
- **Replies**: Root tags `I` and `K` (`K=web`), with reply tags `e`, `k`, and `p` (`k=1111`).
- **Parent Lookup**: On replies, the policy invokes `/app/strfry scan` to fetch the committed parent by ID and verifies matching article (`I`) and parent author (`p`). Clients should wait for the parent's `OK` receipt before sending a reply.

## 2. Rate Limiting

- Enforces **12 events per pubkey** and **60 events per source IP** per **UTC calendar minute** entering the write policy.
- Counters are kept in process memory (capped at `20000` keys) and reset on restart.
- Each reply spawns a local `strfry scan` process; before scaling to high traffic, benchmark, tune rate limits, and establish anti-abuse and data retention policies.

## 3. Unsupported Features & Privacy

- **Not Supported**: Extra custom tags, deletion/retraction events, cross-relay sync, and automatic registration.
- **Public Visibility**: The relay is publicly readable. Hiding a comment in the site UI only changes static site rendering; Nostr signatures do not hide comment content.
