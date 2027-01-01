# Architecture

## Overview

SqlPackage Publisher is an Azure DevOps task that deploys DACPAC files to SQL Server databases using SqlPackage, or runs SQL script files and inline SQL using sqlcmd. It provisions the tool it needs itself, so agents do not need SqlPackage or sqlcmd preinstalled. It provides a flexible deployment interface with support for multiple authentication methods, connection modes, and deployment options.

## Components

### 1. Task Definition (`task.json`)
- Defines inputs, outputs, and execution handlers
- Supports the Node 20 (`Node20_1`) and Node 24 (`Node24`) execution handlers
- Input groups: the main inputs plus an Advanced group (tool versions, check-latest, install directory)
- Input groups for organized UI experience

### 2. Main Implementation (`index.ts`)
Core workflow:
- **Input Validation** - Validates the DACPAC file (or SQL script) and required parameters
- **Tool Provisioning** - Downloads (or reuses from the tool cache / install directory) the required tool, SqlPackage or sqlcmd, and adds it to PATH
- **Connection String Builder** - Constructs connection string based on authentication method
- **Argument Builder** - Assembles SqlPackage command arguments
- **Execution** - Runs SqlPackage (DACPAC mode) or sqlcmd (script modes) with proper error handling
- **run()** - Main task entry point

### 3. Tool Provisioning (`toolStore.ts`, `sqlPackageInstaller.ts`, `sqlCmdInstaller.ts`, `installUtils.ts`)
One flow serves both tools and both locations. The store is `<root>/<Tool>/<version>/`, where the root is the agent tool cache, or `installDirectory` when it is set; the version folder is added to PATH either way.
- `latest` (the `versionType` default): always asks GitHub for the newest release (SqlPackage falls back to a built-in default version if GitHub cannot be reached), and downloads it only when that version is not in the store
- A specific version with `checkForNewerMatch` on (default): always asks GitHub for the newest release that matches the version and downloads it only when it is not in the store yet, so an older installed match never keeps an outdated version in use. A full version (`170.2.70.1`) cannot have a newer match, so an installed copy is used without a check
- A specific version with `checkForNewerMatch` off: an installed match is used with no network call (a partial version uses the highest installed match); otherwise the newest matching release is downloaded
- `forceRedownload`: always resolves online and replaces the installed copy
- Installs are copied into a private `<version>.installing-*` folder and moved into place with one rename, so concurrent jobs never see a partial install
- The full version, including the SqlPackage build number (`170.2.70.1`), names the folder, so a different build is never mistaken for an installed one
- Set `SqlPackageRoot` / `SqlCmdRoot`

### 4. Build System
- **prepare-minimal.ps1** - Creates minimal node_modules for packaging
- **restore-modules.ps1** - Restores full node_modules after packaging

## Data Flow

```
User Inputs
    ↓
Validate DACPAC File Exists (script modes: resolve the script file or inline SQL)
    ↓
Determine Connection Method
    ├─→ Server Details → Build Connection String
    │   ├─→ Windows Authentication
    │   ├─→ SQL Server Authentication
    │   └─→ Azure Active Directory
    └─→ Connection String → Use Directly
    ↓
Build SqlPackage Arguments
    ├─→ Action: Publish
    ├─→ SourceFile: DACPAC path
    ├─→ TargetConnectionString
    ├─→ Profile (optional)
    └─→ Additional Arguments (optional)
    ↓
Provision SqlPackage (or sqlcmd in script modes): tool cache / install directory / download
    ↓
Execute SqlPackage (or sqlcmd)
    ↓
[Success] → Set Result Succeeded
[Failure] → Set Result Failed
```

## Key Design Decisions

### Authentication Flexibility
Supports four authentication methods:
1. **Windows Authentication** - Integrated Security for domain accounts
2. **SQL Server Authentication** - Username/password authentication
3. **Azure Active Directory** - Integrated authentication for Azure SQL
4. **Entra Integrated** - Microsoft Entra ID authentication using an Azure DevOps Service Connection (`connectedService:AzureRM`), supporting Service Principal (Client Secret), Workload Identity Federation (the task requests an OIDC token for the connection from Azure DevOps and exchanges it with Microsoft Entra ID as a client assertion), Managed Identity, and direct Access Tokens. The task dynamically acquires an Azure SQL access token (scoped to `https://database.windows.net/.default` or sovereign cloud equivalent) and passes it to SqlPackage via the `/AccessToken:<token>` parameter, while automatically masking the token using `tl.setSecret()`.

### Dual Connection Modes
- **Server Details** - Specify server, database, and authentication separately
- **Connection String** - Provide complete connection string directly

### Self-provisioned Tools
The task provisions what it needs: SqlPackage for DACPAC deployments, sqlcmd for script deployments. Tools are stored in `<root>/SqlPackage/<version>` and `<root>/SqlCmd/<version>`, where the root is the agent tool cache or, when `installDirectory` is set, that folder. Each build gets its own folder, so a different build is never mistaken for one that is already installed. A separate installer task is no longer needed.

### Profile Support
Optional publish profile (`.publish.xml`) for advanced deployment configurations without cluttering task inputs.

### Additional Arguments
Multiline input for additional SqlPackage parameters, parsed and filtered for empty lines.

## Input Groups

Organized for clarity in Azure DevOps UI:

| Group | Inputs | Purpose |
|-------|--------|---------|
| Source | dacpacFile | DACPAC file to deploy |
| Target | targetMethod, serverName, databaseName, connectionString | Connection configuration |
| Authentication | authenticationType, azureSubscription, sqlUsername, sqlPassword | Credentials |
| Options | publishProfile, additionalArguments | Optional deployment settings |

## Platform Support

| Platform | SqlPackage (DACPAC) | sqlcmd (scripts) |
|----------|---------------------|------------------|
| Windows | ✓ downloaded automatically | ✓ downloaded automatically |
| Linux | ✓ downloaded automatically | ✓ downloaded automatically |
| macOS | ✓ downloaded automatically | ✗ not supported by the sqlcmd provisioner |

Agents need outbound access to GitHub (release metadata and downloads) unless the tool is already in the tool cache or install directory.

## Dependencies

- `azure-pipelines-task-lib` - Task framework
- `azure-pipelines-tool-lib` - Tool cache, download and extraction helpers
- Node.js built-ins (`fs`, `path`, `os`, `https`) - File system and token requests

## Error Handling

Comprehensive validation and error messages:
- **Missing DACPAC** - Clear error with file path
- **DACPAC not found** - File existence check before deployment
- **Tool could not be provisioned** - Clear error when no release matches the version spec, a download or extraction fails, or the executable is missing from the package
- **Missing credentials** - Validation for SQL authentication
- **Empty connection string** - Validation for connection string mode
- **Missing server/database** - Validation for server mode
- **Deployment failure** - SqlPackage exit code captured and reported

## Security Considerations

### Credential Handling
- Passwords passed as command arguments (SqlPackage requirement)
- Use Azure DevOps secret variables for credentials
- Connection strings can contain sensitive data - secure appropriately

### Recommendations
1. Store credentials in Azure DevOps variable groups
2. Mark sensitive variables as secrets
3. Use Azure AD authentication when possible
4. Avoid logging connection strings in verbose mode

## Connection String Construction

### Windows Authentication
```
Server={serverName};Database={databaseName};Integrated Security=True;TrustServerCertificate=True
```

### SQL Server Authentication
```
Server={serverName};Database={databaseName};User Id={username};Password={password};TrustServerCertificate=True
```

### Azure Active Directory
```
Server={serverName};Database={databaseName};Authentication=Active Directory Integrated;TrustServerCertificate=True
```

**TrustServerCertificate** is added for compatibility with self-signed certificates and development environments. Remove for production if proper certificates are configured.

## Extensibility

The modular design allows for future enhancements:
- Pre/post deployment scripts
- Drift detection
- Rollback support
- Multiple DACPAC deployments
