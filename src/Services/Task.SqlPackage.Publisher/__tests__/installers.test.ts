process.env.NODE_ENV = 'test';

import * as tl from 'azure-pipelines-task-lib/task';
import * as tr from 'azure-pipelines-tool-lib/tool';
import * as fs from 'fs';
import * as path from 'path';
import { ensureSqlPackage, toCacheVersion, findMatchingVersion } from '../sqlPackageInstaller';
import { ensureSqlCmd, isVersionSpecMatch } from '../sqlCmdInstaller';

jest.mock('azure-pipelines-task-lib/task');
jest.mock('azure-pipelines-tool-lib/tool');
jest.mock('fs');

const exe = process.platform === 'win32' ? 'sqlpackage.exe' : 'sqlpackage';
const cmdExe = process.platform === 'win32' ? 'sqlcmd.exe' : 'sqlcmd';

describe('SqlPackage provisioning', () => {
    beforeEach(() => {
        jest.resetAllMocks();
        jest.spyOn(console, 'log').mockImplementation();
    });

    it('keeps the build segment in the cache version so builds never collide', () => {
        expect(toCacheVersion('170.2.70.1')).toBe('170.2.70-1');
        expect(toCacheVersion('170.2.70.2')).not.toBe(toCacheVersion('170.2.70.1'));
        expect(toCacheVersion('170.2.70')).toBe('170.2.70');
    });

    it('matches partial specs by leading version parts', () => {
        const versions = [
            { version: '170.2.70.2', downloadUrl: 'u2', fileName: 'f' },
            { version: '170.2.70.1', downloadUrl: 'u1', fileName: 'f' },
            { version: '162.0.52.1', downloadUrl: 'u0', fileName: 'f' }
        ];
        expect(findMatchingVersion(versions, 'latest')?.version).toBe('170.2.70.2');
        expect(findMatchingVersion(versions, '170.2.70.1')?.version).toBe('170.2.70.1');
        expect(findMatchingVersion(versions, '162')?.version).toBe('162.0.52.1');
        expect(findMatchingVersion(versions, '999')).toBeUndefined();
    });

    it('reuses <installDirectory>/SqlPackage/<version> for a full version without going online', async () => {
        const expected = path.join(path.resolve('/tools'), 'SqlPackage', '170.2.70.1');
        (fs.existsSync as jest.Mock).mockImplementation((p: string) => p === path.join(expected, exe));

        const result = await ensureSqlPackage('170.2.70.1', false, '/tools');

        expect(result).toBe(expected);
        expect(tr.downloadTool).not.toHaveBeenCalled();
        expect(tr.prependPath).toHaveBeenCalledWith(expected);
        expect(tl.setVariable).toHaveBeenCalledWith('SqlPackageRoot', expected);
    });

    it('uses a different folder for a different build in the same install directory', async () => {
        (fs.existsSync as jest.Mock).mockImplementation((p: string) => p.includes(path.join('SqlPackage', '170.2.70.1')));
        (tr.downloadTool as jest.Mock).mockRejectedValue(new Error('network disabled in test'));

        await expect(ensureSqlPackage('170.2.70.2', false, '/tools')).rejects.toBeDefined();
        expect(tr.prependPath).not.toHaveBeenCalled();
    });

    it('does not accept a cached 3-part folder as a match for a specific 4-part build', async () => {
        (tr.findLocalTool as jest.Mock).mockImplementation((_n: string, v: string) => (v === '170.2.70' ? '/cache/170.2.70' : ''));
        (tr.downloadTool as jest.Mock).mockRejectedValue(new Error('network disabled in test'));

        await expect(ensureSqlPackage('170.2.70.1', false)).rejects.toBeDefined();
        expect(tr.findLocalTool).toHaveBeenCalledWith('SqlPackage', '170.2.70-1', expect.anything());
    });
});

describe('SqlCmd provisioning', () => {
    beforeEach(() => {
        jest.resetAllMocks();
        jest.spyOn(console, 'log').mockImplementation();
    });

    it('matches version specs by leading parts', () => {
        expect(isVersionSpecMatch('1.8.0', '1')).toBe(true);
        expect(isVersionSpecMatch('1.8.0', '1.8')).toBe(true);
        expect(isVersionSpecMatch('1.8.0', '1.7')).toBe(false);
    });

    it('reuses <installDirectory>/SqlCmd/<version> for a full version without going online', async () => {
        const expected = path.join(path.resolve('/tools'), 'SqlCmd', '1.8.0');
        (fs.existsSync as jest.Mock).mockImplementation((p: string) => p === path.join(expected, cmdExe));

        const result = await ensureSqlCmd('1.8.0', false, '/tools');

        expect(result).toBe(expected);
        expect(tr.downloadTool).not.toHaveBeenCalled();
        expect(tl.setVariable).toHaveBeenCalledWith('SqlCmdRoot', expected);
    });

    it('uses the tool cache when no install directory is given', async () => {
        (tr.findLocalTool as jest.Mock).mockReturnValue('/cache/SqlCmd/1.8.0/x64');

        const result = await ensureSqlCmd('1.8.0', false);

        expect(result).toBe('/cache/SqlCmd/1.8.0/x64');
        expect(tr.prependPath).toHaveBeenCalledWith('/cache/SqlCmd/1.8.0/x64');
    });
});
