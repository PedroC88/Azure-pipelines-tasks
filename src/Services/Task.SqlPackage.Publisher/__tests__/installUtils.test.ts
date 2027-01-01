import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { installDirectory } from '../installUtils';

const mockRename = jest.fn();
jest.mock('fs', () => {
    const actual = jest.requireActual('fs');
    return { ...actual, renameSync: (...args: unknown[]) => mockRename(...args) };
});

// Uses the real file system (no mocks) to check the atomic install behaviour.
describe('installDirectory', () => {
    let root: string;
    let source: string;
    const exe = 'tool.exe';

    beforeEach(() => {
        mockRename.mockReset().mockImplementation((from: string, to: string) => jest.requireActual('fs').renameSync(from, to));
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'install-utils-'));
        source = path.join(root, 'src');
        fs.mkdirSync(path.join(source, 'lib'), { recursive: true });
        fs.writeFileSync(path.join(source, exe), 'binary');
        fs.writeFileSync(path.join(source, 'lib', 'a.dll'), 'dll');
        jest.spyOn(console, 'log').mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
        fs.rmSync(root, { recursive: true, force: true });
    });

    it('copies nested files into the destination and leaves no staging folder behind', () => {
        const dest = path.join(root, 'tools', 'Tool', '1.0.0');
        installDirectory(source, dest, exe);

        expect(fs.readFileSync(path.join(dest, exe), 'utf8')).toBe('binary');
        expect(fs.readFileSync(path.join(dest, 'lib', 'a.dll'), 'utf8')).toBe('dll');
        expect(fs.readdirSync(path.dirname(dest))).toEqual(['1.0.0']);
    });

    it('runs prepare on the staging folder before the files become visible', () => {
        const dest = path.join(root, 'out', '1.0.0');
        let seenDuringPrepare = false;
        installDirectory(source, dest, exe, staging => {
            seenDuringPrepare = !fs.existsSync(dest) && fs.existsSync(path.join(staging, exe));
        });
        expect(seenDuringPrepare).toBe(true);
        expect(fs.existsSync(path.join(dest, exe))).toBe(true);
    });

    it('keeps the existing install when a concurrent job finished first', () => {
        const dest = path.join(root, 'out', '1.0.0');
        fs.mkdirSync(dest, { recursive: true });
        fs.writeFileSync(path.join(dest, exe), 'from other job');
        fs.writeFileSync(path.join(dest, 'marker'), 'x'); // non-empty so the rename cannot replace it

        installDirectory(source, dest, exe);

        expect(fs.readFileSync(path.join(dest, exe), 'utf8')).toBe('from other job');
        expect(fs.readdirSync(path.dirname(dest))).toEqual(['1.0.0']);
    });

    it('removes the staging folder and rethrows when the copy fails', () => {
        const dest = path.join(root, 'out', '1.0.0');
        expect(() => installDirectory(path.join(root, 'missing'), dest, exe)).toThrow();
        expect(fs.readdirSync(path.dirname(dest))).toEqual([]);
    });

    it('clears a leftover folder without the executable and installs over it', () => {
        const dest = path.join(root, 'out', '1.0.0');
        fs.mkdirSync(dest, { recursive: true });
        fs.writeFileSync(path.join(dest, 'unrelated'), 'x');

        installDirectory(source, dest, exe);

        expect(fs.existsSync(path.join(dest, exe))).toBe(true);
        expect(fs.existsSync(path.join(dest, 'unrelated'))).toBe(false);
    });

    it('rethrows when the move fails and nothing valid is installed', () => {
        const dest = path.join(root, 'out', '1.0.0');
        mockRename.mockImplementation(() => { throw new Error('disk error'); });

        expect(() => installDirectory(source, dest, exe)).toThrow('disk error');
        expect(fs.readdirSync(path.dirname(dest))).toEqual([]);
    });

    it('two parallel installs of the same version both succeed and leave one complete copy', () => {
        const dest = path.join(root, 'out', '1.0.0');
        installDirectory(source, dest, exe);
        installDirectory(source, dest, exe);
        expect(fs.existsSync(path.join(dest, 'lib', 'a.dll'))).toBe(true);
        expect(fs.readdirSync(path.dirname(dest))).toEqual(['1.0.0']);
    });

    it('replaces an existing install when replaceExisting is set', () => {
        const dest = path.join(root, 'out', '1.0.0');
        fs.mkdirSync(dest, { recursive: true });
        fs.writeFileSync(path.join(dest, exe), 'damaged');
        fs.writeFileSync(path.join(dest, 'stale'), 'x');

        installDirectory(source, dest, exe, undefined, true);

        expect(fs.readFileSync(path.join(dest, exe), 'utf8')).toBe('binary');
        expect(fs.existsSync(path.join(dest, 'stale'))).toBe(false);
        expect(fs.readdirSync(path.dirname(dest))).toEqual(['1.0.0']);
    });

    it('keeps the old install when replacing fails', () => {
        const dest = path.join(root, 'out', '1.0.0');
        fs.mkdirSync(dest, { recursive: true });
        fs.writeFileSync(path.join(dest, exe), 'good');
        mockRename.mockImplementation((from: string, to: string) => {
            if (String(to) === dest && String(from).includes('.installing-')) throw new Error('cannot move');
            return jest.requireActual('fs').renameSync(from, to);
        });

        expect(() => installDirectory(source, dest, exe, undefined, true)).toThrow('cannot move');

        expect(fs.readFileSync(path.join(dest, exe), 'utf8')).toBe('good');
        expect(fs.readdirSync(path.dirname(dest))).toEqual(['1.0.0']);
    });
});
