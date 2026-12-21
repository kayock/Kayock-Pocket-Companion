"""Pocket Samwise MCP tools: Status, Speak, Stop.

These are drop-in additions for the Samwise MCP Bridge staging contract
(0.4.3). Tool names are exact and stable:
  pocket_status  read-only
  pocket_speak   write, requires approval
  pocket_stop    write, requires approval

Schemas reject additional properties so no URL, token, identity, voice or
microphone option can be smuggled through tool arguments.
"""

from __future__ import annotations

from typing import Any, Awaitable, Callable, cast

from ..adapters.pocket_samwise import PocketSamwiseAdapter
from .spec import ToolContext, ToolOutput, ToolSpec

Handler = Callable[[ToolContext, dict[str, Any]], Awaitable[ToolOutput]]

REQUEST_ID_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$"

POCKET_SCHEMAS: dict[str, dict[str, Any]] = {
    "pocket_status": {
        "type": "object",
        "properties": {
            "tab_id": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "description": "Optional paired tab_id to select. Omit when exactly one tab is paired.",
            }
        },
        "required": [],
        "additionalProperties": False,
    },
    "pocket_speak": {
        "type": "object",
        "properties": {
            "tab_id": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "description": "Paired Pocket tab_id returned by pocket_status.",
            },
            "text": {
                "type": "string",
                "minLength": 1,
                "maxLength": 2000,
                "description": "Literal line to speak on that tab with its current voice. Never sent to a chat model.",
            },
            "request_id": {
                "type": "string",
                "pattern": REQUEST_ID_PATTERN,
                "description": "Unique request ID. Retrying with the same ID does not play the line twice.",
            },
        },
        "required": ["tab_id", "text", "request_id"],
        "additionalProperties": False,
    },
    "pocket_stop": {
        "type": "object",
        "properties": {
            "tab_id": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80,
                "description": "Paired Pocket tab_id to stop on (other tabs are not affected).",
            },
            "request_id": {
                "type": "string",
                "pattern": REQUEST_ID_PATTERN,
                "description": "Request ID to cancel, including queued or still-generating audio. Omit to stop the tab's active request.",
            },
        },
        "required": ["tab_id"],
        "additionalProperties": False,
    },
}

BROWSER_EVENT_NOTE = (
    "Playback states come from browser audio events (AudioContext/BufferSource) reported by the paired tab. "
    "They show the browser played or stopped the audio, not that a human heard the physical speaker."
)


def _adapter(ctx: ToolContext) -> PocketSamwiseAdapter:
    return cast(PocketSamwiseAdapter, ctx.runtime.adapters.require("pocket_samwise"))


async def pocket_status(ctx: ToolContext, args: dict[str, Any]) -> ToolOutput:
    data = await _adapter(ctx).status(tab_id=args.get("tab_id"))
    out = {**data, "simulated": False, "browser_playback_note": BROWSER_EVENT_NOTE}
    return ToolOutput(
        data=out,
        audit_details={
            "tab_count": data.get("tab_count"),
            "selected_tab_id": data.get("selected_tab_id"),
            "state": data.get("state"),
        },
    )


async def pocket_speak(ctx: ToolContext, args: dict[str, Any]) -> ToolOutput:
    tab_id = str(args["tab_id"])
    text = str(args["text"])
    request_id = str(args["request_id"])
    data = await _adapter(ctx).speak(tab_id=tab_id, text=text, request_id=request_id)
    out = {**data, "simulated": False, "browser_playback_note": BROWSER_EVENT_NOTE}
    return ToolOutput(
        data=out,
        audit_details={
            "tab_id": tab_id,
            "request_id": request_id,
            "characters": len(text),
            "duplicate": bool(data.get("duplicate")),
            "status": data.get("status"),
        },
    )


async def pocket_stop(ctx: ToolContext, args: dict[str, Any]) -> ToolOutput:
    tab_id = str(args["tab_id"])
    request_id = args.get("request_id")
    rid = str(request_id) if isinstance(request_id, str) and request_id.strip() else None
    data = await _adapter(ctx).stop(tab_id=tab_id, request_id=rid)
    out = {**data, "simulated": False, "browser_playback_note": BROWSER_EVENT_NOTE}
    return ToolOutput(
        data=out,
        audit_details={
            "tab_id": tab_id,
            "request_id": data.get("request_id"),
            "cancelled": bool(data.get("cancelled")),
            "status": data.get("status"),
        },
    )


HANDLERS: dict[str, Handler] = {
    "pocket_status": pocket_status,
    "pocket_speak": pocket_speak,
    "pocket_stop": pocket_stop,
}


def tool_specs() -> list[ToolSpec]:
    common = {
        "category": "pocket",
        "simulated": False,
        "version": "0.4.3",
        "adapter": "pocket_samwise",
    }
    return [
        ToolSpec(
            name="pocket_status",
            title="Pocket Samwise status",
            description=(
                "List explicitly paired Pocket Ultra browser tabs and report whether the selected tab is "
                "ready, playing, stopped or blocked by browser audio permissions. Read-only; no audio is played. "
                "Use this before pocket_speak to choose a tab_id."
            ),
            input_schema=POCKET_SCHEMAS["pocket_status"],
            handler=pocket_status,
            read_only=True,
            requires_approval=False,
            timeout_seconds=10.0,
            rate_limit_per_minute=60,
            tags=("pocket", "samwise", "read", "live"),
            **common,
        ),
        ToolSpec(
            name="pocket_speak",
            title="Pocket Samwise speak",
            description=(
                "Speak literal text on one explicitly paired Pocket Ultra tab using that tab's current voice "
                "and the existing Portable TTS route. The text is spoken directly and is never sent to a chat "
                "model. A unique request_id prevents a retry from playing the line twice. Requires approval."
            ),
            input_schema=POCKET_SCHEMAS["pocket_speak"],
            handler=pocket_speak,
            read_only=False,
            requires_approval=True,
            timeout_seconds=15.0,
            rate_limit_per_minute=30,
            tags=("pocket", "samwise", "write", "speech", "live"),
            **common,
        ),
        ToolSpec(
            name="pocket_stop",
            title="Pocket Samwise stop",
            description=(
                "Cancel one pocket_speak request on the selected paired Pocket tab, including audio still "
                "queued or being generated. Other tabs are not affected and no microphone or camera is used. "
                "Requires approval."
            ),
            input_schema=POCKET_SCHEMAS["pocket_stop"],
            handler=pocket_stop,
            read_only=False,
            requires_approval=True,
            timeout_seconds=15.0,
            rate_limit_per_minute=30,
            tags=("pocket", "samwise", "write", "speech", "live"),
            **common,
        ),
    ]
