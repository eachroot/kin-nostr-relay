# Kinpage Integration & Migration

**English** | [简体中文](zh-CN/kinpage-migration.md)

## 1. Enabling in Kinpage

1. Enable the "Nostr Comments" plugin in Kinpage's Plugin Manager, then enable comments in site settings and enter the verified `wss://` URL.
2. For new sites, choose a stable HTTPS comment root URL. For existing sites switching relays, keep the original root URL and article IDs.
3. Republish the site, close Kinpage, and use two readers' NIP-07 signers on the public HTTPS article page to post a comment and a reply. Open the article in a new session to verify both appear in the same thread.
4. Reopen Kinpage to sync the inbox, approve and archive the comments, republish, and verify the static comments.

## 2. Replaying from a Trial Archive

SQLite data from the legacy Cloudflare Worker trial ([trial/](../trial/README.md)) does not migrate automatically. You can query the old trial by `#I` until `EOSE`, deduplicate by event ID, and verify signatures and parent-child links. Note that a site's `comments.json` only contains approved records and cannot recover unarchived comments; preserve the original URLs and signatures in migrated events.

For a public single-article trial archive that includes all parent comments, register the original `topic` on the target relay, verify the target URL and file ownership, and replay:

```bash
node tools/probe.mjs replay ws://127.0.0.1:7777/ "$topic" ./comments.json
```

Notes:
- The probe pre-verifies signatures, sends parents before replies, preserves original signatures/tags/IDs, and reads back the latest 200 events to verify (limited to 1–100 events per article).
- If interrupted by rate limits or timeouts, re-running later skips events already present on the relay.
- Replies missing their parent comment will block replay; include the public parent first. Never import files containing private data or unapproved drafts as public archives.

## 3. Cutover & Rollback

- Old snapshots will continue connecting to the legacy endpoint during cutover; keep the old endpoint alive for a grace period to catch incremental events and reconcile IDs.
- To roll back, restore the old configuration and snapshot while preserving any new events written to the new database. Expired temporary Workers cannot serve as live fallback nodes.
