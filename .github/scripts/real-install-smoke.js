// Provisions SqlPackage and sqlcmd for real (network, no mocks) and runs them.
// Used by the scheduled "Real install check" workflow to catch upstream changes
// (release asset names, download URLs, archive layout) that unit tests cannot see.
//
// Usage: node real-install-smoke.js <extension dir> [version spec, default: latest]
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');

const extDir = path.resolve(process.argv[2] || 'src/Services/Task.SqlPackage.Publisher');
const spec = process.argv[3] || 'latest';

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'real-install-'));
process.env.AGENT_TOOLSDIRECTORY = path.join(work, 'toolcache');
process.env.AGENT_TEMPDIRECTORY = path.join(work, 'temp');
fs.mkdirSync(process.env.AGENT_TEMPDIRECTORY, { recursive: true });

const { ensureSqlPackage } = require(path.join(extDir, 'sqlPackageInstaller.js'));
const { ensureSqlCmd } = require(path.join(extDir, 'sqlCmdInstaller.js'));

function run(dir, exe, args) {
    const file = path.join(dir, process.platform === 'win32' ? `${exe}.exe` : exe);
    if (!fs.existsSync(file)) throw new Error(`${file} does not exist`);
    const result = spawnSync(file, args, { encoding: 'utf8' });
    const output = `${result.stdout || ''}${result.stderr || ''}`.trim();
    console.log(`> ${exe} ${args.join(' ')}\n${output}`);
    if (result.status !== 0 || !output) throw new Error(`${exe} ${args.join(' ')} failed (exit ${result.status})`);
}

(async () => {
    const tools = [
        { name: 'SqlPackage', ensure: ensureSqlPackage, exe: 'sqlpackage', args: ['/Version'] },
        { name: 'sqlcmd', ensure: ensureSqlCmd, exe: 'sqlcmd', args: ['--version'], skip: process.platform === 'darwin' }
    ];

    for (const tool of tools) {
        if (tool.skip) { console.log(`Skipping ${tool.name} on ${process.platform}`); continue; }

        console.log(`\n=== ${tool.name} via the agent tool cache ===`);
        run(await tool.ensure(spec, false), tool.exe, tool.args);

        console.log(`\n=== ${tool.name} via installDirectory (twice: second run must reuse) ===`);
        const installDir = path.join(work, 'install');
        const first = await tool.ensure(spec, false, installDir);
        run(first, tool.exe, tool.args);
        const second = await tool.ensure(spec, false, installDir);
        if (first !== second) throw new Error(`Second run resolved a different folder: ${first} vs ${second}`);

        console.log(`\n=== ${tool.name} with forceRedownload (replaces the installed copy) ===`);
        const forced = await tool.ensure(spec, true, installDir);
        if (forced !== first) throw new Error(`Force redownload resolved a different folder: ${forced} vs ${first}`);
        run(forced, tool.exe, tool.args);
        const leftovers = fs.readdirSync(path.dirname(first)).filter(n => n.includes('.installing-'));
        if (leftovers.length) throw new Error(`Staging folders left behind: ${leftovers.join(', ')}`);
    }
    console.log('\nReal install check passed.');
})().catch(err => { console.error(err); process.exit(1); }).finally(() => fs.rmSync(work, { recursive: true, force: true }));
