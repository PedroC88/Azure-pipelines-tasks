# Azure DevOps Pipelines Tasks
This project hosts custom extensions for Azure DevOps pipelines, and it includes the extensions below. Each task has a small README inside and complete documentation for each one is available under the /docs directory.

This project is licensed under the [MIT License](LICENSE).

## SqlPackage.Publisher
This extension deploys a DACPAC with SqlPackage, or runs SQL script files and inline SQL with `sqlcmd`. The task has a UI and YAML parameters similar to the Microsoft Sql Deployment task to make it easy to transition from that task to this one, however they don't work the same.

**Why?** The standard SQL deployment task expects a SqlPackage version that was provisioned beforehand at a specific location. That is fine on Microsoft-hosted agents and on self-hosted agents with the software preinstalled, but in environments with a limited number of self-hosted agents that must build and deploy many different kinds of applications, keeping the preinstalled footprint small is important to avoid software version compatibility errors. This task lets a repository provision the version of SqlPackage (or sqlcmd) it needs when its pipeline runs, without affecting any other repository that runs on the same agents.

The task provisions the tool it needs by itself (SqlPackage for DACPACs, sqlcmd for scripts), so no separate installer task is required. Tools are stored in the agent tools cache, or in a per-version folder under `installDirectory`, and are only added to the PATH of the pipeline job that runs the task; nothing is installed system-wide. Use the advanced inputs `sqlPackageVersionSpec`, `sqlCmdVersionSpec`, `checkLatest` and `installDirectory` to pin versions or control where tools are installed.

The SqlPackage Installer and SqlCmd Installer tasks were retired in favour of this behaviour (Publisher 2.0.0). See [the Publisher README](src/Services/Task.SqlPackage.Publisher/README.md) and the [docs](docs/Task.SqlPackage.Publisher) for details.
