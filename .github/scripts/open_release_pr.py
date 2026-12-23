"""Open the version PR as the releaser so normal pull request checks run.

Start this with the Release run ID while the initial checks are running. The
workflow owns the branch and tags. Reviewing and merging stay with the releaser.
"""

import argparse
import json
import re
import subprocess
import time


VERSION = r"\d+\.\d+\.\d+"
SUBJECT = re.compile(rf"Release (?:desktop {VERSION}(?: and daemon {VERSION})?|daemon {VERSION})")
VERSION_FILES = {
    "apps/desktop/package.json",
    "apps/desktop/src-tauri/Cargo.lock",
    "apps/desktop/src-tauri/Cargo.toml",
    "apps/desktop/src-tauri/tauri.conf.json",
    "apps/desktop/src/whats-new/highlights.json",
    "packaging/linux/PKGBUILD",
    "packages/daemon/package.json",
}


def api(path):
    return json.loads(subprocess.check_output(["gh", "api", "repos/{owner}/{repo}/" + path]))


def wait_for_branch(run_id):
    path = f"actions/runs/{run_id}"
    while True:
        run = api(path)
        if (run["path"] != ".github/workflows/release.yml" or run["head_branch"] != "main"
                or run["event"] != "workflow_dispatch"):
            raise SystemExit("Expected a Release run dispatched on main.")
        if run["status"] == "completed" and run["conclusion"] != "failure":
            raise SystemExit("This release has already finished or was cancelled.")

        jobs = api(path + "/jobs?per_page=100")["jobs"]
        for job in jobs:
            if job["name"] == "Prepare version PR" and job["conclusion"] == "success":
                # Re-running failed jobs can reuse an earlier attempt's branch.
                return run, f"release-{run_id}-{job['run_attempt']}"
        if run["status"] == "completed":
            raise SystemExit("Release stopped before preparing the version branch. Check the run logs.")
        time.sleep(20)


def open_pr(run_id):
    run, branch = wait_for_branch(run_id)
    repo = run["repository"]["full_name"]
    owner = repo.split("/")[0]
    existing = api(f"pulls?state=all&base=main&head={owner}:{branch}")
    if any(pr["merged_at"] for pr in existing):
        raise SystemExit("Version PR already merged. Retry failed jobs on the original run if needed.")
    if api("git/ref/heads/main")["object"]["sha"] != run["head_sha"]:
        raise SystemExit("Main changed before the version PR merged. Start a fresh Release on main.")
    if existing:
        print(existing[0]["state"], existing[0]["html_url"])
        return

    commit = api(f"commits/{branch}")
    if [parent["sha"] for parent in commit["parents"]] != [run["head_sha"]]:
        raise SystemExit("The version branch no longer matches the tested commit.")
    title = commit["commit"]["message"].partition("\n")[0]
    if (not SUBJECT.fullmatch(title)
            or not commit["files"]
            or any(f["status"] != "modified" or f["filename"] not in VERSION_FILES
                   for f in commit["files"])):
        raise SystemExit("Unexpected version branch changes. Review the branch manually.")
    body = (f"Prepared by [Release]({run['html_url']}). Review the version changes and merge "
            "after CI passes. Keep main unchanged until this merges.")
    if run["status"] == "completed":
        body += " After merging, re-run failed jobs on the linked run."
    else:
        body += " The release resumes automatically when this PR merges."
    subprocess.run(["gh", "pr", "create", "--repo", repo, "--base", "main", "--head", branch,
                    "--title", title, "--body", body], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run_id", type=int)
    open_pr(parser.parse_args().run_id)
