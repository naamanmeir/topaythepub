const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');

test('Nodemon restarts the app when the child requests a restart', async t => {
    if (process.platform !== 'linux') {
        t.skip('Nodemon parent detection uses Linux /proc');
        return;
    }

    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pub-nodemon-restart-'));
    const marker = path.join(directory, 'runs.txt');
    const probe = path.join(directory, 'probe.js');
    const helper = path.resolve(__dirname, '../module/tools/nodemonRestart');
    await fs.writeFile(probe, `
        const fs = require('node:fs');
        const { getNodemonParentPid, requestRestartAfterResponse } = require(${JSON.stringify(helper)});
        const pid = getNodemonParentPid();
        if (!pid) process.exit(2);
        const separator = String.fromCharCode(10);
        fs.appendFileSync(${JSON.stringify(marker)}, [process.pid, process.ppid, pid].join(',') + separator);
        if (fs.readFileSync(${JSON.stringify(marker)}, 'utf8').trim().split(separator).length === 1) {
            requestRestartAfterResponse({ once: (event, callback) => setImmediate(callback) }, pid);
            setInterval(() => {}, 1000);
        }
    `);

    const nodemon = spawn(process.execPath, [
        require.resolve('nodemon/bin/nodemon'),
        '--exec',
        process.execPath,
        probe
    ], {
        env: { ...process.env, npm_lifecycle_event: 'start' },
        stdio: ['ignore', 'pipe', 'pipe']
    });
    let output = '';
    nodemon.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
    nodemon.stderr.setEncoding('utf8').on('data', chunk => { output += chunk; });
    const exited = once(nodemon, 'exit');

    try {
        const deadline = Date.now() + 5000;
        let runs = [];
        while (Date.now() < deadline) {
            try {
                runs = (await fs.readFile(marker, 'utf8')).trim().split('\n').filter(Boolean);
            } catch (error) {
                if (error.code !== 'ENOENT') throw error;
            }
            if (runs.length >= 2 || nodemon.exitCode !== null) break;
            await new Promise(resolve => setTimeout(resolve, 25));
        }
        assert.equal(nodemon.exitCode, null, `Nodemon exited with ${nodemon.exitCode}; runs=${runs.length}; ${output}`);
        assert.equal(runs.length, 2, `Nodemon did not restart the child: ${runs.join('; ')}; ${output}`);
        assert.equal(runs[0].split(',')[2], runs[1].split(',')[2]);
    } finally {
        if (nodemon.exitCode === null) nodemon.kill('SIGTERM');
        await exited;
        await fs.rm(directory, { recursive: true, force: true });
    }
});
