"""Offline, allowlisted Codex session export. Review every output before sharing."""
import argparse
import getpass
import json
import re
from pathlib import Path


def clean(text):
    # Bound work on unusually long unbroken tool output before other patterns.
    text = re.sub(r"\S+", lambda m: "[redacted long value]" if len(m[0]) >= 4096 else m[0], text)
    try:
        username = getpass.getuser()
    except (OSError, KeyError, ImportError):
        username = ""
    if username:
        text = re.sub(r"(?<![\w])" + re.escape(username) + r"(?![\w])", "[redacted user]", text, flags=re.IGNORECASE)
    text = re.sub(r"-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----", "[redacted key]", text)
    text = re.sub(r"(?i)\b(?:postgres(?:ql)?|https?)://[^\s\"'<>]+", "[redacted URL]", text)
    text = re.sub(r"(?i)\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", "[redacted email]", text)
    text = re.sub(r"(?i)(?:[A-Z]:[\\/]|/(?:Users|home|tmp|private|var)/)[^\s\"'<>]+", "[redacted path]", text)
    text = re.sub(r"(?i)\b(?:bearer\s+)[A-Za-z0-9._~+/=-]+", "Bearer [redacted]", text)
    text = re.sub(r"""(?ix)(\b[\w-]*(?:password|secret|token|api[_-]?key|authorization|cookie|credential)[\w-]*\b["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;}]+)""", r"\1[redacted]", text)
    text = re.sub(r"\b[A-Za-z0-9_+/=-]{32,}\b", "[redacted opaque value]", text)
    return text


def read(path):
    if path.name == ".env" or path.suffix.lower() != ".jsonl":
        raise ValueError("Input must be an explicitly selected JSONL file")
    with path.open(encoding="utf-8") as stream:
        return [json.loads(line) for line in stream if line.strip()]


def metadata(records):
    for record in records:
        if record.get("type") == "session_meta":
            p = record.get("payload", {})
            return p.get("id"), p.get("parent_thread_id") or (p.get("source", {}).get("subagent", {}).get("thread_spawn", {}).get("parent_thread_id") if isinstance(p.get("source"), dict) else None)
    raise ValueError("Missing session metadata")


def public_event(record, calls=None):
    p = record.get("payload", {})
    kind = record.get("type")
    t = p.get("type")
    out = None
    if kind == "response_item" and t == "message" and p.get("role") in ("user", "assistant") and p.get("channel") in (None, "final", "commentary"):
        chunks = [c["text"] for c in p.get("content", []) if isinstance(c, dict) and c.get("type") in ("input_text", "output_text") and isinstance(c.get("text"), str)]
        out = {"type": "message", "role": p["role"], "text": "\n".join(chunks)}
    elif kind == "response_item" and t == "agent_message":
        parts = p.get("content", [])
        out = {"type": "agent_message", "text": "\n".join(c["text"] for c in parts if isinstance(c, dict) and c.get("type") in ("input_text", "output_text", "text") and isinstance(c.get("text"), str))}
    elif kind == "event_msg" and t == "agent_message" and isinstance(p.get("message"), str):
        out = {"type": "agent_message", "text": p["message"]}
    elif kind == "response_item" and t in ("function_call", "custom_tool_call"):
        out = {"type": "tool_call", "name": p.get("name", ""), "text": p.get("arguments", p.get("input", ""))}
    elif kind == "response_item" and t in ("function_call_output", "custom_tool_call_output"):
        out = {"type": "tool_output", "text": p.get("output", "")}
    if out and out["type"] in ("tool_call", "tool_output") and calls is not None:
        call_id = p.get("call_id")
        if isinstance(call_id, str):
            if call_id not in calls:
                calls[call_id] = f"call-{len(calls) + 1}"
            out["call"] = calls[call_id]
        if isinstance(out.get("text"), list):
            out["text"] = "\n".join(c["text"] for c in out["text"] if isinstance(c, dict) and c.get("type") in ("text", "input_text", "output_text") and isinstance(c.get("text"), str))
    if out and isinstance(record.get("timestamp"), str):
        return {"timestamp": record["timestamp"], **{k: clean(v) for k, v in out.items() if isinstance(v, str)}}
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path, help="Selected main session JSONL")
    parser.add_argument("--child", action="append", default=[], metavar="ROLE=FILE", help="Explicit child session")
    parser.add_argument("--output", required=True, type=Path, help="New output directory")
    parser.add_argument("--start", default="Now read README.md", help="Main user prompt marker")
    args = parser.parse_args()
    selected = [("orchestrator", read(args.root))]
    for item in args.child:
        role, sep, path = item.partition("=")
        if not sep or not re.fullmatch(r"[a-zA-Z0-9_-]+", role):
            parser.error("Use --child ROLE=FILE with a simple role name")
        selected.append((role, read(Path(path))))
    ids = [metadata(records) for _, records in selected]
    if not ids[0][0] or len({i for i, _ in ids}) != len(ids):
        parser.error("Missing or duplicate session ID")
    related = {ids[0][0]}
    while True:
        more = {i for i, parent in ids if parent in related and i}
        if more <= related:
            break
        related |= more
    if any(i not in related for i, _ in ids):
        parser.error("A selected child is unrelated to the root")
    root_records = selected[0][1]
    start = next((n for n, r in enumerate(root_records) if (e := public_event(r)) and e.get("role") == "user" and args.start in e.get("text", "")), None)
    if start is None:
        parser.error("Start marker not found in root user messages")
    start_time = root_records[start].get("timestamp", "")
    args.output.mkdir(parents=True, exist_ok=False)
    manifest = []
    for n, (role, records) in enumerate(selected):
        filename = f"session-{n:02d}.jsonl"
        events = records[start:] if n == 0 else records
        if n:
            events = [r for r in events if r.get("timestamp", "") >= start_time]
        with (args.output / filename).open("w", encoding="utf-8") as stream:
            calls = {}
            for record in events:
                if event := public_event(record, calls):
                    stream.write(json.dumps(event, ensure_ascii=False) + "\n")
        manifest.append({"file": filename, "role": role, "review_required": True})
    (args.output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
