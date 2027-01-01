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
 * If another job finishes the same install first, its copy is kept and ours is discarded,
 * unless `replaceExisting` is set: then the existing copy is moved aside, ours takes its
 * place, and the old one is deleted (it is put back if the move fails).
 */
export function installDirectory(
    source: string,
    destination: string,
    executableName: string,
    prepare?: (stagingDirectory: string) => void,
    replaceExisting = false
): void {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    const suffix = `${process.pid}-${Date.now()}`;
    const staging = `${destination}.installing-${suffix}`;
    const previous = `${destination}.replaced-${suffix}`;
    let movedAside = false;

    try {
        copyDirectory(source, staging);
        if (prepare) {
            prepare(staging);
        }
        if (fs.existsSync(destination)) {
            if (replaceExisting) {
                fs.renameSync(destination, previous);
                movedAside = true;
            } else if (!fs.existsSync(path.join(destination, executableName))) {
                // A finished install appears in one step, so a folder without the executable is a
                // leftover (for example an empty folder); clear it so the move can succeed.
                fs.rmSync(destination, { recursive: true, force: true });
            }
        }
        try {
            fs.renameSync(staging, destination);
        } catch (error) {
            if (movedAside) {
                fs.renameSync(previous, destination);
                movedAside = false;
                throw error;
            }
            // Lost the race: a concurrent job completed the same install. Use theirs.
            if (fs.existsSync(path.join(destination, executableName))) {
                console.log(`${destination} was installed by a concurrent job; using it.`);
                return;
            }
            throw error;
        }
    } finally {
        for (const leftover of [staging, previous]) {
            try {
                fs.rmSync(leftover, { recursive: true, force: true });
            } catch {
                // best effort cleanup
            }
        }
    }
}
