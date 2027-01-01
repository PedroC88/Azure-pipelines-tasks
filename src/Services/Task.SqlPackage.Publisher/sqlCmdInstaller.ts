import * as tl from 'azure-pipelines-task-lib/task';
import * as tr from 'azure-pipelines-tool-lib/tool';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';

const toolName = 'SqlCmd';
const releasesUrl = 'https://api.github.com/repos/microsoft/go-sqlcmd/releases?per_page=100';

interface ReleaseAsset {
    name: string;
    browser_download_url: string;
}

interface SqlCmdRelease {
    tag_name: string;
    prerelease: boolean;
    assets: ReleaseAsset[];
}

function getPlatform(): string {
    return os.platform();
}

function getArch(): string {
    return os.arch();
}

function getExecutableName(platform: string): string {
    if (platform === 'win32') {
        return 'sqlcmd.exe';
    }
    if (platform === 'linux') {
        return 'sqlcmd';
    }
    throw new Error(`Unsupported platform: ${platform}. SqlCmdInstaller supports Windows and Linux.`);
}

function getAssetName(platform: string, arch: string): string {
    const assetPlatform = platform === 'win32' ? 'windows' : platform;
    const assetArch = arch === 'x64' ? 'amd64' : arch;
    if ((platform !== 'win32' && platform !== 'linux') || !['amd64', 'arm64'].includes(assetArch)) {
        throw new Error(`Unsupported platform or architecture: ${platform} ${arch}. SqlCmdInstaller supports Windows and Linux x64/arm64.`);
    }
    return `sqlcmd-${assetPlatform}-${assetArch}.${platform === 'win32' ? 'zip' : 'tar.bz2'}`;
}

export function isVersionSpecMatch(version: string, versionSpec: string): boolean {
    const versionParts = version.split('.');
    const specParts = versionSpec.split('.');
    return specParts.every((part, index) => versionParts[index] === part);
}

async function getAvailableReleases(): Promise<SqlCmdRelease[]> {
    const releaseFile = await tr.downloadTool(releasesUrl);
    const content = fs.readFileSync(releaseFile, 'utf8');
    const releases: SqlCmdRelease[] = JSON.parse(content);
    return releases.filter(release => !release.prerelease);
}

function findAsset(releases: SqlCmdRelease[], versionSpec: string, platform: string, arch: string): {
    version: string;
    asset: ReleaseAsset;
} | undefined {
    const assetName = getAssetName(platform, arch);
    for (const release of releases) {
        const version = release.tag_name.replace(/^v/, '');
        if (versionSpec !== 'latest' && !isVersionSpecMatch(version, versionSpec)) {
            continue;
        }
        const asset = release.assets.find(candidate => candidate.name === assetName);
        if (asset) {
            return { version, asset };
        }
    }
    return undefined;
}

function findExecutable(rootPath: string, executableName: string): string | undefined {
    const executablePath = path.join(rootPath, executableName);
    if (fs.existsSync(executablePath)) {
        return executablePath;
    }

    for (const entry of fs.readdirSync(rootPath)) {
        const entryPath = path.join(rootPath, entry);
        if (fs.statSync(entryPath).isDirectory()) {
            const found = findExecutable(entryPath, executableName);
            if (found) {
                return found;
            }
        }
    }
    return undefined;
}

async function downloadSqlCmd(match: { version: string; asset: ReleaseAsset }): Promise<string> {
    const platform = getPlatform();
    const executableName = getExecutableName(platform);

    console.log(`Downloading SqlCmd version ${match.version} from ${match.asset.browser_download_url}`);
    const downloadPath = await tr.downloadTool(match.asset.browser_download_url);
    const extractedPath = platform === 'win32'
        ? await tr.extractZip(downloadPath)
        : await tr.extractTar(downloadPath);
    const executablePath = findExecutable(extractedPath, executableName);
    if (!executablePath) {
        throw new Error(`SqlCmd executable '${executableName}' was not found in the downloaded release.`);
    }

    if (platform !== 'win32') {
        fs.chmodSync(executablePath, 0o755);
    }
    return executablePath;
}

async function resolveRelease(versionSpec: string): Promise<{ version: string; asset: ReleaseAsset }> {
    const platform = getPlatform();
    const arch = getArch();
    const releases = await getAvailableReleases();
    const match = findAsset(releases, versionSpec, platform, arch);
    if (!match) {
        throw new Error(`No SqlCmd release matching '${versionSpec}' was found for ${platform} ${arch}.`);
    }
    return match;
}

async function acquireSqlCmd(versionSpec: string, checkLatest: boolean): Promise<string> {
    const arch = getArch();

    if (!checkLatest && /^\d+(?:\.\d+)*$/.test(versionSpec)) {
        const cachedPath = tr.findLocalTool(toolName, versionSpec, arch);
        if (cachedPath) {
            console.log(`SqlCmd version ${versionSpec} is already cached at: ${cachedPath}`);
            return cachedPath;
        }
    }

    const match = await resolveRelease(versionSpec);

    const cachedPath = tr.findLocalTool(toolName, match.version, arch);
    if (cachedPath) {
        console.log(`SqlCmd version ${match.version} is already cached at: ${cachedPath}`);
        return cachedPath;
    }

    const executablePath = await downloadSqlCmd(match);
    const toolPath = await tr.cacheDir(path.dirname(executablePath), toolName, match.version, arch);
    console.log(`SqlCmd version ${match.version} has been cached at: ${toolPath}`);
    return toolPath;
}

function copyDirectory(src: string, dest: string): void {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
        const srcPath = path.join(src, entry);
        const destPath = path.join(dest, entry);
        if (fs.statSync(srcPath).isDirectory()) {
            copyDirectory(srcPath, destPath);
        } else {
            fs.copyFileSync(srcPath, destPath);
        }
    }
}

// Installs into <installDirectory>/<version>/ so each release has its own folder.
async function acquireSqlCmdInDirectory(versionSpec: string, installDirectory: string): Promise<string> {
    const platform = getPlatform();
    const executableName = getExecutableName(platform);

    // A fully specified release (x.y.z) can be checked without any network call.
    let match: { version: string; asset: ReleaseAsset } | undefined;
    let version: string;
    if (/^\d+\.\d+\.\d+$/.test(versionSpec)) {
        version = versionSpec;
    } else {
        match = await resolveRelease(versionSpec);
        version = match.version;
    }

    const versionDirectory = path.join(installDirectory, version);
    if (fs.existsSync(path.join(versionDirectory, executableName))) {
        console.log(`SqlCmd ${version} found in: ${versionDirectory}`);
        return versionDirectory;
    }

    if (!match) {
        match = await resolveRelease(versionSpec);
    }

    const executablePath = await downloadSqlCmd(match);
    copyDirectory(path.dirname(executablePath), versionDirectory);
    if (platform !== 'win32') {
        fs.chmodSync(path.join(versionDirectory, executableName), 0o755);
    }
    return versionDirectory;
}

/**
 * Makes sqlcmd available on PATH. Uses the agent tool cache, or
 * <installDirectory>/SqlCmd/<version>/ when an install directory is given.
 * Returns the folder that contains the sqlcmd executable.
 */
export async function ensureSqlCmd(versionSpec: string, checkLatest: boolean, installDirectory?: string): Promise<string> {
    const spec = (versionSpec || 'latest').trim() || 'latest';

    let toolPath: string;
    if (installDirectory) {
        const root = path.resolve(installDirectory);
        toolPath = await acquireSqlCmdInDirectory(spec, path.join(root, toolName));
    } else {
        toolPath = await acquireSqlCmd(spec, checkLatest);
    }

    tr.prependPath(toolPath);
    tl.setVariable('SqlCmdRoot', toolPath);
    console.log(`SqlCmd is ready at: ${toolPath}`);
    return toolPath;
}
