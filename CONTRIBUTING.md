# Contributing

Thanks for helping improve SqlPackage Publisher. Bug reports, fixes and documentation improvements are welcome.

## Reporting problems

Open an issue using the bug-report form. It asks for the task version, agent OS, YAML and log, which is what is needed to reproduce most problems. Setting the pipeline variable `System.Debug` to `true` gives a detailed log. Report security problems privately, see [SECURITY.md](SECURITY.md).

## Development setup

You need Node.js 24 and, on Windows, PowerShell (the packaging scripts use it).

```bash
cd src/Services/Task.SqlPackage.Publisher
npm ci
npm run lint
npm test          # unit tests (no network)
npm run build     # compile TypeScript
npm run package   # build the .vsix
```

Details of each step are in [build-process.md](docs/Task.SqlPackage.Publisher/build-process.md) and the design is in [architecture.md](docs/Task.SqlPackage.Publisher/architecture.md).

To check the real downloads of SqlPackage and sqlcmd (network required), run `node .github/scripts/real-install-smoke.js src/Services/Task.SqlPackage.Publisher` after building.

## Pull requests

1. Branch from `main` and keep the change focused.
2. Add or update tests for behaviour changes. Coverage is reported by CI.
3. Update the docs that describe the behaviour (`README.md`, `overview.md`, `docs/`), and `task.json` if inputs change.
4. **Version:** a change to the extension must raise its version, and CI fails otherwise. Either add the label `bump-version` to the pull request and the `Bump Version` workflow does it (patch bump plus a `version-history.md` entry), or run the bump script yourself, see [Version Management](docs/Task.SqlPackage.Publisher/build-process.md#version-management). Use a minor or major bump for new features or breaking changes.
5. The required check is `build` (shown on the pull request as `CI - SqlPackage Publisher / build`). It runs on every pull request: version script tests, audit, lint, unit tests, build, package and a smoke test of the packaged task.

Merging to `main` publishes the extension to the Marketplace through the CD workflow.

## Style

- TypeScript, formatted like the surrounding code; `npm run lint` must pass without errors.
- Write commit messages in the imperative mood, with a short summary line (for example `fix: install the exact SqlPackage build`).
- Never log secrets. Mask passwords, tokens and connection strings.

By contributing you agree that your work is released under the [MIT license](LICENSE).
