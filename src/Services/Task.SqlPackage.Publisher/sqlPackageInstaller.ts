import * as tl from 'azure-pipelines-task-lib/task';
import * as tr from 'azure-pipelines-tool-lib/tool';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';

const toolName = 'SqlPackage';

// SqlPackage download URLs - Direct links to zip packages
const downloadUrls: { [key: string]: string } = {
    'win32': 'https://aka.ms/sqlpackage-windows', // Windows x64 zip
    'linux': 'https://aka.ms/sqlpackage-linux', // Linux x64 zip
    'darwin': 'https://aka.ms/sqlpackage-macos'  // macOS x64 zip
};

interface SqlPackageVersion {
    version: string;
    downloadUrl: string;
    fileName: string;
}

async function getAvailableVersions(): Promise<SqlPackageVersion[]> {
    const isDebug = tl.getVariable('System.Debug') === 'true';

    try {
        if (isDebug) console.log('Attempting to fetch versions from GitHub API...');
        const response = await tr.downloadTool('https://api.github.com/repos/microsoft/DacFx/releases');
        const content = fs.readFileSync(response, 'utf8');
        const releases = JSON.parse(content);

        if (isDebug) console.log(`Found ${releases.length} releases from GitHub API`);
        const versions: SqlPackageVersion[] = [];

        for (const release of releases) {
            if (!release.prerelease && release.assets && release.assets.length > 0) {
                const platform = getPlatform();
                const asset = findAssetForPlatform(release.assets, platform);

                if (asset) {
                    versions.push({
                        version: release.tag_name.replace('v', ''),
                        downloadUrl: asset.browser_download_url,
                        fileName: asset.name
                    });
                }
            }
        }

        if (isDebug) console.log(`Found ${versions.length} compatible versions from GitHub`);

        // If we found versions from GitHub, return them
        if (versions.length > 0) {
            return versions;
        }

        if (isDebug) console.log('No compatible versions found from GitHub, falling back to default versions');
        return getDefaultVersions();
    } catch (error) {
        if (isDebug) {
            console.log(`Failed to get versions from GitHub releases: ${error}`);
            console.log('Falling back to default versions');
        }
        return getDefaultVersions();
    }
}

interface GitHubAsset {
    name: string;
    browser_download_url: string;
}

function findAssetForPlatform(assets: GitHubAsset[], platform: string): GitHubAsset | undefined {
    const platformKeywords: { [key: string]: string[] } = {
        'win32': ['win', 'windows'],
        'linux': ['linux'],
        'darwin': ['osx', 'mac', 'darwin']
    };

    const keywords = platformKeywords[platform] || [];

    for (const asset of assets) {
        const name = asset.name.toLowerCase();
        if (keywords.some(keyword => name.includes(keyword))) {
            return asset;
        }
    }

    return undefined;
}

function getDefaultVersions(): SqlPackageVersion[] {
    const platform = getPlatform();
    const downloadUrl = downloadUrls[platform];

    if (!downloadUrl) {
        throw new Error(`Unsupported platform: ${platform}`);
    }

    const isDebug = tl.getVariable('System.Debug') === 'true';
    if (isDebug) console.log(`Using default SqlPackage version for platform: ${platform}`);

    return [
        {
            version: '170.2.70.1', // Updated to current latest version
            downloadUrl: downloadUrl,
            fileName: getFileNameForPlatform(platform)
        }
    ];
}

function getFileNameForPlatform(platform: string): string {
    switch (platform) {
        case 'win32':
            return 'sqlpackage-win-x64.zip';
        case 'linux':
            return 'sqlpackage-linux-x64.zip';
        case 'darwin':
            return 'sqlpackage-osx-x64.zip';
        default:
            throw new Error(`Unsupported platform: ${platform}`);
    }
}

function getPlatform(): string {
    return os.platform();
}

function getArch(): string {
    return os.arch();
}

export function findMatchingVersion(versions: SqlPackageVersion[], versionSpec: string): SqlPackageVersion | undefined {
    const isDebug = tl.getVariable('System.Debug') === 'true';

    if (versionSpec === 'latest') {
        return versions[0]; // First version is the latest
    }

    // Parse the version spec (e.g., "162", "162.0", "162.0.52")
    const specParts = versionSpec.split('.');

    if (isDebug) console.log(`Searching for versions matching spec: ${versionSpec}`);

    // Find all versions that match the specified parts
    const matches = versions.filter(v => {
        const versionParts = v.version.split('.');

        // Check if all specified parts match
        for (let i = 0; i < specParts.length; i++) {
            if (versionParts[i] !== specParts[i]) {
                return false;
            }
        }
        return true;
    });

    if (matches.length === 0) {
        if (isDebug) console.log(`No versions found matching: ${versionSpec}`);
        return undefined;
    }

    // Return the latest (first) matching version
    const matched = matches[0];
    if (isDebug) console.log(`Found matching version: ${matched.version}`);
    return matched;
}

// The tool cache requires semver folder names, so the 4th (build) segment of SqlPackage
// versions (e.g. 170.2.70.1) is stored as a semver prerelease ("170.2.70-1"). Truncating it
// would make different builds of the same 3-part version collide in the cache.
export function toCacheVersion(version: string): string {
    const parts = version.split('.');
    if (parts.length >= 4) {
        return `${parts[0]}.${parts[1]}.${parts[2]}-${parts[3]}`;
    }
    return parts.slice(0, 3).join('.');
}

function fromCacheVersion(cacheVersion: string): string {
    return cacheVersion.replace('-', '.');
}

function listCachedVersions(): string[] {
    const toolsDir = tl.getVariable('Agent.ToolsDirectory') || process.env['AGENT_TOOLSDIRECTORY'];
    if (!toolsDir) {
        return [];
    }
    const toolDir = path.join(toolsDir, toolName);
    try {
        return fs.readdirSync(toolDir).filter(name => /^\d+\.\d+\.\d+(-\d+)?$/.test(name));
    } catch {
        return [];
    }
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

function findCachedVersionMatchingSpec(versionSpec: string, arch: string): string {
    const isDebug = tl.getVariable('System.Debug') === 'true';

    if (versionSpec === 'latest') {
        // For 'latest', only check for exact 'latest' in cache
        return tr.findLocalTool(toolName, 'latest', arch);
    }

    const specParts = versionSpec.split('.');

    // Fully specified spec (3 or 4 parts): look up that exact build only
    if (specParts.length >= 3) {
        const toolPath = tr.findLocalTool(toolName, toCacheVersion(versionSpec), arch);
        if (toolPath && isDebug) console.log(`Found exact cache match: ${versionSpec}`);
        return toolPath || '';
    }

    // Partial spec (major or major.minor): pick the highest cached version whose leading parts match.
    const candidates = listCachedVersions()
        .map(fromCacheVersion)
        .filter(v => specParts.every((part, i) => v.split('.')[i] === part))
        .sort((x, y) => compareVersions(y, x));

    for (const candidate of candidates) {
        const toolPath = tr.findLocalTool(toolName, toCacheVersion(candidate), arch);
        if (toolPath) {
            if (isDebug) console.log(`Found cached version matching spec: ${candidate}`);
            return toolPath;
        }
    }

    return '';
}

async function resolveVersion(versionSpec: string): Promise<SqlPackageVersion> {
    const isDebug = tl.getVariable('System.Debug') === 'true';

    // Fetch available versions from GitHub to resolve the latest matching version
    console.log(`Fetching available SqlPackage versions...`);
    const versions = await getAvailableVersions();

    if (versions.length === 0) {
        throw new Error('No SqlPackage versions available. Unable to download from GitHub releases.');
    }

    if (isDebug) {
        console.log(`Available versions: ${versions.map(v => v.version).slice(0, 10).join(', ')}${versions.length > 10 ? '...' : ''}`);
    }

    // Find the matching version (latest that matches the spec)
    const matchedVersion = findMatchingVersion(versions, versionSpec);

    if (!matchedVersion) {
        const availableVersions = versions.map(v => v.version).slice(0, 5).join(', ');
        throw new Error(`No SqlPackage version matching '${versionSpec}' found. Available versions include: ${availableVersions}...`);
    }

    console.log(`Resolved version: ${matchedVersion.version}`);
    return matchedVersion;
}

// Downloads and extracts the given version; returns the path of the sqlpackage executable.
async function downloadAndExtract(matchedVersion: SqlPackageVersion): Promise<string> {
    const isDebug = tl.getVariable('System.Debug') === 'true';
    const downloadUrl = matchedVersion.downloadUrl;

    console.log(`Downloading SqlPackage version ${matchedVersion.version}...`);
    console.log(`From: ${downloadUrl}`);
    const downloadPath = await tr.downloadTool(downloadUrl);
    if (isDebug) console.log(`Downloaded to: ${downloadPath}`);
    console.log('Extracting downloaded package...');

    // Extract - prefer ZIP extraction for better compatibility with Docker containers
    let extractedPath: string;
    try {
        // SqlPackage downloads are always ZIP files, even if the URL doesn't show .zip extension
        if (isDebug) console.log('Extracting as ZIP file...');
        extractedPath = await tr.extractZip(downloadPath);
        if (isDebug) console.log(`Successfully extracted to: ${extractedPath}`);
    } catch (extractError) {
        if (isDebug) console.log(`ZIP extraction failed: ${extractError}`);
        // Only try 7z as fallback if ZIP fails
        try {
            if (isDebug) console.log('Retrying with 7z extraction...');
            extractedPath = await tr.extract7z(downloadPath);
            if (isDebug) console.log(`Successfully extracted with 7z to: ${extractedPath}`);
        } catch (retryError) {
            throw new Error(`Failed to extract downloaded package. ZIP extraction failed: ${extractError}. 7z extraction also failed: ${retryError}`);
        }
    }

    const sqlPackagePath = await findSqlPackageExecutable(extractedPath);
    if (!sqlPackagePath) {
        throw new Error('SqlPackage executable not found in extracted package');
    }
    return sqlPackagePath;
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

// Installs into <installDirectory>/<version>/ so each build has its own folder.
async function acquireSqlPackageInDirectory(versionSpec: string, installDirectory: string): Promise<string> {
    const platform = getPlatform();
    const executableName = platform === 'win32' ? 'sqlpackage.exe' : 'sqlpackage';
    const isDebug = tl.getVariable('System.Debug') === 'true';

    // A fully specified build (e.g. 170.2.70.1) can be checked without any network call.
    // Anything else (latest, 170, 170.2, 170.2.70) must be resolved to a concrete build first.
    let matchedVersion: SqlPackageVersion | undefined;
    let version: string;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(versionSpec)) {
        version = versionSpec;
    } else {
        matchedVersion = await resolveVersion(versionSpec);
        version = matchedVersion.version;
    }

    const versionDirectory = path.join(installDirectory, version);
    if (fs.existsSync(path.join(versionDirectory, executableName))) {
        console.log(`SqlPackage ${version} found in: ${versionDirectory}`);
        return versionDirectory;
    }

    if (!matchedVersion) {
        matchedVersion = await resolveVersion(versionSpec);
        if (matchedVersion.version !== version) {
            throw new Error(`SqlPackage version '${version}' was not found among the available releases.`);
        }
    }

    const sqlPackagePath = await downloadAndExtract(matchedVersion);
    if (isDebug) console.log(`Copying files from ${path.dirname(sqlPackagePath)} to ${versionDirectory}`);
    copyDirectory(path.dirname(sqlPackagePath), versionDirectory);
    if (platform !== 'win32') {
        fs.chmodSync(path.join(versionDirectory, executableName), '755');
    }
    return versionDirectory;
}

async function acquireSqlPackage(versionSpec: string, checkLatest: boolean): Promise<string> {
    const arch = getArch();
    const isDebug = tl.getVariable('System.Debug') === 'true';

    if (!checkLatest) {
        // Scenario 1: Check cache first for any matching version
        const cachedPath = findCachedVersionMatchingSpec(versionSpec, arch);
        if (cachedPath) {
            console.log(`SqlPackage version matching '${versionSpec}' is already cached at: ${cachedPath}`);
            return cachedPath;
        }
    }

    const matchedVersion = await resolveVersion(versionSpec);
    const resolvedVersion = matchedVersion.version;

    // Scenario 2: If checkLatest=true, we've now resolved the latest version
    // Check if this specific resolved version is cached
    const resolvedSemver = toCacheVersion(resolvedVersion);
    let toolPath = tr.findLocalTool(toolName, resolvedSemver, arch);

    if (toolPath) {
        console.log(`SqlPackage version ${resolvedVersion} is already cached at: ${toolPath}`);
        return toolPath;
    }

    // Not in cache, need to download
    const sqlPackagePath = await downloadAndExtract(matchedVersion);

    // Cache the tool
    const semverVersion = toCacheVersion(resolvedVersion);
    if (isDebug) {
        console.log(`Caching tool with version: ${resolvedVersion} (semver: ${semverVersion})`);
        const sqlPackageDir = path.dirname(sqlPackagePath);
        console.log(`SqlPackage executable path: ${sqlPackagePath}`);
        console.log(`SqlPackage directory for caching: ${sqlPackageDir}`);
        console.log(`Cache parameters: toolName=${toolName}, version=${semverVersion}, arch=${arch}`);
    }
    console.log(`Caching SqlPackage version ${resolvedVersion}...`);
    const sqlPackageDir = path.dirname(sqlPackagePath);
    toolPath = await tr.cacheDir(sqlPackageDir, toolName, semverVersion, arch);

    console.log(`SqlPackage version ${resolvedVersion} has been cached and is ready at: ${toolPath}`);

    return toolPath;
}

async function findSqlPackageExecutable(rootPath: string): Promise<string | null> {
    const isDebug = tl.getVariable('System.Debug') === 'true';
    const platform = getPlatform();
    const executableName = platform === 'win32' ? 'sqlpackage.exe' : 'sqlpackage';

    if (isDebug) console.log(`Searching for ${executableName} in extracted directory: ${rootPath}`);

    // List contents of root directory for debugging
    if (isDebug && fs.existsSync(rootPath)) {
        const rootContents = fs.readdirSync(rootPath);
        console.log(`Root directory contents: ${rootContents.join(', ')}`);
    }

    // Common paths where SqlPackage might be located
    const searchPaths = [
        rootPath,
        path.join(rootPath, 'sqlpackage'),
        path.join(rootPath, 'tools'),
        path.join(rootPath, 'bin'),
        path.join(rootPath, 'SqlPackage'),
        path.join(rootPath, 'SqlPackage', 'bin'),
        path.join(rootPath, 'SqlPackage', 'tools')
    ];

    // First, try direct paths
    for (const searchPath of searchPaths) {
        const executablePath = path.join(searchPath, executableName);
        if (isDebug) console.log(`Checking path: ${executablePath}`);
        if (fs.existsSync(executablePath)) {
            if (isDebug) console.log(`Found SqlPackage executable at: ${executablePath}`);
            // Make sure it's executable on Unix systems
            if (platform !== 'win32') {
                fs.chmodSync(executablePath, '755');
            }
            return executablePath;
        }
    }

    // Then, recursively search subdirectories
    for (const searchPath of searchPaths) {
        if (fs.existsSync(searchPath) && fs.statSync(searchPath).isDirectory()) {
            const result = await searchDirectoryRecursively(searchPath, executableName, platform, isDebug);
            if (result) {
                if (isDebug) console.log(`Found SqlPackage executable recursively at: ${result}`);
                return result;
            }
        }
    }

    if (isDebug) console.log(`SqlPackage executable '${executableName}' not found in any expected location`);
    return null;
}

async function searchDirectoryRecursively(dirPath: string, executableName: string, platform: string, isDebug: boolean): Promise<string | null> {
    try {
        const files = fs.readdirSync(dirPath);

        // First check for the executable in current directory
        const executablePath = path.join(dirPath, executableName);
        if (fs.existsSync(executablePath)) {
            if (platform !== 'win32') {
                fs.chmodSync(executablePath, '755');
            }
            return executablePath;
        }

        // Then search subdirectories
        for (const file of files) {
            const fullPath = path.join(dirPath, file);
            if (fs.statSync(fullPath).isDirectory()) {
                const result = await searchDirectoryRecursively(fullPath, executableName, platform, isDebug);
                if (result) {
                    return result;
                }
            }
        }
    } catch (error) {
        if (isDebug) console.log(`Error searching directory ${dirPath}: ${error}`);
    }

    return null;
}

/**
 * Makes SqlPackage available on PATH. Uses the agent tool cache, or
 * <installDirectory>/SqlPackage/<version>/ when an install directory is given.
 * Returns the folder that contains the sqlpackage executable.
 */
export async function ensureSqlPackage(versionSpec: string, checkLatest: boolean, installDirectory?: string): Promise<string> {
    const isDebug = tl.getVariable('System.Debug') === 'true';
    const spec = (versionSpec || 'latest').trim() || 'latest';

    let toolPath: string;
    if (installDirectory) {
        const root = path.resolve(installDirectory);
        toolPath = await acquireSqlPackageInDirectory(spec, path.join(root, toolName));
    } else {
        toolPath = await acquireSqlPackage(spec, checkLatest);
    }

    if (isDebug) console.log(`Adding ${toolPath} to PATH`);
    tr.prependPath(toolPath);
    tl.setVariable('SqlPackageRoot', toolPath);
    console.log(`SqlPackage is ready at: ${toolPath}`);
    return toolPath;
}
