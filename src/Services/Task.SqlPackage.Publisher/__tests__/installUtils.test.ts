import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { installDirectory } from '../installUtils';

// Uses the real file system (no mocks) to check the atomic install behaviour.
describe('installDirectory', () => {
    let root: string;
    let source: string;
    const exe = 'tool.exe';

    beforeEach(() => {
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

    it('rethrows when the rename fails and nothing valid is installed', () => {
        const dest = path.join(root, 'out', '1.0.0');
        fs.mkdirSync(dest, { recursive: true });
        fs.writeFileSync(path.join(dest, 'unrelated'), 'x'); // occupied, but no executable
        expect(() => installDirectory(source, dest, exe)).toThrow();
        expect(fs.readdirSync(path.dirname(dest))).toEqual(['1.0.0']);
    });

    it('two parallel installs of the same version both succeed and leave one complete copy', () => {
        const dest = path.join(root, 'out', '1.0.0');
        installDirectory(source, dest, exe);
        installDirectory(source, dest, exe);
        expect(fs.existsSync(path.join(dest, 'lib', 'a.dll'))).toBe(true);
        expect(fs.readdirSync(path.dirname(dest))).toEqual(['1.0.0']);
    });
});
