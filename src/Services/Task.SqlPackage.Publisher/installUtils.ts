import * as path from 'path';
import * as fs from 'fs';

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

/**
 * Installs the contents of `source` as `destination` so that other jobs sharing the same
 * install directory never see a half-copied folder: the files are copied into a private
 * staging folder next to the destination and then moved into place with a single rename.
 *
 * `prepare` runs on the staging folder before the move (e.g. to mark binaries executable).
 * If another job finishes the same install first, its copy is kept and ours is discarded.
 */
export function installDirectory(
    source: string,
    destination: string,
    executableName: string,
    prepare?: (stagingDirectory: string) => void
): void {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    const staging = `${destination}.installing-${process.pid}-${Date.now()}`;

    try {
        copyDirectory(source, staging);
        if (prepare) {
            prepare(staging);
        }
        try {
            fs.renameSync(staging, destination);
        } catch (error) {
            // Lost the race: a concurrent job completed the same install. Use theirs.
            if (fs.existsSync(path.join(destination, executableName))) {
                console.log(`${destination} was installed by a concurrent job; using it.`);
                return;
            }
            throw error;
        }
    } finally {
        try {
            fs.rmSync(staging, { recursive: true, force: true });
        } catch {
            // best effort cleanup
        }
    }
}
