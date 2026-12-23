const fs = require('node:fs');
const path = require('node:path');

const configPath = path.join(__dirname, '../../config/ports.json');

function validPort(value, allowZero = false) {
    return Number.isInteger(value) && value >= (allowZero ? 0 : 1) && value <= 65535;
}

function validate(ports, allowZero = false) {
    if (!ports || !validPort(ports.mainPort, allowZero) || !validPort(ports.agentPort) ||
        ports.mainPort === ports.agentPort) {
        throw new Error('Ports must be distinct whole numbers from 1 to 65535');
    }
    return { mainPort: ports.mainPort, agentPort: ports.agentPort };
}

function envPort(value, fallback, name) {
    if (value === undefined || value === '') return fallback;
    if (!/^\d+$/.test(value)) throw new Error(`${name} must be a whole port number`);
    return Number(value);
}

function createPortConfig(file = configPath, env = process.env) {
    function getConfig() {
        let contents;
        try {
            contents = fs.readFileSync(file, 'utf8');
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            return validate({
                mainPort: envPort(env.APP_PORT, 3000, 'APP_PORT'),
                agentPort: envPort(env.APP_AGENT_PORT, 3091, 'APP_AGENT_PORT')
            }, true);
        }
        return validate(JSON.parse(contents));
    }

    function setConfig(ports) {
        const valid = validate(ports);
        const temporary = `${file}.${process.pid}.tmp`;
        try {
            fs.writeFileSync(temporary, JSON.stringify(valid, null, 2) + '\n');
            fs.renameSync(temporary, file);
        } finally {
            try {
                fs.unlinkSync(temporary);
            } catch (error) {
                if (error.code !== 'ENOENT') throw error;
            }
        }
        return valid;
    }

    return { getConfig, setConfig };
}

module.exports = createPortConfig();
module.exports.createPortConfig = createPortConfig;
