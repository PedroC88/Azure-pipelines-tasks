# Usage Examples

## Basic Usage

### Execute a SQL Script File

```yaml
steps:
- task: SqlPackagePublisher@2
  inputs:
    taskNameSelector: SqlTask
    sqlFile: '$(Build.SourcesDirectory)/Database/seed.sql'
    serverName: '$(sqlServer)'
    databaseName: '$(sqlDatabase)'
    authenticationType: 'windowsAuthentication'
    sqlAdditionalArguments: '-t 300'
```

### Execute Inline SQL

```yaml
steps:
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
    authenticationType: 'sqlServerAuthentication'
    sqlUsername: '$(sqlUser)'
    sqlPassword: '$(sqlPassword)'
    inlineAdditionalArguments: '-t 300'
```

SQL script modes download `sqlcmd` automatically (newest release by default, or the version set by `sqlCmdVersionSpec` when `versionType` is `specific`). The script-specific argument inputs use sqlcmd options; the existing `additionalArguments` input remains for SqlPackage DACPAC deployments.

### Deploy with Windows Authentication
```yaml
steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    targetMethod: 'server'
    serverName: 'myserver'
    databaseName: 'MyDatabase'
    authenticationType: 'windowsAuthentication'
```

### Deploy with SQL Authentication
```yaml
steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    targetMethod: 'server'
    serverName: 'myserver.database.windows.net'
    databaseName: 'MyDatabase'
    authenticationType: 'sqlServerAuthentication'
    sqlUsername: 'sqladmin'
    sqlPassword: '$(SqlPassword)'  # Use secret variable
```

### Deploy with Entra Integrated Authentication (Azure Service Connection)
```yaml
steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    targetMethod: 'server'
    serverName: 'myserver.database.windows.net'
    databaseName: 'MyDatabase'
    authenticationType: 'entraIntegrated'
    azureSubscription: 'MyAzureRMServiceConnection'
```

### Deploy with Azure AD Authentication (Integrated)
```yaml
steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    targetMethod: 'server'
    serverName: 'myserver.database.windows.net'
    databaseName: 'MyDatabase'
    authenticationType: 'azureActiveDirectory'
```

### Deploy with Connection String
```yaml
steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    targetMethod: 'connectionString'
    connectionString: 'Server=myserver;Database=MyDatabase;User Id=sa;Password=$(SqlPassword)'
```

---

## Common Scenarios

### Pin the SqlPackage version
The task downloads the SqlPackage version you ask for, so no installer step is needed. `latest` is the default.
```yaml
steps:
- task: SqlPackagePublisher@2
  displayName: 'Deploy Database'
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    serverName: '$(DatabaseServer)'
    databaseName: '$(DatabaseName)'
    authenticationType: 'sqlServerAuthentication'
    sqlUsername: '$(DatabaseUser)'
    sqlPassword: '$(DatabasePassword)'
    versionType: specific
    sqlPackageVersionSpec: '170.2.70.1'   # exact build; '170' or '170.2' pick the newest matching build
```

How the version is chosen:

| Version | Every run |
|---|---|
| `latest` (default) | Asks GitHub for the newest release and downloads it only when that version is not installed yet. |
| `specific`, complete version (`170.2.70.1`) | Uses the installed copy with no network call, or downloads that exact version if it is missing. |
| `specific`, partial version (`170`, `170.2`), `checkForNewerMatch` on (default) | Asks GitHub for the newest release that starts with the version and downloads it only when it is newer than what is installed. |
| `specific`, partial version, `checkForNewerMatch` off | Uses the highest installed match with no network call, or downloads the newest match when none is installed. An older match can stay in use. |

`forceRedownload` replaces the installed copy in every case.

### Pin the sqlcmd version for SQL scripts
```yaml
steps:
- task: SqlPackagePublisher@2
  inputs:
    taskNameSelector: SqlTask
    sqlFile: '$(Build.SourcesDirectory)/Database/seed.sql'
    serverName: '$(DatabaseServer)'
    databaseName: '$(DatabaseName)'
    authenticationType: 'sqlServerAuthentication'
    sqlUsername: '$(SqlUser)'
    sqlPassword: '$(SqlPassword)'
    versionType: specific
    sqlCmdVersionSpec: '1.8.0'   # or '1.8' or '1' for the newest matching release
```

### Keep tools in a persistent folder (self-hosted agents)
By default tools live in the agent tool cache. Set `installDirectory` to keep them in a folder you control instead. It works exactly like the tool cache: each build gets its own subfolder, `<installDirectory>/SqlPackage/<version>` or `<installDirectory>/SqlCmd/<version>`, so different versions never collide, and that folder is added to PATH for the job.
```yaml
steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    serverName: 'myserver'
    databaseName: 'MyDatabase'
    authenticationType: 'windowsAuthentication'
    versionType: specific
    sqlPackageVersionSpec: '170.2.70.1'
    installDirectory: 'D:\agent-tools'
```

### Track the newest release of a major version
With a partial version, the newest matching release is used and downloaded once, for example `170` moves from `170.2.70.1` to `170.2.70.2` when that is published, but never to a `171`.
```yaml
steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    serverName: 'myserver'
    databaseName: 'MyDatabase'
    authenticationType: 'windowsAuthentication'
    versionType: specific
    sqlPackageVersionSpec: '170'
    # checkForNewerMatch: true is the default; set it to false to keep whatever 170.x is installed
```

### Repair a damaged install
`forceRedownload` always resolves the version online and replaces the installed copy, for example after a corrupted download. It works with `latest` and with specific versions, and defaults to false.
```yaml
steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    serverName: 'myserver'
    databaseName: 'MyDatabase'
    authenticationType: 'windowsAuthentication'
    versionType: specific
    sqlPackageVersionSpec: '170.2.70.1'
    forceRedownload: true
```

### Deploy with Publish Profile
```yaml
steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    serverName: 'myserver'
    databaseName: 'MyDatabase'
    authenticationType: 'windowsAuthentication'
    publishProfile: '$(Build.SourcesDirectory)/Database.publish.xml'
```

### Deploy with Additional Arguments
```yaml
steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    serverName: 'myserver'
    databaseName: 'MyDatabase'
    authenticationType: 'windowsAuthentication'
    additionalArguments: |
      /p:BlockOnPossibleDataLoss=false
      /p:DropObjectsNotInSource=true
      /p:IgnorePermissions=true
```

---

## CI/CD Pipeline

### Complete Database Deployment
```yaml
trigger:
- main

pool:
  vmImage: 'windows-latest'

variables:
  DatabaseServer: 'myserver.database.windows.net'
  DatabaseName: 'MyDatabase'

steps:
- task: DotNetCoreCLI@2
  displayName: 'Build Database Project'
  inputs:
    command: 'build'
    projects: '**/Database.sqlproj'

- task: SqlPackagePublisher@2
  displayName: 'Deploy Database'
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database/bin/Debug/Database.dacpac'
    targetMethod: 'server'
    serverName: '$(DatabaseServer)'
    databaseName: '$(DatabaseName)'
    authenticationType: 'sqlServerAuthentication'
    sqlUsername: '$(DatabaseUser)'
    sqlPassword: '$(DatabasePassword)'
```

---

## Multi-Stage Deployment

### Deploy to Multiple Environments
```yaml
stages:
- stage: Build
  displayName: 'Build Stage'
  jobs:
  - job: BuildDatabase
    steps:
    - task: DotNetCoreCLI@2
      inputs:
        command: 'build'
        projects: '**/Database.sqlproj'

    - task: PublishBuildArtifacts@1
      inputs:
        PathtoPublish: '$(Build.SourcesDirectory)/Database/bin/Debug'
        ArtifactName: 'database'

- stage: DeployDev
  displayName: 'Deploy to Development'
  dependsOn: Build
  jobs:
  - deployment: DeployDatabase
    environment: 'Development'
    strategy:
      runOnce:
        deploy:
          steps:
          - task: SqlPackagePublisher@2
            inputs:
              dacpacFile: '$(Pipeline.Workspace)/database/Database.dacpac'
              serverName: '$(DevServer)'
              databaseName: '$(DevDatabase)'
              authenticationType: 'sqlServerAuthentication'
              sqlUsername: '$(DevUser)'
              sqlPassword: '$(DevPassword)'

- stage: DeployQA
  displayName: 'Deploy to QA'
  dependsOn: DeployDev
  jobs:
  - deployment: DeployDatabase
    environment: 'QA'
    strategy:
      runOnce:
        deploy:
          steps:
          - task: SqlPackagePublisher@2
            inputs:
              dacpacFile: '$(Pipeline.Workspace)/database/Database.dacpac'
              serverName: '$(QAServer)'
              databaseName: '$(QADatabase)'
              authenticationType: 'sqlServerAuthentication'
              sqlUsername: '$(QAUser)'
              sqlPassword: '$(QAPassword)'

- stage: DeployProd
  displayName: 'Deploy to Production'
  dependsOn: DeployQA
  jobs:
  - deployment: DeployDatabase
    environment: 'Production'
    strategy:
      runOnce:
        deploy:
          steps:
          - task: SqlPackagePublisher@2
            inputs:
              dacpacFile: '$(Pipeline.Workspace)/database/Database.dacpac'
              serverName: '$(ProdServer)'
              databaseName: '$(ProdDatabase)'
              authenticationType: 'azureActiveDirectory'
              additionalArguments: |
                /p:BlockOnPossibleDataLoss=true
                /p:BackupDatabaseBeforeChanges=true
```

---

## Advanced Configuration

### Conditional Deployment
```yaml
- task: SqlPackagePublisher@2
  condition: and(succeeded(), eq(variables['Build.SourceBranch'], 'refs/heads/main'))
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    serverName: '$(ProductionServer)'
    databaseName: '$(ProductionDatabase)'
    authenticationType: 'azureActiveDirectory'
```

### Retry on Failure
```yaml
- task: SqlPackagePublisher@2
  retryCountOnTaskFailure: 3
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    serverName: '$(DatabaseServer)'
    databaseName: '$(DatabaseName)'
    authenticationType: 'sqlServerAuthentication'
    sqlUsername: '$(DatabaseUser)'
    sqlPassword: '$(DatabasePassword)'
```

### Continue on Error
```yaml
- task: SqlPackagePublisher@2
  continueOnError: true
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    serverName: '$(DatabaseServer)'
    databaseName: '$(DatabaseName)'
    authenticationType: 'windowsAuthentication'
```

---

## Cross-Platform

### Windows Agent
```yaml
pool:
  vmImage: 'windows-latest'

steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    serverName: 'myserver'
    databaseName: 'MyDatabase'
    authenticationType: 'windowsAuthentication'
```

### Linux Agent
```yaml
pool:
  vmImage: 'ubuntu-latest'

steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    serverName: 'myserver.database.windows.net'
    databaseName: 'MyDatabase'
    authenticationType: 'sqlServerAuthentication'
    sqlUsername: '$(DatabaseUser)'
    sqlPassword: '$(DatabasePassword)'
```

### macOS Agent
DACPAC deployments work on macOS agents. SQL script modes (sqlcmd) are not supported on macOS.
```yaml
pool:
  vmImage: 'macOS-latest'

steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    serverName: 'myserver.database.windows.net'
    databaseName: 'MyDatabase'
    authenticationType: 'sqlServerAuthentication'
    sqlUsername: '$(DatabaseUser)'
    sqlPassword: '$(DatabasePassword)'
```

---

## Variable Groups

### Using Library Variables
```yaml
variables:
- group: DatabaseCredentials-Dev

steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    serverName: '$(DB_Server)'
    databaseName: '$(DB_Name)'
    authenticationType: 'sqlServerAuthentication'
    sqlUsername: '$(DB_User)'
    sqlPassword: '$(DB_Password)'
```

### Environment-Specific Variables
```yaml
variables:
- ${{ if ne(variables['Build.SourceBranchName'], 'main') }}:
  - group: DatabaseCredentials-Dev
- ${{ if eq(variables['Build.SourceBranchName'], 'main') }}:
  - group: DatabaseCredentials-Prod

steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
    serverName: '$(DB_Server)'
    databaseName: '$(DB_Name)'
    authenticationType: 'sqlServerAuthentication'
    sqlUsername: '$(DB_User)'
    sqlPassword: '$(DB_Password)'
```

---

## Best Practices

### 1. Always Use Secret Variables
```yaml
variables:
  DatabasePassword: $(SecretPassword)  # Mark as secret in pipeline

steps:
- task: SqlPackagePublisher@2
  inputs:
    sqlPassword: '$(DatabasePassword)'
```

### 2. Enable Debug for Troubleshooting
```yaml
variables:
  System.Debug: true

steps:
- task: SqlPackagePublisher@2
  inputs:
    dacpacFile: '$(Build.SourcesDirectory)/Database.dacpac'
```

### 3. Use Publish Profiles for Complex Deployments
Store deployment settings in `.publish.xml` instead of pipeline YAML.

### 4. Validate DACPAC Before Deployment
```yaml
- script: |
    sqlpackage /Action:DeployReport \
      /SourceFile:Database.dacpac \
      /TargetServerName:$(Server) \
      /TargetDatabaseName:$(Database) \
      /OutputPath:deploy-report.xml
  displayName: 'Generate Deploy Report'

- task: SqlPackagePublisher@2
  displayName: 'Deploy Database'
```

### 5. Backup Before Production Deployments
```yaml
- task: SqlPackagePublisher@2
  inputs:
    additionalArguments: |
      /p:BackupDatabaseBeforeChanges=true
      /p:BlockOnPossibleDataLoss=true
```
