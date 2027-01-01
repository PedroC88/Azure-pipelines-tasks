# SqlPackage Publisher for Azure Pipelines

Deploy SQL Server DACPACs with SqlPackage or run SQL scripts with sqlcmd, without preinstalling anything on the agent. Each pipeline provisions the version it needs. Cross-platform support for Windows, Linux, and macOS agents.

## 💡 Why this task?

The standard SQL deployment task that ships with Azure DevOps expects a SqlPackage version that was provisioned beforehand, at a specific location on the agent. That works well on Microsoft-hosted agents and on self-hosted agents with the software preinstalled. It works less well in environments with a limited number of self-hosted agents that have to build and deploy many different kinds of applications. There, every piece of preinstalled software is one more thing that can conflict with what another team needs, so keeping the preinstalled footprint small reduces errors caused by software version compatibility.

This task lets you deploy database projects (DACPACs) or run SQL scripts with sqlcmd **without preinstalling anything**. Each repository provisions the exact version of SqlPackage or sqlcmd it needs, when its pipeline runs, without affecting any other repository that uses the same agents:

- Tools are downloaded on demand and kept in the agent tools cache (or in a per-version folder under `installDirectory`), so a version is downloaded once per agent and reused afterwards.
- A tool is only added to the PATH of the pipeline job that runs the task. Nothing is installed system-wide, so two pipelines on the same agent can use different versions side by side.
- Use the newest release by default (`versionType: latest` checks GitHub on every run and downloads only a version that is not installed yet), or set `versionType: specific` and pin a version (for example `sqlPackageVersionSpec: '170.2.70.1'`) for repeatable deployments.

## 📄 License

MIT License. See [LICENSE](https://github.com/PedroC88/Azure-pipelines-tasks/blob/main/LICENSE) for details.

## 🚀 Quick Start

Deploy a DACPAC. Configure it in the pipeline editor:

![SqlPackage Publisher configured to deploy a DACPAC file](images/sql-dacpac-deployment.png)

Or the same thing in YAML:

```yaml
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(System.DefaultWorkingDirectory)/**/*.dacpac'
    serverName: '$(sqlServer)'
    databaseName: '$(sqlDatabase)'
    authenticationType: 'entraIntegrated'
    azureSubscription: 'MyAzureRMServiceConnection'
```

## ✨ Features

- **Cross-Platform** - DACPAC deployments run on Windows, Linux, and macOS agents; SQL scripts run on Windows and Linux agents
- **Multiple Authentication** - Windows, SQL Server, Azure Active Directory, and Entra Integrated (Service Connections)
- **Publish Profiles** - Support for XML publish profile files
- **Connection Strings** - Direct connection string support
- **Flexible Configuration** - Additional SqlPackage arguments support
- **SQL Scripts** - Run `.sql` files or inline SQL using sqlcmd

## 📋 Parameters

| Parameter | Description | Required | Default |
|-----------|-------------|----------|---------|
| `dacpacFile` | Path to the DACPAC file | Yes (DACPAC mode) | - |
| `taskNameSelector` | Deployment type: `DacpacTask`, `SqlTask`, or `InlineSqlTask` | ✅ | `DacpacTask` |
| `sqlFile` | `.sql` file to execute when `taskNameSelector` is `SqlTask` | Yes (SQL file mode) | - |
| `sqlInline` | Inline SQL to execute when `taskNameSelector` is `InlineSqlTask` | Yes (inline mode) | - |
| `targetMethod` | Connection method: server or connectionString | ✅ | server |
| `serverName` | SQL Server name or address | ✅ (if server) | - |
| `databaseName` | Target database name | ✅ (if server) | - |
| `authenticationType` | Authentication method (`windowsAuthentication`, `sqlServerAuthentication`, `azureActiveDirectory`, `entraIntegrated`) | ✅ | windowsAuthentication |
| `azureSubscription` | Azure DevOps ARM service connection for Entra ID deployment | ✅ (if entraIntegrated) | - |
| `sqlUsername` | SQL username | ✅ (if SQL auth) | - |
| `sqlPassword` | SQL password (use secret variable) | ✅ (if SQL auth) | - |
| `connectionString` | Full connection string | ✅ (if connectionString) | - |
| `publishProfile` | Path to .publish.xml profile | ❌ | - |
| `additionalArguments` | Extra SqlPackage arguments | ❌ | - |
| `sqlAdditionalArguments` | Extra sqlcmd arguments for a script file | ❌ | - |
| `inlineAdditionalArguments` | Extra sqlcmd arguments for inline SQL | ❌ | - |
| `versionType` | `latest` (always the newest release) or `specific` (the version below) | ❌ | latest |
| `sqlPackageVersionSpec` | SqlPackage version for DACPAC deployments when `versionType` is `specific` (`170`, `170.2`, `170.2.70.1`) | ✅ (if specific) | - |
| `sqlCmdVersionSpec` | sqlcmd version for script deployments when `versionType` is `specific` (`1`, `1.8`, `1.8.0`) | ✅ (if specific) | - |
| `checkForNewerMatch` | With a specific version, check GitHub on every run for a newer release that still matches it | ❌ | true |
| `forceRedownload` | Download the tool again and replace the installed copy (repairs a damaged install) | ❌ | false |
| `installDirectory` | Keep tools in `<dir>/SqlPackage/<version>` or `<dir>/SqlCmd/<version>` instead of the agent tool cache | ❌ | tool cache |

## 📖 Usage Examples

### Run a SQL Script File

sqlcmd is downloaded automatically when a SQL script mode is selected. In the pipeline editor:

![SqlPackage Publisher configured to run a SQL script file](images/sql-file-deployment.png)

In YAML:

```yaml
- task: SqlPackagePublisher@2
  inputs:
    taskNameSelector: SqlTask
    sqlFile: '$(Build.SourcesDirectory)/Database/seed.sql'
    serverName: '$(sqlServer)'
    databaseName: '$(sqlDatabase)'
    authenticationType: windowsAuthentication
    sqlAdditionalArguments: '-t 300'
```

Windows Authentication uses the account the agent runs as, so it suits self-hosted Windows agents joined to your domain.

### Run Inline SQL

In the pipeline editor:

![SqlPackage Publisher configured to run an inline SQL script](images/sql-script-deployment.png)

In YAML:

```yaml
- task: SqlPackagePublisher@2
  inputs:
    taskNameSelector: InlineSqlTask
    sqlInline: |
      SELECT @@VERSION;
      GO
    serverName: '$(sqlServer)'
    databaseName: '$(sqlDatabase)'
    authenticationType: sqlServerAuthentication
    sqlUsername: '$(sqlUser)'
    sqlPassword: '$(sqlPassword)'
    inlineAdditionalArguments: '-t 300'
```

Script modes execute through sqlcmd and accept sqlcmd-specific arguments. DACPAC deployments remain the default and continue to use SqlPackage-specific `additionalArguments`.

### Entra Integrated Authentication (Azure Service Connection)

```yaml
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.ArtifactStagingDirectory)/MyDatabase.dacpac'
    serverName: 'myserver.database.windows.net'
    databaseName: 'MyDatabase'
    authenticationType: 'entraIntegrated'
    azureSubscription: 'MyAzureRMServiceConnection'
```

### Windows Authentication

```yaml
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.ArtifactStagingDirectory)/MyDatabase.dacpac'
    serverName: 'localhost'
    databaseName: 'MyDatabase'
    authenticationType: 'windowsAuthentication'
```

### Azure Active Directory (Integrated)

```yaml
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.ArtifactStagingDirectory)/MyDatabase.dacpac'
    serverName: 'myserver.database.windows.net'
    databaseName: 'MyDatabase'
    authenticationType: 'azureActiveDirectory'
```

### SQL Server Authentication

```yaml
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '**/*.dacpac'
    serverName: 'myserver.database.windows.net'
    databaseName: 'MyDatabase'
    authenticationType: 'sqlServerAuthentication'
    sqlUsername: '$(SqlAdmin)'
    sqlPassword: '$(SqlAdminPassword)'
```

### With Publish Profile

```yaml
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: 'MyDatabase.dacpac'
    serverName: '$(SqlServer)'
    databaseName: '$(DatabaseName)'
    authenticationType: 'sqlServerAuthentication'
    sqlUsername: '$(SqlUser)'
    sqlPassword: '$(SqlPassword)'
    publishProfile: 'MyDatabase.publish.xml'
```

### With Additional Arguments

```yaml
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: 'MyDatabase.dacpac'
    serverName: 'localhost'
    databaseName: 'MyDatabase'
    authenticationType: 'windowsAuthentication'
    additionalArguments: |
      /p:BlockOnPossibleDataLoss=false
      /p:DropObjectsNotInSource=true
      /p:IgnorePermissions=true
```

### Using Connection String

```yaml
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: 'MyDatabase.dacpac'
    targetMethod: 'connectionString'
    connectionString: 'Server=myserver;Database=MyDatabase;User Id=sa;Password=$(Password);'
```

### Choosing Tool Versions

The task downloads the SqlPackage (or sqlcmd) version it needs, so nothing has to be preinstalled on the agent. By default (`versionType: latest`) every run asks GitHub for the newest release and downloads it only when that version is not installed yet. Choose `versionType: specific` to pin a version:

```yaml
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.ArtifactStagingDirectory)/MyDatabase.dacpac'
    serverName: '$(SqlServer)'
    databaseName: '$(DatabaseName)'
    authenticationType: 'windowsAuthentication'
    versionType: specific
    sqlPackageVersionSpec: '170.2.70.1'   # SQL scripts use sqlCmdVersionSpec instead
```

With a partial version such as `170` or `170.2`, the task uses the newest release that starts with it. `checkForNewerMatch` (on by default) checks GitHub on every run and downloads that release only when it is newer than what is installed, so the agent never keeps using an older `170.x` just because it is already there. Turn it off to always use an installed match without contacting GitHub. A complete version such as `170.2.70.1` has no newer match, so an installed copy is used without a check.

On self-hosted agents, keep the tools in a folder you control. Each build gets its own subfolder (`<installDirectory>/SqlPackage/<version>`), so different versions never collide. Add it to the task inputs, for example `installDirectory: 'D:\agent-tools'`.

See the [usage examples](https://github.com/PedroC88/Azure-pipelines-tasks/blob/main/docs/Task.SqlPackage.Publisher/usage-examples.md) for version choices, `forceRedownload` and how cached versions are reused.

## 🔧 Complete Pipeline Example

```yaml
trigger:
  - main

pool:
  vmImage: 'windows-latest'

variables:
  - group: sql-credentials

steps:
  - task: DownloadBuildArtifacts@0
    displayName: 'Download DACPAC'
    inputs:
      buildType: 'current'
      downloadType: 'single'
      artifactName: 'dacpac'
      downloadPath: '$(System.ArtifactsDirectory)'

  - task: SqlPackagePublisher@2
    displayName: 'Deploy Database'
    inputs:
      dacpacFile: '$(System.ArtifactsDirectory)/dacpac/*.dacpac'
      serverName: '$(SqlServerName)'
      databaseName: '$(DatabaseName)'
      authenticationType: 'sqlServerAuthentication'
      sqlUsername: '$(SqlUsername)'
      sqlPassword: '$(SqlPassword)'
      additionalArguments: '/p:BlockOnPossibleDataLoss=false'
```

## 🌐 Platform Support

| Platform | DACPAC deployments (SqlPackage) | SQL scripts (sqlcmd) |
|----------|---------------------------------|----------------------|
| Windows | ✅ Supported | ✅ Supported (x64, arm64) |
| Linux | ✅ Supported | ✅ Supported (x64, arm64) |
| macOS | ✅ Supported | ❌ Not supported |

## 🛠️ Common SqlPackage Properties

Use in `additionalArguments` field:

- `/p:BlockOnPossibleDataLoss=false` - Allow data loss during deployment
- `/p:DropObjectsNotInSource=true` - Drop objects not in the DACPAC
- `/p:IgnorePermissions=true` - Ignore permission differences
- `/p:IgnoreUserSettingsObjects=true` - Ignore user-specific objects
- `/p:BackupDatabaseBeforeChanges=true` - Backup before deployment
- `/p:CreateNewDatabase=true` - Create database if it doesn't exist

## ❓ Troubleshooting

### SqlPackage could not be downloaded

The publisher downloads SqlPackage itself. Check that the agent can reach GitHub and, with `versionType: specific`, that `sqlPackageVersionSpec` matches a release, e.g.:

```yaml
- task: SqlPackagePublisher@2  # Then deploy
```

### Authentication Failed

For Azure SQL Database with SQL authentication, ensure:
- Server name includes `.database.windows.net`
- Firewall rules allow the agent's IP address
- Password is stored in a secret variable

### AADSTS70021: No matching federated identity record found

Microsoft Entra ID rejected the token that Azure DevOps issued for a Workload Identity Federation service connection, because the app registration (or managed identity) has no federated credential that matches it. In Azure, open the identity's **Federated credentials** and make sure its **issuer** and **subject** are exactly the ones shown on the service connection's edit page. The issuer is either `https://vstoken.dev.azure.com/<organization-id>` or `https://login.microsoftonline.com/<tenant-id>/v2.0`, depending on how the connection was created. Renaming the connection, project or organization changes the subject, so the credential has to be updated afterwards.

### Connection Timeout

Add timeout parameter:
```yaml
additionalArguments: '/p:CommandTimeout=300'
```

### Enable Debug Logging

```yaml
variables:
  System.Debug: true
```

## 📚 Resources

- [Source Code](https://github.com/PedroC88/Azure-pipelines-tasks)
- [Report Issues](https://github.com/PedroC88/Azure-pipelines-tasks/issues)
- [SqlPackage Documentation](https://docs.microsoft.com/sql/tools/sqlpackage)
- [SqlPackage Publish Parameters](https://docs.microsoft.com/sql/tools/sqlpackage/sqlpackage-publish)

---

**Note**: This is an independent community project and is not officially affiliated with Microsoft.
