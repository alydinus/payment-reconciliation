"""Synthetic AC-13 export checks. Run with python -m unittest discover -s scripts -p "*_test.py"."""
import getpass
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from export_sessions import clean


def meta(id_, parent=None):
    return {"type": "session_meta", "payload": {"id": id_, "parent_thread_id": parent}}


def event(type_, timestamp="2026-01-02T00:00:00Z", **payload):
    return {"type": "response_item", "timestamp": timestamp, "payload": {"type": type_, **payload}}


def message(role, text, **kwargs):
    return event("message", role=role, content=[{"type": "input_text", "text": text}], **kwargs)


class ExportTests(unittest.TestCase):
    def test_export_scope_and_redaction(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)

            def write(name, rows):
                (base / name).write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")

            write("root.jsonl", [
                meta("root"), message("user", "unrelated setup"),
                message("user", "Now read README.md password=secretvalue"),
                message("developer", "private instructions"),
                message("assistant", "hidden reasoning", channel="analysis"),
                event("reasoning", text="hidden"),
                event("custom_tool_call", name="exec", input="echo hello", call_id="raw-id"),
                event("custom_tool_call_output", output=[{"type": "text", "text": "result user@example.com"}], call_id="raw-id"),
            ])
            write("child.jsonl", [
                meta("child", "root"), message("user", "early", timestamp="2026-01-01T00:00:00Z"),
                event("agent_message", content=[{"type": "output_text", "text": "child reply"}]),
            ])
            command = [sys.executable, str(Path(__file__).with_name("export_sessions.py")),
                       "--root", str(base / "root.jsonl"), "--child", "implementer=" + str(base / "child.jsonl"),
                       "--output", str(base / "out")]
            subprocess.run(command, check=True)
            root = (base / "out/session-00.jsonl").read_text(encoding="utf-8")
            for excluded in ("unrelated setup", "secretvalue", "private instructions", "hidden", "user@example.com", "raw-id"):
                self.assertNotIn(excluded, root)
            self.assertEqual(root.count("call-1"), 2)
            self.assertIn("result", root)
            child = (base / "out/session-01.jsonl").read_text(encoding="utf-8")
            self.assertIn("child reply", child)
            self.assertNotIn("early", child)
            write("child.jsonl", [meta("unrelated", "other")])
            command[-1] = str(base / "rejected")
            self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)
            self.assertFalse((base / "rejected").exists())

    def test_masking(self):
        try:
            username = getpass.getuser()
        except (OSError, KeyError, ImportError):
            username = ""
        if username:
            self.assertNotIn(username.lower(), clean("user " + username).lower())
        self.assertNotIn("x" * 5000, clean("x" * 5000))
        self.assertNotIn("supersecret", clean("token=supersecret"))


if __name__ == "__main__":
    unittest.main()
