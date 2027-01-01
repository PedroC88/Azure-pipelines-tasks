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
jest.mock('fs');
jest.mock('os');

const mockDownload = tr.downloadTool as jest.Mock;
const mockFindLocal = tr.findLocalTool as jest.Mock;
const mockCacheDir = tr.cacheDir as jest.Mock;
const mockExists = fs.existsSync as jest.Mock;
// Files are staged in <target>.installing-* and moved into place with one rename.
const staged = (target: string, ...rest: string[]) => expect.stringMatching(new RegExp('^' + path.join(target + '.installing-').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '.*' + path.join('', ...rest).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'));
// Normalised like path.dirname() output on every platform
const EX = path.join('/ex');

function setPlatform(platform: string, arch: string) {
    (os.platform as jest.Mock).mockReturnValue(platform);
    (os.arch as jest.Mock).mockReturnValue(arch);
}

function githubReleases(json: unknown) {
    // First download is the release metadata, later ones are the package itself
    mockDownload.mockResolvedValueOnce('/dl/releases.json');
    (fs.readFileSync as jest.Mock).mockReturnValue(JSON.stringify(json));
}

const sqlPackageReleases = [
    { tag_name: 'v170.2.70.2', prerelease: false, assets: [{ name: 'sqlpackage-win-x64.zip', browser_download_url: 'https://dl/170.2.70.2.zip' }] },
    { tag_name: 'v170.2.70.1', prerelease: false, assets: [{ name: 'sqlpackage-win-x64.zip', browser_download_url: 'https://dl/170.2.70.1.zip' }] },
    { tag_name: 'v162.0.52.1', prerelease: false, assets: [{ name: 'sqlpackage-win-x64.zip', browser_download_url: 'https://dl/162.zip' }] }
];

describe('SqlPackage provisioning flows', () => {
    beforeEach(() => {
        jest.resetAllMocks();
        jest.spyOn(console, 'log').mockImplementation();
        setPlatform('win32', 'x64');
    });

    it('downloads the newest matching build, extracts it and caches it under its full version', async () => {
        githubReleases(sqlPackageReleases);
        mockDownload.mockResolvedValueOnce('/dl/pkg.zip');
        (tr.extractZip as jest.Mock).mockResolvedValue('/ex');
        mockExists.mockImplementation((p: string) => p === path.join(EX, 'sqlpackage.exe'));
        mockCacheDir.mockResolvedValue('/cache/SqlPackage/170.2.70-2/x64');

        const result = await ensureSqlPackage('170.2', false);

        expect(mockDownload).toHaveBeenLastCalledWith('https://dl/170.2.70.2.zip');
        expect(mockCacheDir).toHaveBeenCalledWith(EX, 'SqlPackage', '170.2.70-2', 'x64');
        expect(result).toBe('/cache/SqlPackage/170.2.70-2/x64');
        expect(tr.prependPath).toHaveBeenCalledWith('/cache/SqlPackage/170.2.70-2/x64');
    });

    it('does not download when the resolved build is already in the tool cache (checkLatest)', async () => {
        githubReleases(sqlPackageReleases);
        mockFindLocal.mockReturnValue('/cache/SqlPackage/170.2.70-2/x64');

        const result = await ensureSqlPackage('latest', true);

        expect(result).toBe('/cache/SqlPackage/170.2.70-2/x64');
        expect(mockFindLocal).toHaveBeenCalledWith('SqlPackage', '170.2.70-2', 'x64');
        expect(mockDownload).toHaveBeenCalledTimes(1); // release metadata only
        expect(mockCacheDir).not.toHaveBeenCalled();
    });

    it('reuses the highest cached build matching a partial spec without going online', async () => {
        (tl.getVariable as jest.Mock).mockImplementation((n: string) => (n === 'Agent.ToolsDirectory' ? '/agent/_tool' : undefined));
        (fs.readdirSync as jest.Mock).mockReturnValue(['162.0.52-1', '170.2.69-1', '170.2.70-1', '170.2.70-2', 'x64.complete']);
        mockFindLocal.mockImplementation((_n: string, v: string) => `/cache/${v}`);

        const result = await ensureSqlPackage('170.2', false);

        expect(result).toBe('/cache/170.2.70-2');
        expect(mockDownload).not.toHaveBeenCalled();
    });

    it('goes online when nothing cached matches the partial spec', async () => {
        (tl.getVariable as jest.Mock).mockImplementation((n: string) => (n === 'Agent.ToolsDirectory' ? '/agent/_tool' : undefined));
        (fs.readdirSync as jest.Mock).mockReturnValue(['162.0.52-1']);
        mockFindLocal.mockReturnValue('');
        mockDownload.mockRejectedValue(new Error('offline'));

        await expect(ensureSqlPackage('170.2', false)).rejects.toThrow('offline');
    });

    it('falls back to the built-in default version when the GitHub release lookup fails', async () => {
        mockDownload.mockRejectedValueOnce(new Error('GitHub unreachable'));
        mockDownload.mockResolvedValueOnce('/dl/pkg.zip');
        (tr.extractZip as jest.Mock).mockResolvedValue('/ex');
        mockExists.mockImplementation((p: string) => p === path.join(EX, 'sqlpackage.exe'));
        mockCacheDir.mockResolvedValue('/cache/default');

        await ensureSqlPackage('latest', false);

        expect(mockDownload).toHaveBeenLastCalledWith('https://aka.ms/sqlpackage-windows');
        expect(mockCacheDir).toHaveBeenCalledWith(EX, 'SqlPackage', expect.stringMatching(/^\d+\.\d+\.\d+-\d+$/), 'x64');
    });

    it('fails clearly when no release matches the spec', async () => {
        githubReleases(sqlPackageReleases);

        await expect(ensureSqlPackage('999', false)).rejects.toThrow(/No SqlPackage version matching '999'/);
    });

    it('falls back to 7z when zip extraction fails, and fails when both fail', async () => {
        githubReleases(sqlPackageReleases);
        mockDownload.mockResolvedValueOnce('/dl/pkg.zip');
        (tr.extractZip as jest.Mock).mockRejectedValue(new Error('zip bad'));
        (tr.extract7z as jest.Mock).mockRejectedValue(new Error('7z bad'));

        await expect(ensureSqlPackage('170.2.70.1', false)).rejects.toThrow(/Failed to extract/);
    });

    it('fails when the executable is not inside the extracted package', async () => {
        githubReleases(sqlPackageReleases);
        mockDownload.mockResolvedValueOnce('/dl/pkg.zip');
        (tr.extractZip as jest.Mock).mockResolvedValue('/ex');
        mockExists.mockReturnValue(false);

        await expect(ensureSqlPackage('170.2.70.1', false)).rejects.toThrow(/executable not found/);
    });

    it('downloads into <installDirectory>/SqlPackage/<version> and copies nested files', async () => {
        githubReleases(sqlPackageReleases);
        mockDownload.mockResolvedValueOnce('/dl/pkg.zip');
        (tr.extractZip as jest.Mock).mockResolvedValue('/ex');
        mockExists.mockImplementation((p: string) => p === path.join(EX, 'sqlpackage.exe'));
        (fs.readdirSync as jest.Mock).mockImplementation((p: string) =>
            p === EX ? ['sqlpackage.exe', 'lib'] : p === path.join(EX, 'lib') ? ['a.dll'] : []);
        (fs.statSync as jest.Mock).mockImplementation((p: string) => ({ isDirectory: () => p === path.join(EX, 'lib') }));

        const target = path.join(path.resolve('/tools'), 'SqlPackage', '170.2.70.2');
        const result = await ensureSqlPackage('latest', false, '/tools');

        expect(result).toBe(target);
        expect(fs.copyFileSync).toHaveBeenCalledWith(path.join(EX, 'sqlpackage.exe'), staged(target, 'sqlpackage.exe'));
        expect(fs.copyFileSync).toHaveBeenCalledWith(path.join(EX, 'lib', 'a.dll'), staged(target, 'lib', 'a.dll'));
        expect(fs.renameSync).toHaveBeenCalledWith(expect.stringContaining(target + '.installing-'), target);
        expect(tr.prependPath).toHaveBeenCalledWith(target);
    });

    it('marks the binary executable on Linux', async () => {
        setPlatform('linux', 'x64');
        githubReleases([{ tag_name: 'v170.2.70.1', prerelease: false, assets: [{ name: 'sqlpackage-linux-x64.zip', browser_download_url: 'https://dl/l.zip' }] }]);
        mockDownload.mockResolvedValueOnce('/dl/pkg.zip');
        (tr.extractZip as jest.Mock).mockResolvedValue('/ex');
        mockExists.mockImplementation((p: string) => p === path.join(EX, 'sqlpackage'));
        (fs.readdirSync as jest.Mock).mockReturnValue(['sqlpackage']);
        (fs.statSync as jest.Mock).mockReturnValue({ isDirectory: () => false });

        const target = path.join(path.resolve('/tools'), 'SqlPackage', '170.2.70.1');
        await ensureSqlPackage('170.2.70.1', false, '/tools');

        expect(fs.chmodSync).toHaveBeenCalledWith(staged(target, 'sqlpackage'), '755');
    });
});

describe('SqlCmd provisioning flows', () => {
    const releases = [
        { tag_name: 'v1.9.0-beta', prerelease: true, assets: [{ name: 'sqlcmd-windows-amd64.zip', browser_download_url: 'https://dl/beta.zip' }] },
        { tag_name: 'v1.8.0', prerelease: false, assets: [{ name: 'sqlcmd-windows-amd64.zip', browser_download_url: 'https://dl/1.8.0.zip' }] },
        { tag_name: 'v1.7.0', prerelease: false, assets: [{ name: 'sqlcmd-windows-amd64.zip', browser_download_url: 'https://dl/1.7.0.zip' }] }
    ];

    beforeEach(() => {
        jest.resetAllMocks();
        jest.spyOn(console, 'log').mockImplementation();
        setPlatform('win32', 'x64');
    });

    it('skips prereleases, downloads the newest stable release and caches it', async () => {
        githubReleases(releases);
        mockDownload.mockResolvedValueOnce('/dl/sqlcmd.zip');
        (tr.extractZip as jest.Mock).mockResolvedValue('/ex');
        mockExists.mockImplementation((p: string) => p === path.join(EX, 'sqlcmd.exe'));
        mockCacheDir.mockResolvedValue('/cache/SqlCmd/1.8.0/x64');

        const result = await ensureSqlCmd('latest', false);

        expect(mockDownload).toHaveBeenLastCalledWith('https://dl/1.8.0.zip');
        expect(mockCacheDir).toHaveBeenCalledWith(EX, 'SqlCmd', '1.8.0', 'x64');
        expect(result).toBe('/cache/SqlCmd/1.8.0/x64');
    });

    it('resolves a partial spec to the matching release', async () => {
        githubReleases(releases);
        mockDownload.mockResolvedValueOnce('/dl/sqlcmd.zip');
        (tr.extractZip as jest.Mock).mockResolvedValue('/ex');
        mockExists.mockImplementation((p: string) => p === path.join(EX, 'sqlcmd.exe'));
        mockCacheDir.mockResolvedValue('/cache');

        await ensureSqlCmd('1.7', false);

        expect(mockDownload).toHaveBeenLastCalledWith('https://dl/1.7.0.zip');
    });

    it('fails clearly when no release matches', async () => {
        githubReleases(releases);

        await expect(ensureSqlCmd('9.9', false)).rejects.toThrow(/No SqlCmd release matching '9.9'/);
    });

    it('rejects unsupported platforms', async () => {
        setPlatform('darwin', 'arm64');

        await expect(ensureSqlCmd('1.8.0', false, '/tools')).rejects.toThrow(/Unsupported platform/);
        githubReleases([]);
        await expect(ensureSqlCmd('latest', false)).rejects.toThrow(/Unsupported platform/);
    });

    it('installs a Linux arm64 release into <installDirectory>/SqlCmd/<version> and marks it executable', async () => {
        setPlatform('linux', 'arm64');
        githubReleases([{ tag_name: 'v1.8.0', prerelease: false, assets: [{ name: 'sqlcmd-linux-arm64.tar.bz2', browser_download_url: 'https://dl/l.tar.bz2' }] }]);
        mockDownload.mockResolvedValueOnce('/dl/sqlcmd.tar.bz2');
        (tr.extractTar as jest.Mock).mockResolvedValue('/ex');
        mockExists.mockImplementation((p: string) => p === path.join(EX, 'sqlcmd'));
        (fs.readdirSync as jest.Mock).mockReturnValue(['sqlcmd']);
        (fs.statSync as jest.Mock).mockReturnValue({ isDirectory: () => false });

        const target = path.join(path.resolve('/tools'), 'SqlCmd', '1.8.0');
        const result = await ensureSqlCmd('latest', false, '/tools');

        expect(result).toBe(target);
        expect(mockDownload).toHaveBeenLastCalledWith('https://dl/l.tar.bz2');
        expect(fs.copyFileSync).toHaveBeenCalledWith(path.join(EX, 'sqlcmd'), staged(target, 'sqlcmd'));
        expect(fs.chmodSync).toHaveBeenCalledWith(staged(target, 'sqlcmd'), 0o755);
    });

    it('finds the executable in a nested folder of the archive', async () => {
        githubReleases(releases);
        mockDownload.mockResolvedValueOnce('/dl/sqlcmd.zip');
        (tr.extractZip as jest.Mock).mockResolvedValue(EX);
        const nested = path.join(EX, 'bin', 'sqlcmd.exe');
        mockExists.mockImplementation((p: string) => p === nested);
        (fs.readdirSync as jest.Mock).mockImplementation((p: string) => (p === EX ? ['bin'] : []));
        (fs.statSync as jest.Mock).mockReturnValue({ isDirectory: () => true });
        mockCacheDir.mockResolvedValue('/cache');

        await ensureSqlCmd('1.8.0', true);

        expect(mockCacheDir).toHaveBeenCalledWith(path.join(EX, 'bin'), 'SqlCmd', '1.8.0', 'x64');
    });
});
