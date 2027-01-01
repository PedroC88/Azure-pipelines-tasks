# GitHub Branch Protection Configuration

This document explains how to configure GitHub branch protection rules to ensure that PR builds must pass before merging.

## Overview

The Publisher workflow triggers on:
- **Push events** to the `main` branch (for automatic publishing)
- **Pull request events** (for PR validation)

Pull requests always run the workflow, with no path filter. The `build` check is a required status check, and GitHub leaves a required check that was skipped by a path filter in "Expected - Waiting for status", which blocks the merge forever. Only pushes to `main` use a path filter, so documentation-only merges do not publish a new version.

## Required Status Checks

Require this check on `main`:
- `build` (the job of the `CI - SqlPackage Publisher` workflow)

GitHub matches required checks by the **job name**, which is just `build`. The pull request page shows it as `CI - SqlPackage Publisher / build`, but that long form is only a label: searching for it in the ruleset finds nothing. Search for `build` and pick the entry whose source is **GitHub Actions**. If the workflow has not run in the last 7 days the entry does not appear; run it again from the Actions tab (`workflow_dispatch`) or push to a pull request.

The former `CI - SqlPackage Installer / build` and `CI - SqlCmd Installer / build` checks no longer exist; remove them from the required checks, or PRs will wait for checks that never run.

What the `build` check verifies on every PR:
- `npm ci`, `npm audit --omit=dev --audit-level=high`, lint and the unit tests with coverage
- the TypeScript build and the `.vsix` package
- the `.vsix` contains every file the task needs at runtime, the `task.json` handlers point at real files, the task and extension versions match, and the packaged `index.js` loads

**Version bumps.** Commits pushed by a workflow do not start other workflows, so after the `Bump Version` workflow pushes a version bump to a Dependabot branch it starts CI on that branch with `workflow_dispatch`. That run reports the `build` check on the bump commit, which is what lets the pull request merge. The same workflow runs on any same-repository PR that carries the `bump-version` label (create the label once in the repository). If a Dependabot PR ever waits on a check that never arrives, run `CI - SqlPackage Publisher` manually on its branch (Actions tab, Run workflow).

**The Dependabot auto-merge workflow depends on this.** It runs `gh pr merge --auto`, which merges as soon as the *required* checks pass. If `build` is not marked as required, an auto-merge PR does not wait for it.

## Configuration Steps

### 1. Navigate to Branch Protection Settings

1. Go to your GitHub repository
2. Click **Settings** (requires admin access)
3. Click **Branches** in the left sidebar
4. Under "Branch protection rules", click **Add rule** (or edit an existing rule for your main branch)

### 2. Configure Branch Name Pattern

- Enter the branch name pattern you want to protect (e.g., `main`)

### 3. Enable Required Status Checks

1. Check **Require status checks to pass before merging**
2. Check **Require branches to be up to date before merging** (recommended)
3. In the search box under "Status checks that are required", search for and add:
   - `build` (source: GitHub Actions)

### 4. Additional Recommended Settings

- ✅ **Require a pull request before merging** - Forces all changes to go through PR review
- ✅ **Require approvals** - Set to 1 or more reviewers
- ✅ **Dismiss stale pull request approvals when new commits are pushed** - Ensures re-review after changes
- ✅ **Do not allow bypassing the above settings** - Applies rules to administrators too

### 5. Save Changes

Click **Create** or **Save changes** at the bottom of the page.

## How It Works

### Scenario 1: PR with Publisher Changes

```
PR: Feature branch → main
Files changed: src/Services/Task.SqlPackage.Publisher/index.ts

Status checks required:
✅ CI - SqlPackage Publisher / build
```

### Scenario 2: PR with No Extension Changes

```
PR: Feature branch → main
Files changed: README.md

Status checks required:
✅ CI - SqlPackage Publisher / build

Result: every PR waits for the build
```

## Troubleshooting

### Status Checks Not Appearing

If the status checks don't appear in the search box:
1. Create a test PR that triggers the workflow
2. Wait for the workflows to run at least once
3. The status check names should then be available in the branch protection settings

### Wrong Status Check Names

The status check name format is: `<workflow name> / <job name>`

Current workflow names:
- `CI - SqlPackage Publisher`

Job name: `build`

If you rename the workflows or job names, update the status check requirements accordingly.

### PR Stuck on "Expected - Waiting for status"

The required check never started. Make sure `pull_request:` in `.github/workflows/ci-publisher.yml` has no `paths:` filter, and that the required check is named exactly `build` (the job name, not the `CI - SqlPackage Publisher / build` label shown on the pull request).

## Workflow Files Reference

### Publisher Workflow
`.github/workflows/ci-publisher.yml`
```yaml
on:
  push:
    branches: [main]
    paths:
      - 'src/Services/Task.SqlPackage.Publisher/**'
      - '.github/workflows/ci-publisher.yml'
  pull_request:   # no path filter, see above
```

## Testing

To test the configuration:

1. Create a test branch: `git checkout -b test/pr-checks`
2. Make a small change to the extension (e.g., update a comment in `src/Services/Task.SqlPackage.Publisher/index.ts`)
3. Commit and push: `git commit -am "test: PR checks" && git push -u origin test/pr-checks`
4. Create a PR from this branch to `main`
5. Verify that only the Publisher workflow runs
6. Verify that the PR shows the required status check
7. Wait for the build to complete and verify the PR can be merged

## Additional Notes

- The `publish` job in the workflow will **not** run on PRs (it only runs on pushes to main when the version changes)
- Only the `build` job (which includes linting, tests, and coverage) runs on PRs
- This ensures PRs are validated without publishing to the marketplace
- After merging to `main`, if the version has changed, the extension will be automatically published
