"""Exercise the Release shell steps against a temporary remote. Run with Python 3 and PyYAML."""

import os
from pathlib import Path
import subprocess
import tempfile
import unittest

import yaml


jobs = yaml.safe_load((Path(__file__).parents[1] / "workflows/release.yml").read_text())["jobs"]
prepare = next(step["run"] for step in jobs["prepare"]["steps"] if step.get("id") == "propose")
publish = jobs["bump"]["steps"][-1]["run"]


class ReleasePR(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.repo = Path(temp.name)
        self.env = {
            "PATH": f"{self.repo}:{os.environ['PATH']}",
            "HOME": str(self.repo),
            "GIT_ALLOW_PROTOCOL": "file",
            "GITHUB_OUTPUT": str(self.repo / "outputs"),
            "GITHUB_STEP_SUMMARY": str(self.repo / "summary"),
            "GITHUB_SERVER_URL": "https://github.com",
            "GITHUB_REPOSITORY": "example/app",
            "GITHUB_REPOSITORY_OWNER": "example",
            "GITHUB_RUN_ID": "17",
            "GITHUB_RUN_ATTEMPT": "1",
            "DESKTOP": "1.2.3",
            "DAEMON": "2.3.4",
            "NOTES": "First line\nSecond line",
        }
        self.git("init", "-q", "-b", "main")
        self.git("config", "user.name", "Tester")
        self.git("config", "user.email", "test@example.org")
        self.git("init", "-q", "--bare", "remote.git")
        self.git("remote", "add", "origin", "remote.git")
        self.commit("initial")
        self.git("push", "-q", "origin", "main")
        self.git("switch", "--detach")
        (self.repo / "version").write_text("release")
        # Stand in for the GitHub API. A failed test must never call a live API.
        gh = self.repo / "gh"
        gh.write_text('#!/bin/bash\ncat pr-result\n')
        gh.chmod(0o755)

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.repo, env=self.env,
                                       text=True, stderr=subprocess.STDOUT).strip()

    def commit(self, version):
        (self.repo / "version").write_text(version)
        self.git("add", "version")
        self.git("commit", "-qm", version)

    def step(self, script, success=True):
        result = subprocess.run(["bash", "-ec", script], cwd=self.repo, env=self.env,
                                text=True, capture_output=True, timeout=10)
        self.assertEqual(result.returncode == 0, success, result.stdout + result.stderr)

    def propose(self):
        self.step(prepare)
        outputs = dict(line.split("=", 1) for line in (self.repo / "outputs").read_text().splitlines())
        self.env.update(BRANCH=outputs["branch"], EXPECTED_HEAD=outputs["head"],
                        EXPECTED_TREE=outputs["tree"])
        self.assertIn("compare/main...release-17-1?expand=1", (self.repo / "summary").read_text())
        self.assertEqual(self.git("rev-parse", "main"), self.git("rev-parse", "origin/main"))
        self.assertEqual(self.git("rev-parse", "origin/release-17-1"), outputs["head"])
        self.assertEqual(self.git("ls-remote", "--tags", "origin"), "")

    def merge(self, squash=False, changed=False):
        self.git("switch", "main")
        if changed:
            (self.repo / "other").write_text("unreviewed change")
            self.git("add", "other")
            self.git("commit", "-qm", "another change")
        self.git("merge", "--squash" if squash else "--no-ff", "--no-commit", "origin/release-17-1")
        self.git("commit", "-qm", "merge version PR")
        self.git("push", "-q", "origin", "main")
        head = self.env["EXPECTED_HEAD"]
        commit = self.git("rev-parse", "HEAD")
        (self.repo / "pr-result").write_text(f"{head}\t{commit}\n")
        self.git("switch", "--detach", "main~")
        return commit

    def test_tags_only_the_reviewed_merge(self):
        self.propose()
        merged = self.merge()
        self.step(publish)
        self.assertEqual(self.git("rev-parse", "origin/main"), merged)
        for tag in ("desktop-v1.2.3", "daemon-v2.3.4"):
            self.assertEqual(self.git("ls-remote", "origin", f"refs/tags/{tag}^{{}}").split()[0], merged)

    def test_daemon_only_squash(self):
        self.env["DESKTOP"] = ""
        self.propose()
        merged = self.merge(squash=True)
        self.step(publish)
        self.assertEqual(self.git("tag"), "daemon-v2.3.4")
        self.assertEqual(self.git("rev-parse", "daemon-v2.3.4^{}"), merged)

    def test_desktop_only_keeps_release_notes(self):
        self.env["DAEMON"] = ""
        self.propose()
        self.merge()
        self.step(publish)
        self.assertEqual(self.git("tag"), "desktop-v1.2.3")
        self.assertEqual(self.git("tag", "-l", "--format=%(contents)"), self.env["NOTES"])

    def test_stale_base_never_opens_a_release_branch(self):
        self.commit("different base")
        self.step(prepare, success=False)
        self.assertEqual(self.git("ls-remote", "origin", "refs/heads/release-*"), "")

    def test_changed_tree_never_publishes(self):
        self.propose()
        self.merge(changed=True)
        self.step(publish, success=False)
        self.assertEqual(self.git("ls-remote", "--tags", "origin"), "")

    def test_changed_pr_head_never_publishes(self):
        self.propose()
        self.merge()
        self.env["EXPECTED_HEAD"] = "0" * 40
        self.step(publish, success=False)
        self.assertEqual(self.git("ls-remote", "--tags", "origin"), "")


if __name__ == "__main__":
    unittest.main()
