process.env.NODE_ENV = 'test';

import * as tl from 'azure-pipelines-task-lib/task';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { provisionTool, ToolDefinition, getToolRoot } from '../toolStore';

jest.mock('azure-pipelines-task-lib/task');

// Real file system in a temp folder; a fake tool stands in for SqlPackage/sqlcmd.
interface Resolved { version: string }

describe('provisionTool', () => {
    let work: string;
    let toolsDirectory: string;
    let online: string[]; // versions the fake release source knows, newest first
    let resolveCalls: string[];
    let downloadCalls: string[];
    let releaseFail: boolean;

    const exe = 'faketool.exe';

    const tool: ToolDefinition<Resolved> = {
        name: 'Fake',
        executableName: () => exe,
        isFullVersion: spec => /^\d+\.\d+\.\d+$/.test(spec),
        matches: (version, spec) => spec.split('.').every((part, i) => version.split('.')[i] === part),
        resolve: async spec => {
            resolveCalls.push(spec);
            if (releaseFail) throw new Error('GitHub unreachable');
            const found = spec === 'latest' ? online[0] : online.find(v => tool.matches(v, spec));
            if (!found) throw new Error(`No version matching '${spec}'`);
            return { version: found };
        },
        download: async resolved => {
            downloadCalls.push(resolved.version);
            const extracted = path.join(work, `extracted-${downloadCalls.length}`);
            fs.mkdirSync(path.join(extracted, 'lib'), { recursive: true });
            fs.writeFileSync(path.join(extracted, exe), `binary ${resolved.version} #${downloadCalls.length}`);
            fs.writeFileSync(path.join(extracted, 'lib', 'a.dll'), 'dll');
            return path.join(extracted, exe);
        }
    };

    const dirOf = (version: string, root = toolsDirectory) => path.join(root, 'Fake', version);
    const install = (version: string, root = toolsDirectory, content = 'old binary') => {
        fs.mkdirSync(dirOf(version, root), { recursive: true });
        fs.writeFileSync(path.join(dirOf(version, root), exe), content);
    };

    beforeEach(() => {
        jest.resetAllMocks();
        jest.spyOn(console, 'log').mockImplementation();
        work = fs.mkdtempSync(path.join(os.tmpdir(), 'tool-store-'));
        toolsDirectory = path.join(work, '_tool');
        online = ['2.0.1', '2.0.0', '1.9.0', '1.8.0'];
        resolveCalls = [];
        downloadCalls = [];
        releaseFail = false;
        (tl.getVariable as jest.Mock).mockImplementation((name: string) => (name === 'Agent.ToolsDirectory' ? toolsDirectory : undefined));
    });

    afterEach(() => {
        jest.restoreAllMocks();
        fs.rmSync(work, { recursive: true, force: true });
    });

    describe('latest', () => {
        it('checks online and installs the newest release when nothing is installed', async () => {
            const result = await provisionTool(tool, 'latest', false);

            expect(result).toBe(dirOf('2.0.1'));
            expect(resolveCalls).toEqual(['latest']);
            expect(downloadCalls).toEqual(['2.0.1']);
            expect(fs.existsSync(path.join(result, exe))).toBe(true);
            expect(fs.existsSync(path.join(result, 'lib', 'a.dll'))).toBe(true);
        });

        it('checks online every time, but does not download when the newest release is already installed', async () => {
            install('2.0.1');

            const result = await provisionTool(tool, 'latest', false);

            expect(result).toBe(dirOf('2.0.1'));
            expect(resolveCalls).toEqual(['latest']);
            expect(downloadCalls).toEqual([]);
            expect(fs.readFileSync(path.join(result, exe), 'utf8')).toBe('old binary');
        });

        it('downloads the newest release when only an older one is installed and keeps the older one', async () => {
            install('2.0.0');

            const result = await provisionTool(tool, 'latest', false);

            expect(result).toBe(dirOf('2.0.1'));
            expect(downloadCalls).toEqual(['2.0.1']);
            expect(fs.existsSync(path.join(dirOf('2.0.0'), exe))).toBe(true);
        });

        it('fails when the release source cannot be reached, even if something is installed', async () => {
            install('2.0.0');
            releaseFail = true;

            await expect(provisionTool(tool, 'latest', false)).rejects.toThrow('GitHub unreachable');
        });
    });

    describe('specific versions', () => {
        it('uses an installed full version without going online', async () => {
            install('2.0.0');

            const result = await provisionTool(tool, '2.0.0', false);

            expect(result).toBe(dirOf('2.0.0'));
            expect(resolveCalls).toEqual([]);
            expect(downloadCalls).toEqual([]);
        });

        it('works offline when the full version is installed', async () => {
            install('2.0.0');
            releaseFail = true;

            await expect(provisionTool(tool, '2.0.0', false)).resolves.toBe(dirOf('2.0.0'));
        });

        it('downloads a full version that is not installed', async () => {
            install('2.0.1');

            const result = await provisionTool(tool, '1.9.0', false);

            expect(result).toBe(dirOf('1.9.0'));
            expect(resolveCalls).toEqual(['1.9.0']);
            expect(downloadCalls).toEqual(['1.9.0']);
        });

        it('with check for newer off, uses the highest installed version that matches a partial spec, without going online', async () => {
            install('1.8.0');
            install('1.9.0');
            install('1.10.0');
            install('2.0.0');

            const result = await provisionTool(tool, '1', false, undefined, false);

            expect(result).toBe(dirOf('1.10.0'));
            expect(resolveCalls).toEqual([]);
        });

        it('with check for newer off, keeps an older installed match even though a newer release exists', async () => {
            install('1.8.0');

            const result = await provisionTool(tool, '1', false, undefined, false);

            expect(result).toBe(dirOf('1.8.0'));
            expect(downloadCalls).toEqual([]);
        });

        it('with check for newer on (default), always asks online for a partial spec', async () => {
            install('1.9.0');

            await provisionTool(tool, '1', false);

            expect(resolveCalls).toEqual(['1']);
            expect(downloadCalls).toEqual([]); // 1.9.0 is already the newest 1.x
        });

        it('with check for newer on, downloads the newer match and keeps the old one', async () => {
            install('1.8.0');

            const result = await provisionTool(tool, '1', false);

            expect(result).toBe(dirOf('1.9.0'));
            expect(downloadCalls).toEqual(['1.9.0']);
            expect(fs.existsSync(path.join(dirOf('1.8.0'), exe))).toBe(true);
        });

        it('with check for newer on, never jumps to a release that no longer matches the spec', async () => {
            install('1.8.0');
            online = ['2.0.1', '2.0.0', '1.8.0']; // nothing newer in 1.x

            const result = await provisionTool(tool, '1', false);

            expect(result).toBe(dirOf('1.8.0'));
            expect(downloadCalls).toEqual([]);
        });

        it('with check for newer on, does not go online for an installed full version (nothing newer can match)', async () => {
            install('2.0.0');

            await provisionTool(tool, '2.0.0', false, undefined, true);

            expect(resolveCalls).toEqual([]);
        });

        it('with check for newer on, fails when the check cannot reach the release source', async () => {
            install('1.8.0');
            releaseFail = true;

            await expect(provisionTool(tool, '1', false)).rejects.toThrow('GitHub unreachable');
        });

        it('does not treat 1 as a match for 10.x or 17', async () => {
            install('10.0.0');
            install('17.2.0');

            const result = await provisionTool(tool, '1', false, undefined, false);

            expect(result).toBe(dirOf('1.9.0'));
            expect(downloadCalls).toEqual(['1.9.0']);
        });

        it('goes online for a partial spec when nothing installed matches, and installs the newest match', async () => {
            install('2.0.0');

            const result = await provisionTool(tool, '1', false);

            expect(result).toBe(dirOf('1.9.0'));
            expect(resolveCalls).toEqual(['1']);
            expect(downloadCalls).toEqual(['1.9.0']);
        });

        it('fails clearly when no release matches', async () => {
            await expect(provisionTool(tool, '9', false)).rejects.toThrow("No version matching '9'");
        });

        it('ignores folders without the executable (interrupted installs, stray folders)', async () => {
            fs.mkdirSync(dirOf('1.9.0'), { recursive: true });
            fs.mkdirSync(path.join(toolsDirectory, 'Fake', 'not-a-version'), { recursive: true });

            const result = await provisionTool(tool, '1', false);

            expect(downloadCalls).toEqual(['1.9.0']);
            expect(fs.existsSync(path.join(result, exe))).toBe(true);
        });
    });

    describe('force redownload', () => {
        it('re-downloads and replaces an installed full version', async () => {
            install('2.0.0', toolsDirectory, 'damaged');
            fs.writeFileSync(path.join(dirOf('2.0.0'), 'stale.txt'), 'leftover');

            const result = await provisionTool(tool, '2.0.0', true);

            expect(downloadCalls).toEqual(['2.0.0']);
            expect(fs.readFileSync(path.join(result, exe), 'utf8')).toMatch(/^binary 2.0.0/);
            expect(fs.existsSync(path.join(result, 'stale.txt'))).toBe(false);
            expect(fs.readdirSync(path.dirname(result))).toEqual(['2.0.0']);
        });

        it('re-downloads latest even when the newest release is installed', async () => {
            install('2.0.1', toolsDirectory, 'damaged');

            const result = await provisionTool(tool, 'latest', true);

            expect(downloadCalls).toEqual(['2.0.1']);
            expect(fs.readFileSync(path.join(result, exe), 'utf8')).toMatch(/^binary 2.0.1/);
        });

        it('goes online for a partial spec even when a match is installed', async () => {
            install('1.8.0');

            const result = await provisionTool(tool, '1', true, undefined, false);

            expect(resolveCalls).toEqual(['1']);
            expect(result).toBe(dirOf('1.9.0'));
            expect(downloadCalls).toEqual(['1.9.0']);
        });

        it('takes precedence over check for newer: a specific version is re-downloaded even when it is already the newest match', async () => {
            install('1.9.0', toolsDirectory, 'damaged');

            const result = await provisionTool(tool, '1', true, undefined, true);

            expect(resolveCalls).toEqual(['1']);
            expect(downloadCalls).toEqual(['1.9.0']);
            expect(fs.readFileSync(path.join(result, exe), 'utf8')).toMatch(/^binary 1.9.0/);
        });

        it('gives the same result with check for newer on or off', async () => {
            install('1.8.0');

            const withCheck = await provisionTool(tool, '1', true, undefined, true);
            const withoutCheck = await provisionTool(tool, '1', true, undefined, false);

            expect(withCheck).toBe(withoutCheck);
            expect(downloadCalls).toEqual(['1.9.0', '1.9.0']);
        });

        it('keeps the installed copy when the download fails', async () => {
            install('2.0.0', toolsDirectory, 'good');
            const failing: ToolDefinition<Resolved> = { ...tool, download: async () => { throw new Error('download failed'); } };

            await expect(provisionTool(failing, '2.0.0', true)).rejects.toThrow('download failed');
            expect(fs.readFileSync(path.join(dirOf('2.0.0'), exe), 'utf8')).toBe('good');
        });

        it('behaves like a normal install when nothing is installed yet', async () => {
            const result = await provisionTool(tool, '2.0.0', true);

            expect(downloadCalls).toEqual(['2.0.0']);
            expect(fs.existsSync(path.join(result, exe))).toBe(true);
        });
    });

    describe('install directory', () => {
        it('uses the same flow with <installDirectory>/<Tool>/<version> instead of the tool cache', async () => {
            const custom = path.join(work, 'custom');

            const first = await provisionTool(tool, 'latest', false, custom);
            const second = await provisionTool(tool, 'latest', false, custom);

            expect(first).toBe(dirOf('2.0.1', custom));
            expect(second).toBe(first);
            expect(downloadCalls).toEqual(['2.0.1']); // second run reused it
            expect(fs.existsSync(toolsDirectory)).toBe(false); // agent tool cache untouched
        });

        it('resolves a relative install directory against the working directory', () => {
            expect(getToolRoot('tools')).toBe(path.resolve('tools'));
        });

        it('does not see versions that only exist in the other location', async () => {
            install('1.9.0'); // in the tool cache
            const custom = path.join(work, 'custom');

            await provisionTool(tool, '1', false, custom);

            expect(downloadCalls).toEqual(['1.9.0']);
            expect(fs.existsSync(path.join(dirOf('1.9.0', custom), exe))).toBe(true);
        });
    });

    describe('tool cache location', () => {
        it('falls back to the AGENT_TOOLSDIRECTORY environment variable', () => {
            (tl.getVariable as jest.Mock).mockReturnValue(undefined);
            const previous = process.env['AGENT_TOOLSDIRECTORY'];
            process.env['AGENT_TOOLSDIRECTORY'] = '/from/env';
            try {
                expect(getToolRoot()).toBe('/from/env');
            } finally {
                if (previous === undefined) delete process.env['AGENT_TOOLSDIRECTORY'];
                else process.env['AGENT_TOOLSDIRECTORY'] = previous;
            }
        });

        it('explains how to continue when the agent tools directory is not available', () => {
            (tl.getVariable as jest.Mock).mockReturnValue(undefined);
            const previous = process.env['AGENT_TOOLSDIRECTORY'];
            delete process.env['AGENT_TOOLSDIRECTORY'];
            try {
                expect(() => getToolRoot()).toThrow(/Install Directory/);
            } finally {
                if (previous !== undefined) process.env['AGENT_TOOLSDIRECTORY'] = previous;
            }
        });
    });

    it('runs prepare on the files before they become visible', async () => {
        let visibleWhilePreparing = true;
        const withPrepare: ToolDefinition<Resolved> = {
            ...tool,
            prepare: staging => {
                visibleWhilePreparing = fs.existsSync(dirOf('2.0.1'));
                expect(fs.existsSync(path.join(staging, exe))).toBe(true);
            }
        };

        await provisionTool(withPrepare, 'latest', false);

        expect(visibleWhilePreparing).toBe(false);
    });
});
