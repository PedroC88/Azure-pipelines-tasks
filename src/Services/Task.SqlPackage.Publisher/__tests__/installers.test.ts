process.env.NODE_ENV = 'test';

import { findMatchingVersion } from '../sqlPackageInstaller';
import { isVersionSpecMatch } from '../sqlCmdInstaller';
import { compareVersions } from '../toolStore';

describe('version matching', () => {
    it('matches SqlPackage partial specs by leading version parts and picks the first (newest) match', () => {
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

    it('does not treat 17 as a match for 170', () => {
        const versions = [{ version: '170.2.70.1', downloadUrl: 'u', fileName: 'f' }];
        expect(findMatchingVersion(versions, '17')).toBeUndefined();
    });

    it('matches sqlcmd version specs by leading parts', () => {
        expect(isVersionSpecMatch('1.8.0', '1')).toBe(true);
        expect(isVersionSpecMatch('1.8.0', '1.8')).toBe(true);
        expect(isVersionSpecMatch('1.8.0', '1.7')).toBe(false);
        expect(isVersionSpecMatch('1.10.0', '1.1')).toBe(false);
    });

    it('compares versions numerically, not as text', () => {
        expect(compareVersions('170.2.70.10', '170.2.70.9')).toBeGreaterThan(0);
        expect(compareVersions('170.2.70.1', '170.2.70.1')).toBe(0);
        expect(compareVersions('162.0.52.1', '170.2.70.1')).toBeLessThan(0);
        expect(compareVersions('1.8', '1.8.0')).toBe(0);
    });
});
