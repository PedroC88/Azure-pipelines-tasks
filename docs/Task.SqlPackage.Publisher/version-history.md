# Version History

## v2.1.4
**Date:** 2027-01-01

### Changes
- Marketplace page: added troubleshooting for AADSTS70021 (no matching federated identity record) with Workload Identity Federation

## v2.1.3
**Date:** 2027-01-01

### Changes
- Fixed Entra Integrated authentication with Workload Identity Federation service connections in DACPAC mode: the task now requests an OIDC token for the connection from Azure DevOps and exchanges it with Microsoft Entra ID (previously it sent the pipeline access token, which Entra rejects)

## v2.1.2
**Date:** 2027-01-01

### Changes
- Marketplace gallery: the brand image is resized to fit the page box, and the three configuration screenshots are back at full size for the click-to-enlarge view

## v2.1.1
**Date:** January 2027

### Changes
- Marketplace listing: replaced the cropped form screenshots with one 1366x768 overview image
- Added SECURITY.md (security policy) and linked it from the support policy
- Removed the Marketplace-hosted copy of the license (the MIT license badge and the repository `LICENSE` file remain)

## v2.1.0
**Date:** January 2027

### Changes
- **One flow for the tool cache and `installDirectory`.** Both are now the same store, `<root>/<Tool>/<version>/`, and the folder is added to PATH either way. `installDirectory` only changes the root, which is the agent tool cache by default
- **New `versionType` input** (Latest by default, or Specific version). **Latest** always checks GitHub for the newest release and downloads it only when that exact version is not installed yet. Older versions stay installed
- **Specific version** shows the version box and the new `checkForNewerMatch` toggle (on by default). With it on, every run asks GitHub for the newest release that still matches the version (for example `170` finds the newest `170.x`) and downloads it only when it is newer than what is installed, so an older installed match never keeps an outdated version in use. With it off, an installed match is used without contacting GitHub. A complete version (`170.2.70.1`, `1.8.0`) has no newer match, so an installed copy is always used without a check
- **New input `forceRedownload`** (default false) replaces `checkLatest`: it always resolves online and replaces the installed copy, to repair a damaged install
- Installs are staged in a private folder and moved into place in one step, so jobs that share an install directory never see a half-copied tool
- Documentation: added the rationale for the task (provision SqlPackage or sqlcmd per pipeline without preinstalling software on shared agents) to the Marketplace overview, READMEs and extension description, screenshots and matching YAML examples

### Upgrade notes
- `checkLatest` was removed. A pipeline that still sets it keeps working, the input is ignored. Use `forceRedownload: true` to re-download, or just use `latest`, which now always checks
- **Pinned versions need `versionType: specific`.** `sqlPackageVersionSpec` and `sqlCmdVersionSpec` are used only when `versionType` is `specific`; the task logs a warning when a version is set while `versionType` is Latest. Add `versionType: specific` next to an existing pinned version
- Tools that 2.0.x put in the agent tool cache (`<tools>/SqlPackage/170.2.70-1/x64`) are not reused; each version is downloaded once more into the new layout

## v2.0.0
**Breaking change:** the task now provisions its own tools.

### Changes
- DACPAC deployments download SqlPackage automatically; script deployments download sqlcmd automatically
- New advanced inputs: `sqlPackageVersionSpec`, `sqlCmdVersionSpec`, `checkLatest` (replaced by `forceRedownload` in 2.1.0), `installDirectory` (carried over from the retired installer tasks)
- The tool cache and install directory are keyed by the full version, including the SqlPackage build number (`170.2.70.1`), so a different build is never reused by mistake. `installDirectory` uses `<dir>/SqlPackage/<version>` and `<dir>/SqlCmd/<version>`
- SqlPackage Installer and SqlCmd Installer tasks were removed; the Publisher no longer uses a SqlPackage or sqlcmd that is only present on PATH

### Migration from 1.x
- Remove `SqlPackageInstaller@1` and `SqlCmdInstaller@1` steps and change `SqlPackagePublisher@1` to `SqlPackagePublisher@2`
- Move any `versionSpec` / `installDirectory` values to `sqlPackageVersionSpec` or `sqlCmdVersionSpec` / `installDirectory` on the Publisher (`checkLatest` was replaced by `forceRedownload` in 2.1.0)
- Anything that referenced `$(SqlPackageRoot)` or `$(SqlCmdRoot)` still works, those variables are still set by the Publisher
- Agents need outbound access to GitHub, or the tool must already be in the tool cache / install directory

## v1.6.0
No functional changes. Version bump released together with the installer tasks.

## v1.5.0

### Fixed
- Script modes with Entra Integrated authentication failed with "Must provide 'password' parameter when using ActiveDirectoryServicePrincipalAccessToken authentication", because sqlcmd cannot consume a pre-acquired access token. sqlcmd now authenticates itself:
  - Service principal connections with a secret use `ActiveDirectoryServicePrincipal`
  - Workload identity federation connections use `ActiveDirectoryAzurePipelines`
  - Managed identity connections are unchanged
- Service connections that only provide a raw access token are rejected for script modes with a clear error (DACPAC mode is unchanged)

## v1.4.0

### Fixed
- Script modes (`SqlTask` and `InlineSqlTask`) no longer fall back to DACPAC deployment or require SqlPackage. Agents resolve the empty hidden `dacpacFile` input to the sources directory, which made 1.3.0 always run in DACPAC mode.

## v1.3.0

### Added
- SQL script file and inline SQL deployment modes using sqlcmd
- SQLCMD-specific additional arguments, separate from SqlPackage arguments
- SQL Server authentication, trusted connections, Entra authentication, and common SQL connection-string support for scripts
- SqlCmd Installer requirement and script deployment examples

## v0.0.1 (Initial Release)
**Date:** January 2026

### Features
- DACPAC deployment to SQL Server databases
- Multiple authentication methods:
  - Windows Authentication (Integrated Security)
  - SQL Server Authentication (username/password)
  - Azure Active Directory (Integrated)
  - Entra Integrated (Azure DevOps AzureRM Service Connections with Service Principal, Workload Identity Federation, Managed Identity, and Access Token)
- Dual connection modes:
  - Server details (server, database, authentication)
  - Direct connection string
- Optional publish profile support (`.publish.xml`)
- Additional SqlPackage arguments (multiline input)
- Cross-platform support (Windows, Linux, macOS)
- Comprehensive input validation
- Detailed error messages
- Integration with the SqlPackage Installer task

---

## Breaking Changes

- **2.0.0:** the SqlPackage Installer and SqlCmd Installer tasks were removed and the Publisher provisions its own tools. Pipelines must drop the installer steps and use `SqlPackagePublisher@2`. See [Migration from 1.x](#v200).
- 1.x releases had no breaking changes.

---

## Upgrade Path

From 1.x to 2.x, follow the "Migration from 1.x" steps in the [v2.0.0](#v200) entry. Pipelines that stay on `SqlPackagePublisher@1` keep running the old code and still need the installer tasks.

---

## Compatibility

### Azure DevOps
- Azure DevOps Services (cloud)
- Azure DevOps Server, on agents that support the Node 20 or Node 24 task handler

### SQL Server Versions
Compatible with SqlPackage-supported versions:
- SQL Server 2014+
- Azure SQL Database
- Azure SQL Managed Instance
- SQL Server on Linux

### Agent Requirements
- An agent that supports the `Node20_1` or `Node24` task handler
- Network access to GitHub (release metadata and downloads), unless the tool is already in the tool cache or install directory
- Network connectivity to the target database

### Operating Systems
- SqlPackage (DACPAC deployments): Windows, Linux and macOS agents
- sqlcmd (script modes): Windows and Linux agents (x64 and arm64)

---

## Migration from Other Tools

### From Microsoft SqlDacpacDeploymentOnMachineGroup

**Before:**
```yaml
- task: SqlDacpacDeploymentOnMachineGroup@0
  inputs:
    DacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    TargetMethod: 'server'
    ServerName: 'myserver'
    DatabaseName: 'MyDatabase'
    AuthScheme: 'sqlServerAuthentication'
    SqlUsername: '$(SqlUser)'
    SqlPassword: '$(SqlPassword)'
```

**After:**
```yaml
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    targetMethod: 'server'
    serverName: 'myserver'
    databaseName: 'MyDatabase'
    authenticationType: 'sqlServerAuthentication'
    sqlUsername: '$(SqlUser)'
    sqlPassword: '$(SqlPassword)'
```

**Key Differences:**
1. Different input names (camelCase vs PascalCase)
2. Different authentication type values
3. Downloads the SqlPackage version you ask for instead of relying on a preinstalled copy (better for shared agents)

### From Custom PowerShell/Bash Scripts

**Before:**
```yaml
- powershell: |
    sqlpackage /Action:Publish `
      /SourceFile:Database.dacpac `
      /TargetServerName:$(Server) `
      /TargetDatabaseName:$(Database) `
      /TargetUser:$(User) `
      /TargetPassword:$(Password)
```

**After:**
```yaml
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: 'Database.dacpac'
    serverName: '$(Server)'
    databaseName: '$(Database)'
    authenticationType: 'sqlServerAuthentication'
    sqlUsername: '$(User)'
    sqlPassword: '$(Password)'
```

**Benefits:**
1. Better input validation
2. Consistent error handling
3. Integration with Azure DevOps logging
4. No need to maintain custom scripts
5. Cross-platform support
