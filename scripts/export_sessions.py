"""Offline, allowlisted Codex and Claude Code session export. Review every output before sharing."""
import argparse
from collections import Counter
import getpass
import json
import re
from pathlib import Path

PROJECT = Path(__file__).resolve().parents[1]
ROLES = ("implementer", "quick-coder", "reviewer", "test-runner")
# Any slash style, including escaped backslashes and Git Bash drives such as /c/Users.
PROJECT_PATH = re.compile(
    (r"(?:[A-Z]:|/[a-z](?=/))?" if PROJECT.drive else "") + r"[\\/]+" + r"[\\/]+".join(map(re.escape, PROJECT.parts[1:])) + r"(?![\w-])",
    re.IGNORECASE)
SECRET_NAME = r"[\w-]{0,40}(?:password|passwd|пароль|secret|token|api[_-]?key|authorization|cookie|credential)[\w-]{0,40}"
WORD = re.compile(r"(?:[A-Z]{0,6}[a-z]{2,})+[A-Z]{0,3}|[A-Z]+|[a-z]|[a-z]?\d{1,4}[a-z]?|")
try:
    HOME_PROJECT = re.compile(r"(?:~|\$HOME|\$env:USERPROFILE)[\\/]+" + r"[\\/]+".join(map(re.escape, PROJECT.relative_to(Path.home()).parts)) + r"(?![\w-])", re.IGNORECASE)
except ValueError:
    HOME_PROJECT = PROJECT_PATH
private_terms = []


def mask_opaque(match):
    """Keep long file and test names, which consist of words. Random values do not."""
    readable = all(WORD.fullmatch(piece) for piece in re.split(r"[-_/+=]", match[0]))
    return match[0] if readable else "[redacted opaque value]"


def clean(text):
    # Bound work on unusually long unbroken tool output before other patterns.
    text = re.sub(r"\S+", lambda m: "[redacted long value]" if len(m[0]) >= 4096 else m[0], text)
    try:
        username = getpass.getuser()
    except (OSError, KeyError, ImportError):
        username = ""
    text = HOME_PROJECT.sub("[project]", PROJECT_PATH.sub("[project]", text))
    text = re.sub(r"-----BEGIN [^-]*PRIVATE KEY-----(?:[\s\S]*?-----END [^-]*PRIVATE KEY-----|[\w+/=\\\s]*)", "[redacted key]", text)
    text = re.sub(r"(?i)\b(?!https?://(?:localhost|127\.0\.0\.1)(?::\d+)?(?![\w.:@-]))[a-z][a-z0-9+.-]{1,20}://[^\s\"'<>]*[^\s\"'<>).,]", "[redacted URL]", text)
    text = re.sub(r"(?i)\b[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,200}\.[A-Z]{2,}\b", "[redacted email]", text)
    # A drive letter follows no other letter, except the one of an escaped line break or tab, unless a user folder follows.
    text = re.sub(r"(?i)(?:(?:(?<![A-Z])|(?<=\\[nrt])|(?=[A-Z]:[\\/]+Users[\\/]))[A-Z]:[\\/](?!/)|/(?:Users|home|tmp|private|var)/|(?:~|\$HOME|\$env:USERPROFILE)[\\/]+(?!\.claude|\.codex))[^\s\"'<>]+"
                  # Folder names with spaces, as long as a backslash follows.
                  r"(?:(?: [^\s\\/\"'<>:|]+){1,3}\\[^\s\"'<>]*)*", "[redacted path]", text)
    # Claude Code names its folders after paths.
    text = re.sub(r"\b[A-Za-z]--Users-[^\s\"'<>\\/]+", "[redacted path]", text)
    # A whole header, which can hold several values.
    text = re.sub(r"""(?i)(\b(?:authorization|(?:set-)?cookie)\\*["']?\s*:\s*\\*["']?)[^\r\n"'\\]+""", r"\1[redacted]", text)
    text = re.sub(r"(?i)(\b\w{0,40}session=)[^\s;\"'\\]+", r"\1[redacted]", text)
    text = re.sub(r"(?i)(--?password[ =]|\s(?:-u|--user) +[\w.-]+:|\b(?:password|пароль)\s+(?:is|—|-)\s+)[^\s\"']+", r"\1[redacted]", text)
    text = re.sub(r"\b(?:sk-|gh[pousr]_|github_pat_|xox[abp]-)[\w-]{6,}", "[redacted key]", text)
    text = re.sub(r"(?i)\b(?:bearer\s+)[A-Za-z0-9._~+/=-]+", "Bearer [redacted]", text)
    text = re.sub(r"""(?ix)(\b""" + SECRET_NAME + r"""\b(?!\\*["']?\s*(?::=|==?|:)\s*(?:true|false|null|None)(?![\w-]))\\*["']?\s*(?::=|==?|:)\s*)(\\*"(?:[^"\\]|\\(?!"))*\\*"|\\*'(?:[^'\\]|\\(?!'))*\\*'|[^\s,;}]+)""", r"\1[redacted]", text)
    text = re.sub(r"\b[A-Za-z0-9_+/=-]{32,}\b", mask_opaque, text)
    # Names come last, so that a path containing one is still recognized as a whole above.
    if username:
        text = re.sub(re.escape(username), "[redacted user]", text, flags=re.IGNORECASE)
    for term in private_terms:
        # A whole word, also right after an escaped line break.
        text = re.sub(r"(?:(?<![^\W\d_])|(?<=\\[nrt]))" + re.escape(term) + r"(?![^\W\d_])", "[redacted name]", text, flags=re.IGNORECASE)
    return text


def clean_value(value):
    """Mask inside a tool's structured input before it is serialized."""
    if isinstance(value, str):
        return clean(value)
    if isinstance(value, list):
        return [clean_value(item) for item in value]
    if isinstance(value, dict):
        return {clean(key): "[redacted]" if item is not None and re.fullmatch(SECRET_NAME, key, re.IGNORECASE) else clean_value(item)
                for key, item in value.items()}
    return value


def read(path):
    if path.name == ".env" or path.suffix.lower() != ".jsonl":
        raise ValueError("Input must be an explicitly selected JSONL file")
    with path.open(encoding="utf-8") as stream:
        records = []
        for number, line in enumerate(stream, 1):
            try:
                if line.strip():
                    records.append(json.loads(line))
            except json.JSONDecodeError as error:
                raise SystemExit(f"{path.name}, line {number}: not valid JSON. Copy a session that is still running again.") from error
        return records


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
    if kind == "response_item" and t == "message" and p.get("role") in ("user", "assistant") and p.get("channel") in (None, "final", "commentary") and not is_codex_context(p):
        chunks = [c["text"] for c in p.get("content", []) if isinstance(c, dict) and c.get("type") in ("input_text", "output_text") and isinstance(c.get("text"), str)]
        out = {"type": "message", "role": p["role"], "text": "\n".join(chunks)}
    elif kind == "response_item" and t == "agent_message":
        parts = p.get("content", [])
        out = {"type": "agent_message", "text": "\n".join("[encrypted by Codex]" if c.get("type") == "encrypted_content" else c["text"] for c in parts if isinstance(c, dict) and (c.get("type") == "encrypted_content" or c.get("type") in ("input_text", "output_text", "text") and isinstance(c.get("text"), str)))}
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
        return {"timestamp": record["timestamp"], **{k: clean(v) for k, v in out.items() if isinstance(v, str)}, "raw": str(out.get("text", ""))}
    return None


def claude_source(record, origin):
    """Who wrote a message that Claude Code stores under the user role."""
    if record.get("isCompactSummary"):
        return "summary"
    kind = (origin or {}).get("kind")
    if kind == "peer":
        return "agent"
    if kind == "coordinator":
        return "orchestrator"
    if kind == "human" and not record.get("hostSaysNotTyped"):
        return "human"
    if record.get("isSidechain") and not kind and not record.get("isMeta"):
        return "orchestrator"
    return "tool"


def claude_text(content, omitted):
    if isinstance(content, str):
        return content
    parts = []
    for block in content or []:
        if block.get("type") == "text":
            parts.append(block["text"])
        elif block.get("type") == "tool_reference":
            parts.append(f"[tool {block.get('tool_name', '')}]")
        else:
            omitted[block.get("type", "unknown")] += 1
            parts.append(f"[{block.get('type', 'unknown')} omitted]")
    return "\n".join(parts)


def claude_events(records):
    """Return masked events in file order and a count of what was left out."""
    events, omitted, calls = [], Counter(), {}

    def add(record, type_, raw, **fields):
        text = clean(raw) if isinstance(raw, str) else json.dumps(clean_value(raw), ensure_ascii=False)
        events.append({"timestamp": record.get("timestamp", ""), "type": type_, **fields, "text": text,
                       "raw": raw if isinstance(raw, str) else json.dumps(raw, ensure_ascii=False)})

    for record in records:
        kind = record.get("type")
        if kind == "attachment":
            attached = record.get("attachment", {})
            if attached.get("type") == "queued_command" and (attached.get("origin") or {}).get("kind") == "unclassified":
                # A subagent file starts with copies of prompts that the main session already holds.
                omitted["repeated prompts"] += 1
            elif attached.get("type") == "queued_command":
                add(record, "message", claude_text(attached.get("prompt"), omitted), role="user",
                    source=claude_source(attached, attached.get("origin")))
            continue
        if kind not in ("user", "assistant"):
            continue
        content = (record.get("message") or {}).get("content")
        texts = []
        for block in [{"type": "text", "text": content}] if isinstance(content, str) else content or []:
            t = block.get("type")
            if t == "tool_use":
                call = calls.setdefault(block["id"], f"call-{len(calls) + 1}")
                add(record, "tool_call", block.get("input"), name=block.get("name", ""), call=call)
            elif t == "tool_result":
                call = calls.setdefault(block["tool_use_id"], f"call-{len(calls) + 1}")
                output = claude_text(block.get("content"), omitted)
                if output.startswith("<persisted-output>"):
                    omitted["output beyond the preview"] += 1
                add(record, "tool_output", output, call=call,
                    **({"error": True} if block.get("is_error") else {}))
            elif t in ("thinking", "redacted_thinking"):
                omitted["reasoning"] += 1
            elif kind == "assistant" and t == "text":
                add(record, "message", block["text"], role="assistant", **({"error": True} if record.get("isApiErrorMessage") else {}))
            else:
                texts.append(block)
        if texts and record.get("isMeta") and not record.get("origin"):
            omitted["injected instructions"] += 1
        elif texts:
            add(record, "message", claude_text(texts, omitted), role=kind,
                **({"source": claude_source(record, record.get("origin"))} if kind == "user" else {}))
    return events, omitted


def claude_sessions(path):
    """Yield role, task, agent ID and exported events of a main session, then of its subagents in starting order."""
    records = read(path)
    if not any(r.get("sessionId") and r.get("type") in ("user", "assistant") for r in records):
        raise ValueError(f"{path.name} is not a Claude Code session")
    yield "orchestrator", "", "", *claude_events(records)
    agents = []
    for file in (path.with_suffix("") / "subagents").rglob("*.jsonl"):
        about = file.with_suffix(".meta.json")
        about = json.loads(about.read_text(encoding="utf-8")) if about.exists() else {}
        task = about.get("description", "")
        role = next((name for name in ROLES if task.startswith(name)), about.get("agentType", "unknown"))
        events, omitted = claude_events(read(file))
        agents.append((role, task, file.stem, events, omitted))
    yield from sorted(agents, key=lambda agent: agent[3][0]["timestamp"] if agent[3] else "")


def codex_omission(record):
    """Name what an unexported record is, if it is worth reporting."""
    p = record.get("payload", {})
    if record.get("type") != "response_item":
        return None
    if p.get("type") == "reasoning" or p.get("channel") == "analysis":
        return "reasoning"
    if p.get("type") == "message" and (p.get("role") == "developer" or is_codex_context(p)):
        return "injected instructions"
    return None


def is_codex_context(payload):
    """Codex stores its instruction files and environment under the user role."""
    first = next((c.get("text") or "" for c in payload.get("content") or [] if isinstance(c, dict)), "")
    return payload.get("role") == "user" and first.startswith(("# AGENTS.md instructions", "<environment_context>"))


def codex_task(records):
    """The name that the main session gave this agent, such as reviewer_r1."""
    source = next(r for r in records if r.get("type") == "session_meta")["payload"].get("source")
    spawn = source.get("subagent", {}).get("thread_spawn", {}) if isinstance(source, dict) else {}
    return (spawn.get("agent_path") or "").rpartition("/")[2]


def codex_sessions(args, parser):
    """Yield role, task, events and omissions of the selected main session and its children."""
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
    for n, (role, records) in enumerate(selected):
        records = records[start:] if n == 0 else [r for r in records if r.get("timestamp", "") >= start_time]
        calls = {}
        omitted = Counter(filter(None, map(codex_omission, records)))
        yield role, codex_task(selected[n][1]), [event for record in records if (event := public_event(record, calls))], omitted


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, help="Selected main Codex session JSONL")
    parser.add_argument("--child", action="append", default=[], metavar="ROLE=FILE", help="Explicit Codex child session")
    parser.add_argument("--start", default="Now read README.md", help="Main Codex user prompt marker")
    parser.add_argument("--claude", action="append", default=[], type=Path, metavar="FILE",
                        help="Main Claude Code session JSONL. Its subagents are included")
    parser.add_argument("--mask", action="append", default=[], metavar="TEXT", help="Another name or value to mask")
    parser.add_argument("--hide", action="append", default=[], type=re.compile, metavar="REGEX",
                        help="Hide the whole text of matching events, such as listings of personal files")
    parser.add_argument("--output", required=True, type=Path, help="New output directory")
    args = parser.parse_args()
    if not args.root and not args.claude or args.child and not args.root:
        parser.error("Select a Codex session with --root, a Claude Code session with --claude, or both")
    private_terms.extend(filter(None, args.mask))
    exports = []
    agent_files = {}

    def add(tool, main_index, role, task, events, omitted, agent=""):
        file = f"session-{len(exports):02d}.jsonl"
        for event in events:
            raw = event.pop("raw")
            if any(pattern.search(raw) or pattern.search(event.get("text", "")) for pattern in args.hide):
                event["text"] = "[personal content hidden]"
                omitted["personal content"] += 1
        exports.append((events, {
            "file": file, "tool": tool, "role": role, "task": clean(task),
            "main_session": f"session-{main_index:02d}.jsonl",
            **({"continues": agent_files[agent]} if agent in agent_files else {}),
            "started": events[0]["timestamp"] if events else "", "ended": events[-1]["timestamp"] if events else "",
            "events": dict(Counter(event["type"] for event in events)), "omitted": dict(sorted(omitted.items())),
            "review_required": True}))
        if agent:
            agent_files[agent] = file

    if args.root:
        for role, task, events, omitted in codex_sessions(args, parser):
            add("codex", 0, role, task, events, omitted)
    for path in args.claude:
        main_index = len(exports)
        for role, task, agent, events, omitted in claude_sessions(path):
            add("claude-code", main_index, role, task, events, omitted, agent)
    # Encode first, so a failure leaves no partial export. Cut-off emoji cannot be encoded.
    files = {entry["file"]: "".join(json.dumps(event, ensure_ascii=False) + "\n" for event in events).encode("utf-8", "replace")
             for events, entry in exports}
    args.output.mkdir(parents=True, exist_ok=False)
    for name, content in files.items():
        (args.output / name).write_bytes(content)
    manifest = [entry for _, entry in exports]
    (args.output / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
