# Build Process

## Quick Build

```bash
npm install
npm run package
```

To start from a clean state first, run `npm run clean` (removes build output, the minimal node_modules and `.vsix` files).

This produces `PedroC88.sqlpackage-publisher-{version}.vsix`

## Build Steps Explained

### 1. Install Dependencies
```bash
npm install
```
Installs all dependencies including dev dependencies.

### 2. Lint Code
```bash
npm run lint
```
Runs ESLint to check code quality and consistency.

### 3. Run Tests
```bash
npm test
```
Executes the Jest test suite (unit tests for the task, plus tests for tool provisioning).

### 4. Package (Automated)
```bash
npm run package
```

**What happens:**
1. **Build** - Compiles TypeScript to JavaScript
2. **Prepare Minimal** - Creates optimized node_modules
3. **Create VSIX** - Packages extension
4. **Restore Modules** - Restores full node_modules

### Manual Steps (Optional)

**Clean:**
```bash
npm run clean
```
Removes build artifacts, node_modules_minimal, *.vsix

**Build only:**
```bash
npm run build
```
Compiles TypeScript without packaging.

## Packaging Details

### prepare-minimal.ps1

Creates a minimal node_modules for the VSIX package:

1. Creates temporary build directory
2. Installs production dependencies only (`--omit=dev`)
3. Copies compiled files to `SqlPackagePublisher/` directory
4. Removes unnecessary files (tests, docs, examples)

### What Gets Packaged

**Included:**
- `SqlPackagePublisher/` directory with:
  - Compiled JavaScript (`index.js`)
  - Task definition (`task.json`)
  - Minimal node_modules
  - Icon (`icon.png`)
- `vss-extension.json` manifest
- `overview.md` (marketplace description)

**Excluded (via .vsixignore):**
- TypeScript source files (`*.ts`)
- Test files (`__tests__/`, `*.test.ts`)
- Build artifacts (`*.js.map`, `*.d.ts`)
- Development scripts
- node_modules root directory
- temp/ and .taskkey files

## Version Management

Update version in 3 files:
1. `package.json` - `"version": "x.y.z"` (and the two version fields at the top of `package-lock.json`)
2. `task.json` - Major/Minor/Patch object
3. `vss-extension.json` - `"version": "x.y.z"`

The three versions must match; the CI build fails when `task.json` and `vss-extension.json` disagree. The Marketplace rejects a version that is already published, so every publish needs a higher version than the one on `main`.

**Who bumps the version:**
- **Dependabot pull requests** are bumped automatically. The `Bump Version` workflow (`.github/workflows/bump-version.yml`) raises the patch version relative to `main` (`2.0.1` becomes `2.0.2`), updates all version files, adds a `## v2.0.2` entry to `version-history.md` that lists the updated dependencies, pushes the commit to the pull request branch and starts CI again on it.
- **Pull requests from people** can opt in to the same automatic bump by adding the label `bump-version` (the history entry then uses the PR title). Otherwise they bump the version themselves (`node .github/scripts/bump-version.js --dir src/Services/Task.SqlPackage.Publisher --base-ref origin/main --history docs/Task.SqlPackage.Publisher/version-history.md --note "What changed"` does it for you). The CI step `Check version bump` fails when a pull request changes the extension without raising the version.
- The script is idempotent: when the branch version is already higher than `main`, nothing changes.

**Version Scheme (semantic versioning):**
- Patch - Bug fixes and documentation
- Minor - New backwards-compatible features
- Major - Breaking changes (for example 2.0.0, which removed the separate installer tasks)

## Dependency Audit

The `Audit dependencies` step (`.github/scripts/audit-gate.js`) audits the whole lock file, **development tools included**, and compares the result with the base branch, so a branch is judged on what it changes:

| Finding | Result |
| --- | --- |
| High or critical vulnerability in a shipped (production) dependency | Fails, always |
| Vulnerability of moderate severity or higher that the base branch does not have (production or development) | Fails: the branch introduces it |
| Any other finding (already on the base branch, or low severity) | Warning annotation and a row in the job summary |

Runs that are not on `main` (pull requests, and manual or Dependabot-triggered runs) compare against `origin/main`. Runs on `main` have nothing to compare with and only apply the production rule. `npm audit` errors (registry unreachable, no lock file) fail the step instead of passing silently.

The `overrides` block in `package.json` pins the `glob` and `minimatch` versions that Jest's coverage and reporter packages pull in, because the versions Jest 30 ships with are inside published advisory ranges (glob 9 to 15.0.13, minimatch 7 to 11.0.7). The overrides are scoped to those Jest packages so that `azure-pipelines-task-lib`, which needs `minimatch` 3, is not affected. When a new Jest release depends on fixed versions, remove the overrides and run `npm install`.

## Warnings Without Reading Logs

GitHub job status is only green, red or grey, so warnings are surfaced in two other places, both on the run page and on the pull request's Checks tab:

- **Annotations** (yellow triangle): lint warnings (first 10, with file and line), deprecated packages reported by `npm ci`, and audit warnings.
- **Job summary**: a lint table with counts per rule and an audit table with severity, package, scope and reason.

Errors still fail the step. Run `node --test .github/scripts/audit-gate.test.js` to test the scripts locally.

## Testing Locally

### Unit Tests
```bash
npm test
```

Runs the Jest suite, covering:
- Input validation
- All authentication methods
- Connection string building
- Publish profile handling
- Additional arguments parsing
- SQL script and inline SQL modes
- Tool provisioning: version resolution, tool cache, install directory, downloads and extraction (mocked)
- Error handling

### Real Install Check

Unit tests mock every download. The `Real install check` workflow (`.github/workflows/real-install-check.yml`) provisions SqlPackage and sqlcmd for real on Windows, Linux and macOS every Monday and runs them, through both the agent tool cache and `installDirectory`. It catches upstream changes (release asset names, download URLs, archive layout) before users do. It is not a required check; a failed scheduled run emails the repository owner. Run it on demand from the Actions tab (optionally with a version spec), or locally after `npm run build`:

```bash
node .github/scripts/real-install-smoke.js src/Services/Task.SqlPackage.Publisher latest
```

Installs into an `installDirectory` are staged in a private `<version>.installing-*` folder and moved into place with one rename, so jobs sharing a directory never run a half-copied install.

### Manual Testing

After packaging, upload the `.vsix` file to Azure DevOps:
1. Navigate to Organization Settings
2. Extensions → Browse marketplace
3. Manage extensions → Upload extension
4. Select your `.vsix` file
5. Test in a pipeline with actual database

## Build Scripts Reference

| Script | Purpose |
|--------|---------|
| `build` | Compile TypeScript |
| `clean` | Remove build artifacts |
| `lint` | Run ESLint |
| `test` | Run Jest tests |
| `package` | Full build + package |
| `prepare-minimal` | Create minimal dependencies |
| `restore-modules` | Restore full node_modules |

## CI/CD Integration

### GitHub Actions Workflow

The pipeline is split into two workflows:

**CI** (`.github/workflows/ci-publisher.yml`)
1. Triggers on every pull request (no path filter, because the `build` check is a required status check), on pushes to main that change `src/Services/Task.SqlPackage.Publisher/**`, and manually
2. Runs `npm audit` for production dependencies, lint and tests
3. Builds the VSIX package and verifies it: every runtime file is inside the `.vsix`, each `task.json` handler points at a real file, the task and extension versions match, and the packaged `index.js` loads
4. Always uploads the VSIX (plus its version) as a workflow artifact, including for pull requests
5. Never publishes or creates releases

**CD** (`.github/workflows/cd-publisher.yml`)
1. Triggers when the CI workflow completes successfully on main; it never runs for pull request builds
2. Downloads the VSIX artifact from that CI run (it does not rebuild)
3. Creates the GitHub release for the extension version
4. Publishes the same VSIX to the Azure DevOps Marketplace without waiting for validation
5. Checks the Marketplace validation result in a separate job (the automatic version bump job is temporarily commented out; bump versions manually in a PR)

### Manual CD Trigger

CD can be started manually (from `main`) with the `run_id` of a successful, non pull request CI run to publish that run's VSIX.

## Troubleshooting

**Build fails with TypeScript errors:**
- Check `index.ts` for syntax errors
- Ensure all imports are valid
- Run `npm run lint` to see detailed errors

**VSIX too large:**
- Check `.vsixignore` is excluding unnecessary files
- Verify prepare-minimal.ps1 is using `--omit=dev`
- Confirm test files are excluded

**Tests fail:**
- Ensure mocks are properly configured
- Check that `NODE_ENV=test` is set before imports
- Verify test file hasn't been modified incorrectly

**Package script fails:**
- The package script runs `npx tfx-cli`, so it needs network access the first time
- Check vss-extension.json for syntax errors
- Verify all required files exist (icon.png, overview.md, the images folder)

**Icon missing in package:**
- `icon.png` (128x128) is rendered from `icon.svg`; regenerate it after changing the SVG
- Place icon.png in root of SqlPackage.Publisher directory
- Verify task.json references correct icon path

## Development Workflow

1. Make changes to `index.ts` (or the installer modules)
2. Run `npm run lint` to check code quality
3. Run `npm test` to ensure tests pass
4. Update version numbers (if needed)
5. Run `npm run package` to create VSIX
6. Test VSIX in Azure DevOps
7. Open a pull request to `main`: CI must pass before merging
8. After merging, GitHub Actions builds and publishes
