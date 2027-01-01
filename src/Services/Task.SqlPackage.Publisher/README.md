# SqlPackage Publisher Task

Azure Pipelines task to deploy SQL Server DACPAC files using SqlPackage or execute SQL scripts using sqlcmd. Cross-platform support for Windows, Linux, and macOS agents.

## Why this task?

The standard SQL deployment task that ships with Azure DevOps expects a SqlPackage version that was provisioned beforehand, at a specific location on the agent. That works well on Microsoft-hosted agents and on self-hosted agents with the software preinstalled. It works less well in environments with a limited number of self-hosted agents that have to build and deploy many different kinds of applications. There, every piece of preinstalled software is one more thing that can conflict with what another team needs, so keeping the preinstalled footprint small reduces errors caused by software version compatibility.

This task lets you deploy database projects (DACPACs) or run SQL scripts with sqlcmd **without preinstalling anything**. Each repository provisions the exact version of SqlPackage or sqlcmd it needs, when its pipeline runs, without affecting any other repository that uses the same agents:

- Tools are downloaded on demand and kept in the agent tools cache (or in a per-version folder under `installDirectory`), so a version is downloaded once per agent and reused afterwards.
- A tool is only added to the PATH of the pipeline job that runs the task. Nothing is installed system-wide, so two pipelines on the same agent can use different versions side by side.
- Pin an exact version (for example `sqlPackageVersionSpec: '170.2.70.1'`) for repeatable deployments, or use `latest`.

## Features

- Deploy DACPAC files to SQL Server databases
- Execute SQL script files or inline SQL
- Multiple authentication methods (Windows, SQL Server, Azure AD, Entra Integrated via Service Connections)
- Support for publish profiles
- Cross-platform (Windows, Linux, macOS)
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
    serverName: '$(SqlServer)'
    databaseName: '$(DatabaseName)'
    authenticationType: sqlServerAuthentication
    sqlUsername: '$(SqlUser)'
    sqlPassword: '$(SqlPassword)'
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
    serverName: '$(SqlServer)'
    databaseName: '$(DatabaseName)'
    authenticationType: sqlServerAuthentication
    sqlUsername: '$(SqlUser)'
    sqlPassword: '$(SqlPassword)'
    sqlAdditionalArguments: '-t 300'
```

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
    serverName: '$(SqlServer)'
    databaseName: '$(DatabaseName)'
    authenticationType: sqlServerAuthentication
    sqlUsername: '$(SqlUser)'
    sqlPassword: '$(SqlPassword)'
    inlineAdditionalArguments: '-t 300'
```

SQL script modes run `sqlcmd` (the cross-platform go-sqlcmd executable), which the task downloads automatically (version set by `sqlCmdVersionSpec`, default `latest`). Script arguments use sqlcmd options; DACPAC `additionalArguments` continue to use SqlPackage options.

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

## Development

```bash
npm install
npm run build
npm test
npm run package
```

## License

MIT
