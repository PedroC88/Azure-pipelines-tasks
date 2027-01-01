# Security Policy

## Supported versions

Security fixes are released for the latest major version of the extension (`SqlPackagePublisher@2`). Earlier major versions, including the retired SqlPackage Installer and SqlCmd Installer tasks, receive no fixes.

## Reporting a vulnerability

**Please do not open a public issue for a security problem.** Report it privately through GitHub:

1. Open the [Security tab](https://github.com/PedroC88/Azure-pipelines-tasks/security) of this repository.
2. Choose **Report a vulnerability**, or go directly to <https://github.com/PedroC88/Azure-pipelines-tasks/security/advisories/new>.

Please include:

- What the problem is and where it is (the task input, file or workflow involved).
- The task version (`SqlPackagePublisher@2`, and the version shown in the pipeline log).
- Steps to reproduce, or a short proof of concept.
- The impact you see, for example leaked credentials, command injection, or an untrusted download being run.

Remove real credentials, tokens and connection strings from anything you send.

## What to expect

- The report is acknowledged within 5 business days, as in the [support policy](SUPPORT.md).
- You will be told whether it is accepted as a vulnerability, and kept informed while it is fixed.
- A fix is released as a new version of the extension, on a best-effort basis since the project is maintained by one person. Accepted reports are published as a GitHub security advisory, with credit to the reporter unless you prefer not to be named.
- Please keep the details private until the fix is released.

## Scope

In scope:

- The task code and the way it handles inputs, secrets and connection strings.
- The tools it downloads (SqlPackage and sqlcmd) and how they are downloaded, verified and run.
- The build and publish workflows in `.github/`.

Out of scope:

- Vulnerabilities in SqlPackage, sqlcmd, Azure DevOps or the Marketplace themselves. Report those to Microsoft.
- Issues that need an attacker to already control the pipeline definition or the agent.
- Findings in development-only dependencies that are not part of the published extension.
