process.env.NODE_ENV = 'test';

import * as tl from 'azure-pipelines-task-lib/task';
import * as tr from 'azure-pipelines-tool-lib/tool';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ensureSqlPackage } from '../sqlPackageInstaller';
import { ensureSqlCmd } from '../sqlCmdInstaller';

jest.mock('azure-pipelines-task-lib/task');
jest.mock('azure-pipelines-tool-lib/tool');
jest.mock('os');
jest.mock('fs', () => {
    const actual = jest.requireActual('fs');
    return { ...actual, chmodSync: jest.fn() };
});

// Real file system in a temp folder. Only the network (GitHub, downloads, extraction) and the
// operating system identity are mocked.
const mockDownload = tr.downloadTool as jest.Mock;

let work: string;
let toolsDirectory: string;
let counter: number;
let packageFiles: string[];
let downloadedUrls: string[];

function setPlatform(platform: string, arch: string) {
    (os.platform as jest.Mock).mockReturnValue(platform);
    (os.arch as jest.Mock).mockReturnValue(arch);
    (os.tmpdir as jest.Mock).mockReturnValue(work);
}

/** The release list that the next API call returns; other URLs return a fake package file. */
function githubReleases(json: unknown) {
    mockDownload.mockImplementation(async (url: string) => {
        downloadedUrls.push(url);
        if (url.includes('api.github.com')) {
            const file = path.join(work, `releases-${counter++}.json`);
            fs.writeFileSync(file, JSON.stringify(json));
            return file;
        }
        return path.join(work, 'download.pkg');
    });
}

/** What the fake extraction produces: the given files (relative paths) under a new folder. */
function extractsTo(extractor: jest.Mock, ...files: string[]): string {
    const dir = path.join(work, `extracted-${counter++}`);
    for (const file of files) {
        fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
        fs.writeFileSync(path.join(dir, file), `content of ${file}`);
    }
    extractor.mockResolvedValue(dir);
    return dir;
}

const sqlPackageReleases = [
    { tag_name: 'v170.2.70.2', prerelease: false, assets: [{ name: 'sqlpackage-win-x64.zip', browser_download_url: 'https://dl/170.2.70.2.zip' }] },
    { tag_name: 'v170.2.70.1', prerelease: false, assets: [{ name: 'sqlpackage-win-x64.zip', browser_download_url: 'https://dl/170.2.70.1.zip' }] },
    { tag_name: 'v162.0.52.1', prerelease: false, assets: [{ name: 'sqlpackage-win-x64.zip', browser_download_url: 'https://dl/162.zip' }] }
];

beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(console, 'log').mockImplementation();
    work = fs.mkdtempSync(path.join(fs.realpathSync(process.env['TEMP'] || process.env['TMPDIR'] || '/tmp'), 'installers-'));
    toolsDirectory = path.join(work, '_tool');
    counter = 0;
    packageFiles = [];
    downloadedUrls = [];
    (tl.getVariable as jest.Mock).mockImplementation((name: string) => (name === 'Agent.ToolsDirectory' ? toolsDirectory : undefined));
    setPlatform('win32', 'x64');
});

afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(work, { recursive: true, force: true });
});

const releaseCalls = () => downloadedUrls.filter(u => u.includes('api.github.com')).length;

describe('SqlPackage provisioning', () => {
    it('downloads the newest build for latest, installs it under its full 4-part version and adds it to PATH', async () => {
        githubReleases(sqlPackageReleases);
        extractsTo(tr.extractZip as jest.Mock, 'sqlpackage.exe', path.join('lib', 'a.dll'));

        const result = await ensureSqlPackage('latest', false);

        const target = path.join(toolsDirectory, 'SqlPackage', '170.2.70.2');
        expect(result).toBe(target);
        expect(downloadedUrls).toContain('https://dl/170.2.70.2.zip');
        expect(fs.existsSync(path.join(target, 'sqlpackage.exe'))).toBe(true);
        expect(fs.existsSync(path.join(target, 'lib', 'a.dll'))).toBe(true);
        expect(tr.prependPath).toHaveBeenCalledWith(target);
        expect(tl.setVariable).toHaveBeenCalledWith('SqlPackageRoot', target);
    });

    it('keeps different builds of the same 3-part version in separate folders', async () => {
        githubReleases(sqlPackageReleases);
        extractsTo(tr.extractZip as jest.Mock, 'sqlpackage.exe');

        const first = await ensureSqlPackage('170.2.70.1', false);
        const second = await ensureSqlPackage('170.2.70.2', false);

        expect(path.basename(first)).toBe('170.2.70.1');
        expect(path.basename(second)).toBe('170.2.70.2');
        expect(first).not.toBe(second);
    });

    it('with latest, checks GitHub every run and downloads only when that build is not installed', async () => {
        githubReleases(sqlPackageReleases);
        extractsTo(tr.extractZip as jest.Mock, 'sqlpackage.exe');

        await ensureSqlPackage('latest', false);
        await ensureSqlPackage('latest', false);

        expect(releaseCalls()).toBe(2);
        expect(downloadedUrls.filter(u => u.endsWith('.zip'))).toHaveLength(1);
    });

    it('uses an installed full version without any network call', async () => {
        const target = path.join(toolsDirectory, 'SqlPackage', '170.2.70.1');
        fs.mkdirSync(target, { recursive: true });
        fs.writeFileSync(path.join(target, 'sqlpackage.exe'), 'x');

        const result = await ensureSqlPackage('170.2.70.1', false);

        expect(result).toBe(target);
        expect(mockDownload).not.toHaveBeenCalled();
    });

    it('with check for newer off, reuses the highest installed build matching a partial spec without going online', async () => {
        for (const v of ['162.0.52.1', '170.2.69.1', '170.2.70.1', '170.2.70.2']) {
            fs.mkdirSync(path.join(toolsDirectory, 'SqlPackage', v), { recursive: true });
            fs.writeFileSync(path.join(toolsDirectory, 'SqlPackage', v, 'sqlpackage.exe'), 'x');
        }

        const result = await ensureSqlPackage('170.2', false, undefined, false);

        expect(path.basename(result)).toBe('170.2.70.2');
        expect(mockDownload).not.toHaveBeenCalled();
    });

    it('with check for newer on, a partial spec moves to the newer matching build and keeps the old one', async () => {
        githubReleases(sqlPackageReleases);
        extractsTo(tr.extractZip as jest.Mock, 'sqlpackage.exe');
        const older = path.join(toolsDirectory, 'SqlPackage', '170.2.70.1');
        fs.mkdirSync(older, { recursive: true });
        fs.writeFileSync(path.join(older, 'sqlpackage.exe'), 'old');

        const result = await ensureSqlPackage('170.2', false);

        expect(path.basename(result)).toBe('170.2.70.2');
        expect(fs.existsSync(path.join(older, 'sqlpackage.exe'))).toBe(true);
        expect(downloadedUrls).toContain('https://dl/170.2.70.2.zip');
    });

    it('force redownload replaces the installed copy', async () => {
        githubReleases(sqlPackageReleases);
        extractsTo(tr.extractZip as jest.Mock, 'sqlpackage.exe');
        const target = path.join(toolsDirectory, 'SqlPackage', '170.2.70.1');
        fs.mkdirSync(target, { recursive: true });
        fs.writeFileSync(path.join(target, 'sqlpackage.exe'), 'damaged');

        await ensureSqlPackage('170.2.70.1', true);

        expect(fs.readFileSync(path.join(target, 'sqlpackage.exe'), 'utf8')).toBe('content of sqlpackage.exe');
    });

    it('installs into <installDirectory>/SqlPackage/<version> instead of the tool cache', async () => {
        githubReleases(sqlPackageReleases);
        extractsTo(tr.extractZip as jest.Mock, 'sqlpackage.exe');

        const result = await ensureSqlPackage('latest', false, path.join(work, 'tools'));

        expect(result).toBe(path.join(work, 'tools', 'SqlPackage', '170.2.70.2'));
        expect(fs.existsSync(toolsDirectory)).toBe(false);
    });

    it('finds the executable in a nested folder of the archive', async () => {
        githubReleases(sqlPackageReleases);
        extractsTo(tr.extractZip as jest.Mock, path.join('sqlpackage', 'bin', 'sqlpackage.exe'), path.join('sqlpackage', 'bin', 'b.dll'));

        const result = await ensureSqlPackage('170.2.70.1', false);

        expect(fs.existsSync(path.join(result, 'sqlpackage.exe'))).toBe(true);
        expect(fs.existsSync(path.join(result, 'b.dll'))).toBe(true);
    });

    it('falls back to the built-in default version when the GitHub release lookup fails', async () => {
        mockDownload.mockImplementation(async (url: string) => {
            downloadedUrls.push(url);
            if (url.includes('api.github.com')) throw new Error('GitHub unreachable');
            return path.join(work, 'download.pkg');
        });
        extractsTo(tr.extractZip as jest.Mock, 'sqlpackage.exe');

        const result = await ensureSqlPackage('latest', false);

        expect(downloadedUrls).toContain('https://aka.ms/sqlpackage-windows');
        expect(path.basename(result)).toBe('170.2.70.1');
    });

    it('fails clearly when no release matches the spec', async () => {
        githubReleases(sqlPackageReleases);

        await expect(ensureSqlPackage('999', false)).rejects.toThrow(/No SqlPackage version matching '999'/);
    });

    it('falls back to 7z when zip extraction fails, and fails when both fail', async () => {
        githubReleases(sqlPackageReleases);
        (tr.extractZip as jest.Mock).mockRejectedValue(new Error('zip bad'));
        extractsTo(tr.extract7z as jest.Mock, 'sqlpackage.exe');
        await expect(ensureSqlPackage('170.2.70.1', false)).resolves.toBeDefined();

        fs.rmSync(toolsDirectory, { recursive: true, force: true });
        (tr.extract7z as jest.Mock).mockRejectedValue(new Error('7z bad'));
        await expect(ensureSqlPackage('170.2.70.1', false)).rejects.toThrow(/Failed to extract/);
    });

    it('fails when the executable is not inside the extracted package', async () => {
        githubReleases(sqlPackageReleases);
        extractsTo(tr.extractZip as jest.Mock, 'readme.txt');

        await expect(ensureSqlPackage('170.2.70.1', false)).rejects.toThrow(/executable not found/);
    });

    it('marks the binary executable on Linux', async () => {
        setPlatform('linux', 'x64');
        githubReleases([{ tag_name: 'v170.2.70.1', prerelease: false, assets: [{ name: 'sqlpackage-linux-x64.zip', browser_download_url: 'https://dl/l.zip' }] }]);
        extractsTo(tr.extractZip as jest.Mock, 'sqlpackage');
        const chmod = fs.chmodSync as jest.Mock;

        const result = await ensureSqlPackage('170.2.70.1', false);

        expect(chmod).toHaveBeenCalledWith(expect.stringContaining(`${path.join('SqlPackage', '170.2.70.1')}.installing-`), '755');
        expect(fs.existsSync(path.join(result, 'sqlpackage'))).toBe(true);
    });

    it('rejects a missing agent tools directory with a hint to set the install directory', async () => {
        (tl.getVariable as jest.Mock).mockReturnValue(undefined);
        const previous = process.env['AGENT_TOOLSDIRECTORY'];
        delete process.env['AGENT_TOOLSDIRECTORY'];
        try {
            await expect(ensureSqlPackage('latest', false)).rejects.toThrow(/Install Directory/);
        } finally {
            if (previous !== undefined) process.env['AGENT_TOOLSDIRECTORY'] = previous;
        }
    });
});

describe('SqlCmd provisioning', () => {
    const releases = [
        { tag_name: 'v1.9.0-beta', prerelease: true, assets: [{ name: 'sqlcmd-windows-amd64.zip', browser_download_url: 'https://dl/beta.zip' }] },
        { tag_name: 'v1.8.0', prerelease: false, assets: [{ name: 'sqlcmd-windows-amd64.zip', browser_download_url: 'https://dl/1.8.0.zip' }] },
        { tag_name: 'v1.7.0', prerelease: false, assets: [{ name: 'sqlcmd-windows-amd64.zip', browser_download_url: 'https://dl/1.7.0.zip' }] }
    ];

    it('skips prereleases and installs the newest stable release', async () => {
        githubReleases(releases);
        extractsTo(tr.extractZip as jest.Mock, 'sqlcmd.exe');

        const result = await ensureSqlCmd('latest', false);

        expect(downloadedUrls).toContain('https://dl/1.8.0.zip');
        expect(result).toBe(path.join(toolsDirectory, 'SqlCmd', '1.8.0'));
        expect(tr.prependPath).toHaveBeenCalledWith(result);
        expect(tl.setVariable).toHaveBeenCalledWith('SqlCmdRoot', result);
    });

    it('with latest, checks GitHub every run and downloads only when that release is not installed', async () => {
        githubReleases(releases);
        extractsTo(tr.extractZip as jest.Mock, 'sqlcmd.exe');

        await ensureSqlCmd('latest', false);
        await ensureSqlCmd('latest', false);

        expect(releaseCalls()).toBe(2);
        expect(downloadedUrls.filter(u => u.endsWith('.zip'))).toHaveLength(1);
    });

    it('resolves a partial spec to the matching release when nothing installed matches', async () => {
        githubReleases(releases);
        extractsTo(tr.extractZip as jest.Mock, 'sqlcmd.exe');

        await ensureSqlCmd('1.7', false);

        expect(downloadedUrls).toContain('https://dl/1.7.0.zip');
    });

    it('reuses an installed release for a specific version without going online', async () => {
        const target = path.join(toolsDirectory, 'SqlCmd', '1.8.0');
        fs.mkdirSync(target, { recursive: true });
        fs.writeFileSync(path.join(target, 'sqlcmd.exe'), 'x');

        await expect(ensureSqlCmd('1.8.0', false)).resolves.toBe(target);
        await expect(ensureSqlCmd('1', false, undefined, false)).resolves.toBe(target);
        expect(mockDownload).not.toHaveBeenCalled();
    });

    it('force redownload replaces the installed release', async () => {
        githubReleases(releases);
        extractsTo(tr.extractZip as jest.Mock, 'sqlcmd.exe');
        const target = path.join(toolsDirectory, 'SqlCmd', '1.8.0');
        fs.mkdirSync(target, { recursive: true });
        fs.writeFileSync(path.join(target, 'sqlcmd.exe'), 'damaged');

        await ensureSqlCmd('1.8.0', true);

        expect(fs.readFileSync(path.join(target, 'sqlcmd.exe'), 'utf8')).toBe('content of sqlcmd.exe');
    });

    it('fails clearly when no release matches', async () => {
        githubReleases(releases);

        await expect(ensureSqlCmd('9.9', false)).rejects.toThrow(/No SqlCmd release matching '9.9'/);
    });

    it('rejects unsupported platforms', async () => {
        setPlatform('darwin', 'arm64');

        await expect(ensureSqlCmd('latest', false)).rejects.toThrow(/Unsupported platform/);
    });

    it('installs a Linux arm64 release into <installDirectory>/SqlCmd/<version> and marks it executable', async () => {
        setPlatform('linux', 'arm64');
        githubReleases([{ tag_name: 'v1.8.0', prerelease: false, assets: [{ name: 'sqlcmd-linux-arm64.tar.bz2', browser_download_url: 'https://dl/l.tar.bz2' }] }]);
        extractsTo(tr.extractTar as jest.Mock, 'sqlcmd');
        const chmod = fs.chmodSync as jest.Mock;

        const result = await ensureSqlCmd('latest', false, path.join(work, 'tools'));

        expect(result).toBe(path.join(work, 'tools', 'SqlCmd', '1.8.0'));
        expect(downloadedUrls).toContain('https://dl/l.tar.bz2');
        expect(chmod).toHaveBeenCalledWith(expect.stringContaining('.installing-'), 0o755);
        expect(fs.existsSync(path.join(result, 'sqlcmd'))).toBe(true);
    });

    it('finds the executable in a nested folder of the archive', async () => {
        githubReleases(releases);
        extractsTo(tr.extractZip as jest.Mock, path.join('bin', 'sqlcmd.exe'));

        const result = await ensureSqlCmd('1.8.0', false);

        expect(fs.existsSync(path.join(result, 'sqlcmd.exe'))).toBe(true);
    });

    it('fails when the archive has no executable', async () => {
        githubReleases(releases);
        extractsTo(tr.extractZip as jest.Mock, 'readme.txt');

        await expect(ensureSqlCmd('1.8.0', false)).rejects.toThrow(/was not found in the downloaded release/);
    });
});
