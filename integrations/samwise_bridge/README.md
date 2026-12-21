# Pocket Samwise Bridge drop-in

Prepared for the existing private Samwise MCP Bridge (staging contract `0.4.3`).
No Windows install or restart was performed. No new public port was opened.

## Tools

| Tool | Mode | Approval | What it does |
| --- | --- | --- | --- |
| `pocket_status` | read-only | no | Lists explicitly paired Pocket Ultra tabs and reports `ready`, `playing`, `stopped` or `blocked` (browser audio permission). With multiple tabs, pass `tab_id`; it never guesses. |
| `pocket_speak` | write | yes (`requires_approval`) | Speaks literal `text` on one `tab_id` using the tab's current voice and the existing Portable TTS route. Never calls a chat model. `request_id` makes retries idempotent. |
| `pocket_stop` | write | yes (`requires_approval`) | Cancels `request_id` on one `tab_id`, including queued audio, current audio playback and still-generating TTS. Omitting `request_id` stops that tab's active request. Other tabs, microphone and camera are untouched. |

Schemas reject extra properties, so a URL, token, identity, voice override or
microphone option cannot be passed through tool arguments.

## Pocket Ultra preview setup (Station, `:7476`)

Set a private bridge token on the preview service:

```bash
KPC_SAMWISE_BRIDGE_TOKEN="$(cat /tmp/kpc-ultra-preview/samwise_bridge_token)"
```

The preview service already runs with that token from
`/tmp/kpc-ultra-preview/samwise_bridge_token` (mode 600). Bridge control endpoints
fail closed (`503`) when no token is set and reject a wrong token (`401`).
Do not expose this token in chat, logs or commits.

Open `https://10.0.0.202:7476/`, click **Enable Samwise**, and keep that tab open.
The tab is listed only after that explicit click, which also unlocks browser audio.
**Disconnect Samwise** (or closing the tab) removes the pairing. The tab expires
after 12 seconds without a heartbeat.

Preview TLS certificate: `/tmp/kpc-preview-certs` now has a CA with proper
`keyCertSign`/`cRLSign` Key Usage and a leaf for `10.0.0.202`, `127.0.0.1`,
`localhost`, `eric-UbuntuStation`; CA cert file is
`/tmp/kpc-preview-certs/father-fox-lan-ca.crt`. The Bridge verifies TLS; do not
disable certificate checks.

## Apply to the Bridge (later, on a copy first)

```bash
python3 integrations/samwise_bridge/apply_to_bridge.py /path/to/bridge-source-copy
```

This copies `pocket_samwise.py` (adapter) and `tools_pocket_samwise.py` into the
Bridge source and wires the schemas, tool specs and adapter registration. It is
idempotent and refuses the known staging tree by default. The isolated test
copies the staging tree to `/tmp`, applies the drop-in, and runs the real Bridge
runtime with an approval flow.

Bridge environment (Windows or Station copy):

```bash
POCKET_SAMWISE_URL=https://10.0.0.202:7476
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

For example, with the Bridge CLI/store: set the three permission rows on the
client used by the ChatGPT connector. Each write call creates a single-use
approval ticket bound to the exact canonical arguments; approve it in the
existing approvals UI/CLI (`samwise-bridge approvals approve <id>`) or via the
connector's grant flow.

## What is needed for the real ChatGPT-to-Pocket test

1. During an approved Windows deployment window: apply the drop-in to a copy,
   run the Bridge tests, copy to the live Bridge source, and restart the Bridge.
   None of that was done in this milestone.
2. Set the Bridge env vars above and install/trust the preview CA (or a proper
   Fleet CA-signed preview cert) on Windows.
3. Add the three grants for the ChatGPT connector's Bridge client.
4. In Station's browser, open the preview tab, click **Enable Samwise**, and
   confirm `pocket_status` lists it as `ready`.
5. Ask Samwise to call `pocket_speak` with a line and unique `request_id`,
   approve the ticket, then call `pocket_stop` with that `request_id` to stop.
   Retry with the same `request_id` to confirm no second playback.

Playback states come from browser audio events (`AudioContext`/`BufferSource`)
reported by the paired tab. They show that the browser started or stopped the
audio, not that a human heard the physical speaker. The reverse conversation
path (Pocket mic -> ChatGPT) is not built here.
