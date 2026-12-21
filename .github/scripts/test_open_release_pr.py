"""Run with python3 -m unittest discover -s .github/scripts."""

import unittest
from unittest.mock import patch

import open_release_pr as release


class OpenReleasePR(unittest.TestCase):
    def setUp(self):
        self.run = {
            "path": ".github/workflows/release.yml", "event": "workflow_dispatch",
            "status": "in_progress", "conclusion": None, "run_attempt": 2,
            "head_branch": "main", "head_sha": "tested", "repository": {"full_name": "example/app"},
            "html_url": "https://github.com/example/app/actions/runs/17",
        }
        self.jobs = [{"name": "Prepare version PR", "conclusion": "success", "run_attempt": 1}]
        self.responses = {
            "actions/runs/17": self.run,
            "actions/runs/17/jobs?per_page=100": {"jobs": self.jobs},
            "pulls?state=all&base=main&head=example:release-17-1": [],
            "git/ref/heads/main": {"object": {"sha": "tested"}},
            "commits/release-17-1": {
                "parents": [{"sha": "tested"}],
                "commit": {"message": "Release desktop 1.2.3 and daemon 2.3.4"},
                "files": [{"filename": "apps/desktop/package.json", "status": "modified"}],
            },
        }
        self.enterContext(patch.object(release, "api", side_effect=self.responses.__getitem__))
        self.create = self.enterContext(patch.object(release.subprocess, "run"))

    def test_waits_for_prepared_branch_and_uses_its_attempt(self):
        self.jobs[0]["conclusion"] = None
        with patch.object(release.time, "sleep", side_effect=lambda _: self.jobs[0].update(conclusion="success")):
            release.open_pr(17)
        self.create.assert_called_once()
        command = self.create.call_args.args[0]
        self.assertEqual(command[:9], ["gh", "pr", "create", "--repo", "example/app",
                                       "--base", "main", "--head", "release-17-1"])
        self.assertIn(self.run["html_url"], command[-1])

    def test_timed_out_run_can_recover_on_unchanged_main(self):
        self.run.update(status="completed", conclusion="failure")
        release.open_pr(17)
        self.assertIn("re-run failed jobs", self.create.call_args.args[0][-1])

    def test_timed_out_run_must_restart_if_main_moved(self):
        self.run.update(status="completed", conclusion="failure")
        self.responses["git/ref/heads/main"]["object"]["sha"] = "newer"
        with self.assertRaisesRegex(SystemExit, "fresh Release"):
            release.open_pr(17)
        self.create.assert_not_called()

    def test_does_not_duplicate_or_reopen_a_pr(self):
        for state in ("open", "closed"):
            self.responses["pulls?state=all&base=main&head=example:release-17-1"] = [
                {"state": state, "merged_at": None, "html_url": "https://github.com/example/app/pull/1"}
            ]
            with patch("builtins.print") as output:
                release.open_pr(17)
            output.assert_called_once_with(state, "https://github.com/example/app/pull/1")
        self.create.assert_not_called()

    def test_failure_before_preparation_never_opens_a_pr(self):
        self.run.update(status="completed", conclusion="failure")
        self.jobs.clear()
        with self.assertRaisesRegex(SystemExit, "before preparing"):
            release.open_pr(17)
        self.create.assert_not_called()

    def test_rejects_modified_branch(self):
        commit = self.responses["commits/release-17-1"]
        commit["parents"][0]["sha"] = "other"
        with self.assertRaisesRegex(SystemExit, "tested commit"):
            release.open_pr(17)
        commit["parents"][0]["sha"] = "tested"
        commit["files"].append({"filename": "app.ts", "status": "modified"})
        with self.assertRaisesRegex(SystemExit, "Unexpected"):
            release.open_pr(17)
        self.create.assert_not_called()

    def test_rejects_unrelated_workflow(self):
        self.run["path"] = ".github/workflows/ci.yml"
        with self.assertRaisesRegex(SystemExit, "Expected a Release"):
            release.open_pr(17)
        self.create.assert_not_called()


if __name__ == "__main__":
    unittest.main()
