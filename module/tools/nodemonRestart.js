const fs = require('node:fs');

function getNodemonParentPid() {
    if (process.env.npm_lifecycle_event !== 'start') return null;

    let pid = process.ppid;
    for (let depth = 0; depth < 8 && pid > 1; depth++) {
        let commandLine;
        let status;
        try {
            commandLine = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
            status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
        } catch (error) {
            if (error.code === 'ENOENT' || error.code === 'EACCES') return null;
            throw error;
        }

        if (commandLine.split('\0').some(argument =>
            /(?:^|[\\/])nodemon(?:\.js)?$/.test(argument)
        )) return pid;

        const parent = /^PPid:\s+(\d+)$/m.exec(status);
        if (!parent || Number(parent[1]) === pid) return null;
        pid = Number(parent[1]);
    }
    return null;
}

function requestRestartAfterResponse(res, pid) {
    res.once('finish', () => {
        try {
            process.kill(pid, 'SIGHUP');
        } catch (error) {
            console.error('Unable to request Nodemon restart:', error);
        }
    });
}

module.exports = { getNodemonParentPid, requestRestartAfterResponse };
