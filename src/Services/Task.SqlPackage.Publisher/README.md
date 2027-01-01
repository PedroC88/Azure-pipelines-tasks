# SqlPackage Publisher Task

Azure Pipelines task to deploy SQL Server DACPAC files using SqlPackage or execute SQL scripts using sqlcmd. Cross-platform support for Windows, Linux, and macOS agents.

## Why this task?

The standard SQL deployment task that ships with Azure DevOps expects a SqlPackage version that was provisioned beforehand, at a specific location on the agent. That works well on Microsoft-hosted agents and on self-hosted agents with the software preinstalled. It works less well in environments with a limited number of self-hosted agents that have to build and deploy many different kinds of applications. There, every piece of preinstalled software is one more thing that can conflict with what another team needs, so keeping the preinstalled footprint small reduces errors caused by software version compatibility.

This task lets you deploy database projects (DACPACs) or run SQL scripts with sqlcmd **without preinstalling anything**. Each repository provisions the exact version of SqlPackage or sqlcmd it needs, when its pipeline runs, without affecting any other repository that uses the same agents:

- Tools are downloaded on demand and kept in the agent tools cache (or in a per-version folder under `installDirectory`), so a version is downloaded once per agent and reused afterwards.
- A tool is only added to the PATH of the pipeline job that runs the task. Nothing is installed system-wide, so two pipelines on the same agent can use different versions side by side.
- Use the newest release by default (`versionType: latest` checks GitHub on every run and downloads only a version that is not installed yet), or set `versionType: specific` and pin a version (for example `sqlPackageVersionSpec: '170.2.70.1'`) for repeatable deployments.

## Features

- Deploy DACPAC files to SQL Server databases
- Execute SQL script files or inline SQL
- Multiple authentication methods (Windows, SQL Server, Azure AD, Entra Integrated via Service Connections)
- Support for publish profiles
- Cross-platform: DACPAC deployments on Windows, Linux and macOS; SQL scripts (sqlcmd) on Windows and Linux
- Custom SqlPackage arguments
- Separate SqlPackage and sqlcmd argument inputs

## Usage

### Deploy a DACPAC

In the pipeline editor:

![SqlPackage Publisher configured to deploy a DACPAC file](images/sql-dacpac-deployment.png)

In YAML:

```yaml
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(System.DefaultWorkingDirectory)/**/*.dacpac'
    targetMethod: server
    serverName: '$(sqlServer)'
    databaseName: '$(sqlDatabase)'
    authenticationType: entraIntegrated
    azureSubscription: 'MyAzureRMServiceConnection'
```

### Execute a SQL Script File

In the pipeline editor:

![SqlPackage Publisher configured to run a SQL script file](images/sql-file-deployment.png)

In YAML:

```yaml
- task: SqlPackagePublisher@2
  inputs:
    taskNameSelector: SqlTask
    sqlFile: '$(Build.SourcesDirectory)/Database/seed.sql'
    targetMethod: server
    serverName: '$(sqlServer)'
    databaseName: '$(sqlDatabase)'
    authenticationType: windowsAuthentication
    sqlAdditionalArguments: '-t 300'
```

Windows Authentication uses the account the agent runs as, so it suits self-hosted Windows agents joined to your domain.

### Execute Inline SQL

In the pipeline editor:

![SqlPackage Publisher configured to run an inline SQL script](images/sql-script-deployment.png)

In YAML:

```yaml
- task: SqlPackagePublisher@2
  inputs:
    taskNameSelector: InlineSqlTask
    sqlInline: |
      IF OBJECT_ID('dbo.SeedStatus') IS NULL
      BEGIN
        CREATE TABLE dbo.SeedStatus (Id int NOT NULL);
      END
      GO
    serverName: '$(sqlServer)'
    databaseName: '$(sqlDatabase)'
    authenticationType: sqlServerAuthentication
    sqlUsername: '$(sqlUser)'
    sqlPassword: '$(sqlPassword)'
    inlineAdditionalArguments: '-t 300'
```

SQL script modes run `sqlcmd` (the cross-platform go-sqlcmd executable), which the task downloads automatically (newest release by default, or the version set by `sqlCmdVersionSpec` when `versionType` is `specific`). Script arguments use sqlcmd options; DACPAC `additionalArguments` continue to use SqlPackage options.

### Using Entra Integrated Authentication (Service Connection)

```yaml
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(System.DefaultWorkingDirectory)/**/*.dacpac'
    serverName: '$(SqlServer)'
    databaseName: '$(DatabaseName)'
    authenticationType: 'entraIntegrated'
    azureSubscription: 'MyAzureServiceConnection'
```

### Using SQL Server Authentication

```yaml
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(System.DefaultWorkingDirectory)/**/*.dacpac'
    serverName: '$(SqlServer)'
    databaseName: '$(DatabaseName)'
    authenticationType: 'sqlServerAuthentication'
    sqlUsername: '$(SqlUser)'
    sqlPassword: '$(SqlPassword)'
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

## Development

```bash
npm install
npm run build
npm test
npm run package
```

## License

MIT
