"""Synthetic AC-13 export checks. Run with python -m unittest discover -s scripts -p "*_test.py"."""
import getpass
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

from export_sessions import PROJECT, clean, clean_value


def meta(id_, parent=None):
    return {"type": "session_meta", "payload": {"id": id_, "parent_thread_id": parent}}


def event(type_, timestamp="2026-01-02T00:00:00Z", **payload):
    return {"type": "response_item", "timestamp": timestamp, "payload": {"type": type_, **payload}}


def message(role, text, **kwargs):
    return event("message", role=role, content=[{"type": "input_text", "text": text}], **kwargs)


def claude(type_, content, **fields):
    return {"type": type_, "sessionId": "main", "timestamp": "2026-01-02T00:00:00Z", "message": {"content": content}, **fields}


SCRIPT = Path(__file__).with_name("export_sessions.py")
HUMAN = {"origin": {"kind": "human"}}


class ExportTests(unittest.TestCase):
    def export_claude(self, base, rows, agents=()):
        main = base / "main.jsonl"
        main.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")
        for name, description, agent_rows in agents:
            folder = base / "main/subagents"
            folder.mkdir(parents=True, exist_ok=True)
            (folder / f"agent-{name}.jsonl").write_text("".join(json.dumps(row) + "\n" for row in agent_rows), encoding="utf-8")
            (folder / f"agent-{name}.meta.json").write_text(json.dumps({"agentType": "general-purpose", "description": description}), encoding="utf-8")
        result = subprocess.run([sys.executable, str(SCRIPT), "--claude", str(main), "--mask", "Jane Roe", "--hide", "open tabs?:", "--output", str(base / "out")],
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        manifest = json.loads((base / "out/manifest.json").read_text(encoding="utf-8"))
        return manifest, [[json.loads(line) for line in (base / "out" / item["file"]).read_text(encoding="utf-8").splitlines()]
                          for item in manifest]

    def test_claude_session_with_subagents(self):
        """AC-13: requests, replies, calls and results in order, and a role for every file."""
        with tempfile.TemporaryDirectory() as directory:
            manifest, files = self.export_claude(Path(directory), [
                {"type": "mode", "sessionId": "main"},
                claude("user", "build it, says Jane Roe", **HUMAN),
                claude("assistant", [{"type": "thinking", "thinking": "inner thought"}, {"type": "text", "text": "on it"},
                                     {"type": "tool_use", "id": "raw-1", "name": "Bash", "input": {"command": "ls", "env": {"password": "hunter2", "pin_token": 987654, "secrets": ["hunter3"], "tokens": None}}},
                                     {"type": "tool_use", "id": "raw-2", "name": "Read", "input": {}}]),
                claude("user", [{"type": "tool_result", "tool_use_id": "raw-2", "content": [{"type": "text", "text": "two"}, {"type": "image", "source": {}}, {"type": "tool_reference", "tool_name": "Grep"}]}]),
                claude("user", [{"type": "tool_result", "tool_use_id": "raw-1", "content": "open tab: a film", "is_error": True}]),
                claude("user", "injected skill", isMeta=True),
                claude("user", "agent report", isMeta=True, origin={"kind": "peer"}),
                claude("user", "earlier work", isCompactSummary=True),
                claude("user", "reminder", hostSaysNotTyped=True, **HUMAN),
                {"type": "attachment", "timestamp": "2026-01-02T00:00:00Z",
                 "attachment": {"type": "queued_command", "prompt": "also this", "origin": {"kind": "human"}}},
                {"type": "attachment", "timestamp": "2026-01-02T00:00:00Z", "attachment": {"type": "instructions", "text": "private"}},
            ], [
                ("b", "a_reviewer? no", [claude("user", "third", isSidechain=True, timestamp="2026-01-02T03:00:00Z")]),
                ("a", "reviewer_r1 risks Jane Roe", [
                    # Newer versions start a subagent with copies of the user's earlier prompts.
                    {"type": "attachment", "timestamp": "2026-01-01T00:00:00Z",
                     "attachment": {"type": "queued_command", "prompt": "copy", "origin": {"kind": "unclassified"}}},
                    claude("user", "review", isSidechain=True, timestamp="2026-01-02T02:00:00Z"),
                    claude("user", "one more thing", isMeta=True, isSidechain=True, origin={"kind": "coordinator"}),
                    claude("assistant", [{"type": "text", "text": "limit reached"}], isApiErrorMessage=True),
                    claude("user", [{"type": "tool_result", "tool_use_id": "x", "content": "<persisted-output>\nstart"}])]),
                ("c", "Look around", [claude("user", "look", isSidechain=True, timestamp="2026-01-02T01:00:00Z")]),
            ])
        self.assertEqual([(e["type"], e.get("source") or e.get("role") or e.get("call")) for e in files[0]], [
            ("message", "human"), ("message", "assistant"), ("tool_call", "call-1"), ("tool_call", "call-2"),
            ("tool_output", "call-2"), ("tool_output", "call-1"), ("message", "agent"), ("message", "summary"),
            ("message", "tool"), ("message", "human")])
        self.assertEqual(files[0][4]["text"], "two\n[image omitted]\n[tool Grep]")
        self.assertTrue(files[0][5]["error"])
        self.assertEqual(files[0][5]["text"], "[personal content hidden]")
        self.assertIn('"command": "ls"', files[0][2]["text"])
        text = json.dumps(files)
        for excluded in ("Jane Roe", "hunter2", "hunter3", "987654", "inner thought", "a film", "injected skill", "private", "raw-1"):
            self.assertNotIn(excluded, text)
        self.assertEqual([(m["tool"], m["role"], m["task"], m["main_session"]) for m in manifest], [
            ("claude-code", "orchestrator", "", "session-00.jsonl"),
            ("claude-code", "general-purpose", "Look around", "session-00.jsonl"),
            ("claude-code", "reviewer", "reviewer_r1 risks [redacted name]", "session-00.jsonl"),
            ("claude-code", "general-purpose", "a_reviewer? no", "session-00.jsonl")])
        self.assertEqual([e.get("source") or e.get("error") for e in files[2]], ["orchestrator", "orchestrator", True, None])
        self.assertEqual(manifest[2]["started"], "2026-01-02T02:00:00Z")
        self.assertEqual(manifest[2]["omitted"], {"output beyond the preview": 1, "repeated prompts": 1})
        self.assertEqual(files[1][0]["source"], "orchestrator")
        self.assertEqual(manifest[0]["events"], {"message": 6, "tool_call": 2, "tool_output": 2})
        self.assertEqual(manifest[0]["omitted"], {"image": 1, "injected instructions": 1, "personal content": 1, "reasoning": 1})

    def test_hide_matches_original_and_masked_text(self):
        with tempfile.TemporaryDirectory() as directory:
            main = Path(directory, "main.jsonl")
            main.write_text(json.dumps(claude("user", "/home/someone/films and a title")) + "\n", encoding="utf-8")
            for n, pattern in enumerate(("/home/someone", r"\[redacted path\] and")):
                subprocess.run([sys.executable, str(SCRIPT), "--claude", str(main), "--hide", pattern, "--output", f"{directory}/{n}"], check=True)
                self.assertNotIn("title", Path(directory, f"{n}/session-00.jsonl").read_text(encoding="utf-8"))

    def test_claude_links_a_resumed_agent(self):
        with tempfile.TemporaryDirectory() as directory:
            command = [sys.executable, str(SCRIPT), "--output", directory + "/out"]
            for name in ("one", "two"):
                folder = Path(directory, name, "subagents")
                folder.mkdir(parents=True)
                for file in (Path(directory, name + ".jsonl"), folder / "agent-1.jsonl"):
                    file.write_text(json.dumps(claude("user", "go")) + "\n", encoding="utf-8")
                command += ["--claude", str(Path(directory, name + ".jsonl"))]
            subprocess.run(command, check=True)
            manifest = json.loads(Path(directory, "out/manifest.json").read_text(encoding="utf-8"))
            self.assertEqual([m.get("continues") for m in manifest], [None, None, None, "session-01.jsonl"])

    def test_claude_rejects_other_formats(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            (base / "codex.jsonl").write_text(json.dumps(meta("root")) + "\n", encoding="utf-8")
            for arguments in (["--claude", str(base / "codex.jsonl")], []):
                command = [sys.executable, str(SCRIPT), *arguments, "--output", str(base / "out")]
                self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)
                self.assertFalse((base / "out").exists())

    def test_masking_of_other_forms(self):
        for text in ('{\\"password\\":\\"hunter2 x\\"}', "Authorization: Basic aHVudGVyMg==", "Cookie: a=1; shop_session=hunter2",
                     "curl -b shop_session=hunter2", "PGPASSWD=hunter2", "psql --password hunter2", "curl -u admin:hunter2 x",
                     "redis://:hunter2@db/0", "sk-ant-hunter2", "the password is hunter2", 'password:="hunter2"', 'password=="hunter2"', "token=null-hunter2", "-IC:\\Users\\bob\\hunter2", "пароль: hunter2",
                     "-----BEGIN PRIVATE KEY-----\nhunter2", "~/OneDrive/hunter2.txt"):
            self.assertNotRegex(clean(text), "hunter2|aHVudGVyMg", text)
        self.assertEqual(clean("Bearer abc.def"), "Bearer [redacted]")
        for text in ("persist-credentials: false", "token == null", "Build:\\nmvn verify\\nnpm test", "forward:/index.html"):
            self.assertEqual(clean(text), text)
        self.assertEqual(clean("dbdata:/var/lib/data \\nC:\\Users\\x\\y"), "dbdata:[redacted path] \\n[redacted path]")
        self.assertEqual(clean("[x](https://a.example/c), end"), "[x]([redacted URL]), end")
        self.assertEqual(clean_value({"a@example.com": 1}), {"[redacted email]": 1})
        for text in ("password-" * 400, "a." * 2000):
            started = time.monotonic()
            clean(text)
            self.assertLess(time.monotonic() - started, 1)

    def test_reports_a_damaged_line(self):
        with tempfile.TemporaryDirectory() as directory:
            main = Path(directory, "main.jsonl")
            command = [sys.executable, str(SCRIPT), "--claude", str(main), "--output", directory + "/out"]
            main.write_text(json.dumps(claude("user", "go")) + '\n{"type": "us', encoding="utf-8")
            result = subprocess.run(command, capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("main.jsonl, line 2", result.stderr)
            self.assertFalse(Path(directory, "out").exists())
            main.write_text(json.dumps(claude("user", "cut \ud83d emoji")) + "\n" + json.dumps({**claude("user", ""), "message": None}), encoding="utf-8")
            subprocess.run(command, check=True)
            self.assertIn("emoji", Path(directory, "out/session-00.jsonl").read_text(encoding="utf-8"))

    def test_readable_paths(self):
        project = Path(__file__).resolve().parents[1]
        java = "shop/src/main/java/reconciliation/shop/Wallets.java"
        for root in (str(project), project.as_posix(), str(project).replace("\\", "\\\\")):
            self.assertEqual(clean(f"cat {root}/{java} now"), f"cat [project]/{java} now")
        self.assertEqual(clean("specs/001-payment-reconciliation/tasks.md"), "specs/001-payment-reconciliation/tasks.md")
        if Path.home() in PROJECT.parents:
            self.assertEqual(clean(f"cd ~/{PROJECT.relative_to(Path.home()).as_posix()}/shop"), "cd [project]/shop")
        for name in ("a/shop/src/main/java/reconciliation/shop/ShopApplication.java", "acceptance/src/test/java/reconciliation/acceptance/RulesIT.java", "frontend/shared/src/localization/i18n.test.ts"):
            self.assertEqual(clean(name), name)
        self.assertEqual(clean("http://localhost:8080/demo"), "http://localhost:8080/demo")
        for secret in ("https://example.com/x", "http://localhost@example.com/x", "/home/someone/file", "C:\\Users\\someone\\file",
                       "3f2a" * 12, "aGVsbG8gd29ybGQ/aGVsbG8gd29ybGQ/Zm9v", "qXzRtLpWvKjHgFdSaMnBcVyUiOePqLsD"):
            self.assertNotIn(secret, clean("x " + secret + " y"))

    def test_export_scope_and_redaction(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)

            def write(name, rows):
                (base / name).write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")

            write("root.jsonl", [
                meta("root"), message("user", "unrelated setup"),
                message("user", "Now read README.md password=secretvalue"),
                message("developer", "private instructions"),
                message("user", "# AGENTS.md instructions for x"), message("user", "<environment_context>zone</environment_context>"),
                message("assistant", "hidden reasoning", channel="analysis"),
                event("reasoning", text="hidden"),
                event("custom_tool_call", name="exec", input="echo hello", call_id="raw-id"),
                event("custom_tool_call_output", output=[{"type": "text", "text": "result user@example.com"}], call_id="raw-id"),
            ])
            write("child.jsonl", [
                {"type": "session_meta", "payload": {"id": "child", "source": {"subagent": {"thread_spawn": {
                    "parent_thread_id": "root", "agent_path": "/root/implementer_t01"}}}}},
                message("user", "early", timestamp="2026-01-01T00:00:00Z"),
                event("agent_message", content=[{"type": "output_text", "text": "child reply"}, {"type": "encrypted_content", "encrypted_content": "x"}]),
            ])
            command = [sys.executable, str(SCRIPT), "--root", str(base / "root.jsonl"), "--child", "implementer=" + str(base / "child.jsonl"),
                       "--output", str(base / "out")]
            subprocess.run(command, check=True)
            root = (base / "out/session-00.jsonl").read_text(encoding="utf-8")
            for excluded in ("unrelated setup", "secretvalue", "private instructions", "AGENTS.md", "zone", "hidden", "user@example.com", "raw-id"):
                self.assertNotIn(excluded, root)
            self.assertEqual(root.count("call-1"), 2)
            self.assertIn("result", root)
            child = (base / "out/session-01.jsonl").read_text(encoding="utf-8")
            self.assertIn("child reply\\n[encrypted by Codex]", child)
            self.assertNotIn("early", child)
            manifest = json.loads((base / "out/manifest.json").read_text(encoding="utf-8"))
            self.assertEqual([(m["tool"], m["role"], m["task"]) for m in manifest],
                             [("codex", "orchestrator", ""), ("codex", "implementer", "implementer_t01")])
            self.assertEqual(manifest[0]["omitted"], {"injected instructions": 3, "reasoning": 2})
            subprocess.run([*command[:-1], str(base / "all"), "--start", ""], check=True)
            self.assertIn("unrelated setup", (base / "all/session-00.jsonl").read_text(encoding="utf-8"))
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
            for text in ("user " + username, "\\n" + username + "_1"):
                self.assertNotIn(username.lower(), clean(text).lower())
            for folder in (f"C:\\Users\\{username}\\My Notes\\diary.txt", f"C--Users-{username}-diary"):
                self.assertNotIn("diary", clean(folder))
                self.assertEqual(clean(folder + " end").split()[-1], "end")
        with patch("export_sessions.private_terms", ["Ort"]):
            self.assertEqual(clean("port ORT \\nOrt-x import"), "port [redacted name] \\n[redacted name]-x import")
        self.assertNotIn("x" * 5000, clean("x" * 5000))
        self.assertNotIn("supersecret", clean("token=supersecret"))


if __name__ == "__main__":
    unittest.main()
