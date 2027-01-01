import * as tl from 'azure-pipelines-task-lib/task';
import * as path from 'path';
import * as fs from 'fs';
import { installDirectory as installIntoDirectory } from './installUtils';

/**
 * Describes one downloadable tool (SqlPackage, sqlcmd) to the shared provisioning flow.
 * T is what "resolving online" returns: at least the concrete version, plus whatever the
 * download needs (URL, asset).
 */
export interface ToolDefinition<T extends { version: string }> {
    name: string;
    executableName(): string;
    /** True for a spec that names exactly one build (e.g. 170.2.70.1 or 1.8.0). */
    isFullVersion(spec: string): boolean;
    /** True when a concrete version satisfies a partial spec such as 170 or 170.2. */
    matches(version: string, spec: string): boolean;
    /** Asks the release source for the newest version that satisfies the spec ('latest' included). */
    resolve(spec: string): Promise<T>;
    /** Downloads and extracts the release; returns the path of the executable inside the extraction. */
    download(resolved: T): Promise<string>;
    /** Runs on the staging folder before it becomes visible (e.g. chmod). */
    prepare?(stagingDirectory: string): void;
}

export function compareVersions(a: string, b: string): number {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const diff = (pa[i] || 0) - (pb[i] || 0);
        if (diff !== 0) return diff;
    }
    return 0;
}

/** The folder that holds <root>/<Tool>/<version>/: the install directory, or the agent tool cache. */
export function getToolRoot(installDirectory?: string): string {
    if (installDirectory) {
        return path.resolve(installDirectory);
    }
    const toolsDirectory = tl.getVariable('Agent.ToolsDirectory') || process.env['AGENT_TOOLSDIRECTORY'];
    if (!toolsDirectory) {
        throw new Error("The agent tools directory is not set (Agent.ToolsDirectory). Set the 'Install Directory' input to choose where the tool is installed.");
    }
    return toolsDirectory;
}

function listInstalledVersions(toolDirectory: string, executableName: string): string[] {
    try {
        return fs.readdirSync(toolDirectory).filter(name =>
            /^\d+(\.\d+)*$/.test(name) && fs.existsSync(path.join(toolDirectory, name, executableName)));
    } catch {
        return [];
    }
}

/**
 * Makes sure a version of the tool that satisfies `versionSpec` is installed in
 * <root>/<Tool>/<version>/ and returns that folder. The root is the agent tool cache, or the
 * install directory when one is given; the flow is the same for both.
 *
 *  - 'latest': always asks the release source for the newest version, and installs it when
 *    that exact version is not there yet.
 *  - A specific version, checkForNewer on (default): always asks the release source for the
 *    newest version that matches the spec and installs it only when it is not there yet, so an
 *    older installed match never keeps an outdated version in use. A full version cannot have a
 *    newer match, so an installed copy of it is used without a check.
 *  - A specific version, checkForNewer off: an installed match is used as is, with no network
 *    call (a partial spec uses the highest installed match); otherwise the newest matching
 *    release is downloaded.
 *  - forceRedownload: always resolves online and replaces the installed copy.
 */
export async function provisionTool<T extends { version: string }>(
    tool: ToolDefinition<T>,
    versionSpec: string,
    forceRedownload: boolean,
    installDirectory?: string,
    checkForNewer = true
): Promise<string> {
    const toolDirectory = path.join(getToolRoot(installDirectory), tool.name);
    const executableName = tool.executableName();
    const versionDirectory = (version: string) => path.join(toolDirectory, version);
    const isInstalled = (version: string) => fs.existsSync(path.join(versionDirectory(version), executableName));
    const reuse = (version: string) => {
        console.log(`${tool.name} ${version} found in: ${versionDirectory(version)}`);
        return versionDirectory(version);
    };

    if (!forceRedownload && versionSpec !== 'latest') {
        if (tool.isFullVersion(versionSpec)) {
            if (isInstalled(versionSpec)) {
                return reuse(versionSpec);
            }
        } else if (!checkForNewer) {
            const best = listInstalledVersions(toolDirectory, executableName)
                .filter(version => tool.matches(version, versionSpec))
                .sort((x, y) => compareVersions(y, x))[0];
            if (best) {
                return reuse(best);
            }
        }
    }

    const resolved = await tool.resolve(versionSpec);
    if (!forceRedownload && isInstalled(resolved.version)) {
        return reuse(resolved.version);
    }

    if (forceRedownload && isInstalled(resolved.version)) {
        console.log(`Force redownload: replacing ${tool.name} ${resolved.version}.`);
    }
    const executablePath = await tool.download(resolved);
    installIntoDirectory(
        path.dirname(executablePath),
        versionDirectory(resolved.version),
        executableName,
        tool.prepare,
        forceRedownload
    );
    console.log(`${tool.name} ${resolved.version} installed in: ${versionDirectory(resolved.version)}`);
    return versionDirectory(resolved.version);
}
