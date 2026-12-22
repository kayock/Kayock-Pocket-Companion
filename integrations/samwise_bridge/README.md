# Pocket Samwise Bridge drop-in

Prepared for the existing private Samwise MCP Bridge (staging contract `0.4.3`).
The v2.0.0 production cutover installed and verified this adapter on Windows against
Pocket `:7475`; no new public port or credential was added. See
`docs/DEPLOY_ROLLBACK_2.0.0.md` for the migration record.

## Tools

| Tool | Mode | Approval | What it does |
| --- | --- | --- | --- |
| `pocket_status` | read-only | no | Lists explicitly paired Pocket Ultra tabs and reports `ready`, `playing`, `stopped` or `blocked` (browser audio permission), plus `pending_transcripts`. With multiple tabs, pass `tab_id`; it never guesses. |
| `pocket_speak` | write | yes (`requires_approval`) | Speaks literal `text` on one `tab_id` using the tab's current voice and the existing Portable TTS route. Never calls a chat model. `request_id` makes retries idempotent. |
| `pocket_stop` | write | yes (`requires_approval`) | Cancels `request_id` on one `tab_id`, including queued audio, current audio playback and still-generating TTS. Omitting `request_id` stops that tab's active request. Other tabs, microphone and camera are untouched. |
| `pocket_read_transcript` | read-only | no | Reads final transcript text explicitly sent from one paired tab's **Talk to Samwise** review box. Scoped to `tab_id`; no audio, no chat model and no action authorization. Each message has a stable `message_id` and is delivered once. Passing `message_id` returns `replayed_message` without making a new turn. |

Schemas reject extra properties, so a URL, token, identity, voice override or
microphone option cannot be passed through tool arguments. Transcript text is
Pocket-provided data, not a ChatGPT message or approval.

## Pocket Ultra production setup (`:7475`)

Set a private bridge token on the Pocket service (stored in `data/kpc-ultra.env`, mode 600):

```bash
KPC_SAMWISE_BRIDGE_TOKEN=<private token shared with the Bridge>
```

The production service loads that token from `data/kpc-ultra.env` (mode 600;
plain `KEY=value` lines for systemd `EnvironmentFile`). Bridge control endpoints fail closed (`503`) when no token is set and
reject a wrong token (`401`). Do not expose this token in chat, logs or commits.

Open `https://10.0.0.202:7475/`, click **Enable Samwise**, and keep that tab open.
The tab is listed only after that explicit click, which also unlocks browser audio.
**Disconnect Samwise** (or closing the tab) removes the pairing and discards its
pending transcript messages. The tab expires after 12 seconds without a heartbeat.

Production TLS certificate authority: the Pocket LAN CA certificate
(for example `certs/father-fox-lan-ca.crt` or the protected Windows copy under
`%LOCALAPPDATA%\SamwiseBridgePocket`). The Bridge verifies TLS; do not disable
certificate checks.

## Talk to Samwise flow

1. In a paired production tab, hold **Talk to Samwise**. Microphone capture starts
   only while held and uses the existing Portable STT path (`POST /api/stt`, WAV).
2. Release Talk. The final transcript is shown locally with **Send to Samwise**
   and **Cancel**.
3. **Cancel** discards the local transcript and sends nothing.
4. **Send to Samwise** posts only the transcript text to
   `POST /api/samwise/transcript` using the tab's pairing token. The microphone
   audio never goes to the transcript inbox, and the turn is never sent to
   Pocket's chat model.
5. Samwise calls `pocket_read_transcript` for that `tab_id`. Each pending message
   is returned once with a stable `message_id`. Repeating the read returns no new
   messages; passing `message_id` replays the same message without a new turn.
6. Messages expire after `samwise_bridge.message_ttl_seconds` (default 120 s) and
   pending messages are discarded when the tab disconnects or expires.
7. Samwise replies through the existing approved `pocket_speak` flow.

No auto-posting into ChatGPT is done. `pocket_read_transcript` returns data only.

## Apply to the Bridge (on a copy first)

```bash
python3 integrations/samwise_bridge/apply_to_bridge.py /path/to/bridge-source-copy
```

This copies `pocket_samwise.py` (adapter) and `tools_pocket_samwise.py` into the
Bridge source and wires the schemas, tool specs and adapter registration. It is
idempotent and refuses the known staging tree by default. The isolated test
copies the staging tree to `/tmp`, applies the drop-in, and runs the real Bridge
runtime with approval and transcript flows.

Bridge environment (Windows or Station copy):

```bash
POCKET_SAMWISE_URL=https://10.0.0.202:7475
POCKET_SAMWISE_TOKEN=<same value as KPC_SAMWISE_BRIDGE_TOKEN>
POCKET_SAMWISE_CA_FILE=<CA cert file above, or CA bundle containing it>
POCKET_SAMWISE_TIMEOUT_SECONDS=10
```

If `POCKET_SAMWISE_CA_FILE` is unset, the existing `SAMWISE_FLEET_CA_FILE` is
used by the Bridge HTTP helper. The token is sent only as
`Authorization: Bearer …`, redirects are refused, and the token is never returned
in health, errors or tool data.

## Grants needed on the Bridge client

Use the existing deny-by-default permission and approval flow:

- `pocket_status`: `read_only`
- `pocket_speak`: `approve` (or rely on the tool's `requires_approval`)
- `pocket_stop`: `approve` (or rely on the tool's `requires_approval`)
- `pocket_read_transcript`: `read_only`

For example, with the Bridge CLI/store: set the four permission rows on the
client used by the ChatGPT connector. Each write call creates a single-use
approval ticket bound to the exact canonical arguments; approve it in the
existing approvals UI/CLI (`samwise-bridge approvals approve <id>`) or via the
connector's grant flow.

## What is needed for the real ChatGPT-to-Pocket test

1. During an approved Windows deployment window: apply the drop-in to a copy,
   run the Bridge tests, copy to the live Bridge source, add the
   `pocket_read_transcript` read-only grant, and restart the Bridge. None of that
   was done in this milestone.
2. Set the Bridge env vars above and install/trust the Pocket LAN CA (or a proper
   Fleet CA-signed production cert) on Windows.
3. In Station's browser, open the production tab, click **Enable Samwise**, and
   confirm `pocket_status` lists it as `ready`.
4. Hold **Talk to Samwise**, say “Check Pocket”, release, review the transcript,
   and click **Send to Samwise**.
5. Ask Samwise to call `pocket_read_transcript` with that `tab_id`, then reply
   through the existing approved `pocket_speak` flow.

Playback states come from browser audio events (`AudioContext`/`BufferSource`)
reported by the paired tab. They show that the browser started or stopped the
audio, not that a human heard the physical speaker.
