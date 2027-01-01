import * as tl from 'azure-pipelines-task-lib/task';
import * as tr from 'azure-pipelines-tool-lib/tool';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';
import { provisionTool, ToolDefinition } from './toolStore';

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

function isPartialMatch(version: string, versionSpec: string): boolean {
    const versionParts = version.split('.');
    return versionSpec.split('.').every((part, index) => versionParts[index] === part);
}

const sqlPackageTool: ToolDefinition<SqlPackageVersion> = {
    name: toolName,
    executableName: () => (getPlatform() === 'win32' ? 'sqlpackage.exe' : 'sqlpackage'),
    isFullVersion: spec => /^\d+\.\d+\.\d+\.\d+$/.test(spec),
    matches: isPartialMatch,
    resolve: resolveVersion,
    download: downloadAndExtract,
    prepare: staging => {
        if (getPlatform() !== 'win32') {
            fs.chmodSync(path.join(staging, 'sqlpackage'), '755');
        }
    }
};

/**
 * Makes SqlPackage available on PATH, installed in <root>/SqlPackage/<version>/ where the root
 * is the agent tool cache or, when given, the install directory. 'latest' always checks GitHub
 * for the newest build. A specific version also checks GitHub for a newer matching build unless
 * checkForNewer is off, in which case an installed match is used; forceRedownload replaces the
 * installed copy.
 * Returns the folder that contains the sqlpackage executable.
 */
export async function ensureSqlPackage(versionSpec: string, forceRedownload: boolean, installDirectory?: string, checkForNewer = true): Promise<string> {
    const isDebug = tl.getVariable('System.Debug') === 'true';
    const spec = (versionSpec || 'latest').trim() || 'latest';

    const toolPath = await provisionTool(sqlPackageTool, spec, forceRedownload, installDirectory, checkForNewer);

    if (isDebug) console.log(`Adding ${toolPath} to PATH`);
    tr.prependPath(toolPath);
    tl.setVariable('SqlPackageRoot', toolPath);
    console.log(`SqlPackage is ready at: ${toolPath}`);
    return toolPath;
}
