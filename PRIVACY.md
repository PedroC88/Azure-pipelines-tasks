# Privacy Policy

This policy applies to the **SqlPackage Publisher** Azure DevOps extension (publisher `PedroC88`).

## Summary

The extension does not collect, store, or transmit any data to its author or to any third party operated by its author. It has no telemetry, analytics, or crash reporting.

## What the task does with your data

The task runs entirely on your own Azure Pipelines agent, inside your pipeline job.

- **Database connection details and credentials** (server, database, user name, password, connection string, service connection) are used only to build the command line and environment for `SqlPackage` or `sqlcmd` on the agent, and are sent only to the database server or Microsoft Entra ID endpoint you configured. Secrets are masked in pipeline logs.
- **DACPAC files, publish profiles and SQL scripts** are read from the agent and handed to `SqlPackage` or `sqlcmd`. They are not uploaded anywhere by this extension.

## Network requests made by the task

The task makes these requests from the agent:

| When | Destination | Purpose |
|------|-------------|---------|
| The tool is not already in the agent's tool cache or install directory | `api.github.com` and GitHub release downloads for `microsoft/DacFx` (SqlPackage) or `microsoft/go-sqlcmd` (sqlcmd); `aka.ms` for the SqlPackage fallback download | Find and download the requested version of SqlPackage or sqlcmd |
| Entra Integrated authentication with a service connection | The Microsoft Entra ID token endpoint for your tenant (for example `login.microsoftonline.com`), or the Azure instance metadata service (`169.254.169.254`) for managed identity | Obtain an access token for Azure SQL |

No other network requests are made by the extension itself. Requests to your SQL server are made by `SqlPackage` or `sqlcmd`, which are Microsoft products governed by Microsoft's own terms.

## Third-party software

The extension downloads SqlPackage and sqlcmd from Microsoft's official GitHub repositories. Their licenses and privacy terms are set by Microsoft.

## Changes

Any change to this policy is published in this file and in the repository history.

## Contact

Open an issue at <https://github.com/PedroC88/Azure-pipelines-tasks/issues>.
