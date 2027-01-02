const mariadb = require('mariadb');
require("dotenv").config();
const systemTime = require('../tools/systemTime');
const bcrypt = require("bcrypt");

const pool = mariadb.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DB,
    connectionLimit: 25,
    initSql: "SET time_zone='+00:00'"
});

// Selects a DATETIME as its stored UTC value, to be shown with localized().
const utcColumn = column => `DATE_FORMAT(${column}, '%Y-%m-%d %H:%i:%s')`;

function localized(rows, field, pattern) {
    for (const row of rows) {
        if (row[field]) row[field] = systemTime.format(row[field], pattern);
    }
    return rows;
}

const tableClients = process.env.DB_TABLE_CLIENTS;
const tableOrders = process.env.DB_TABLE_ORDERS;
const tableProducts = process.env.DB_TABLE_PRODUCTS;
const tableUsers = process.env.DB_TABLE_USERS;
const tableSessions = process.env.DB_TABLE_SESSIONS;
const tablePosts = process.env.DB_TABLE_POSTS;
const tableFacts = process.env.DB_TABLE_FACTS;
const tablePersonalOrders = tableOrders ? tableOrders + '_personal_requests' : null;
const tablePersonalSettings = tableOrders ? tableOrders + '_personal_settings' : null;
const tablePersonalProfiles = tableOrders ? tableOrders + '_personal_profiles' : null;
const tablePersonalInvitations = tableOrders ? tableOrders + '_personal_invitations' : null;
const tablePersonalMessages = tableOrders ? tableOrders + '_personal_messages' : null;
const tablePersonalDirectory = tableOrders ? tableOrders + '_personal_directory' : null;
const tablePersonalAutomations = tableOrders ? tableOrders + '_personal_automations' : null;
const tablePersonalAutomationCounts = tableOrders ? tableOrders + '_personal_automation_counts' : null;
const tableSpotifySettings = tableOrders ? tableOrders + '_spotify_settings' : null;
const tableSpotifyPlaylists = tableOrders ? tableOrders + '_spotify_playlists' : null;
const tableSpotifyRequests = tableOrders ? tableOrders + '_spotify_requests' : null;
const tableQrLogins = tableOrders ? tableOrders + '_qr_logins' : null;
const tableQrVisits = tableOrders ? tableOrders + '_qr_visits' : null;
const tableQrOrders = tableOrders ? tableOrders + '_qr_orders' : null;
const tableGameScores = tableOrders ? tableOrders + '_game_scores' : null;
let supplyStore;
function getSupplyStore() {
    if (!supplyStore) supplyStore = require('./supply').createSupplyStore(pool, tableOrders, tableProducts);
    return supplyStore;
}
Object.defineProperty(exports, 'supply', { get: getSupplyStore });
let accountingStore;
Object.defineProperty(exports, 'accounting', { get() {
    if (!accountingStore) accountingStore = require('./accounting').createAccountingStore(pool, {
        clients: tableClients, orders: tableOrders
    }, systemTime);
    return accountingStore;
} });
const personalSettings = require('../tools/personalSettings');
const personalAutomations = require('../tools/personalAutomations');

function quoteTable(name) {
    if (!name) throw new Error('Database table name is not configured');
    return '`' + name.replace(/`/g, '``') + '`';
}

exports.dbGetUsageStatistics = async function() {
    const clients = quoteTable(tableClients);
    const orders = quoteTable(tableOrders);
    const products = quoteTable(tableProducts);
    const posts = quoteTable(tablePosts);
    const users = quoteTable(tableUsers);
    const rows = await pool.query(`SELECT * FROM
        (SELECT COUNT(*) AS clients, COALESCE(SUM(\`sum\`), 0) AS balance,
            COUNT(CASE WHEN \`sum\` > 0 THEN 1 END) AS clientsWithBalance
         FROM ${clients} WHERE account >= 50) AS client_stats
        CROSS JOIN
        (SELECT COUNT(*) AS orders,
            COUNT(CASE WHEN \`time\` >= ? AND \`time\` < ? THEN 1 END) AS ordersToday,
            COUNT(DISTINCT CASE WHEN \`time\` >= ? AND \`time\` < ? THEN clientid END) AS clientsOrderedToday,
            COALESCE(SUM(CASE WHEN \`time\` >= ? AND \`time\` < ? THEN \`sum\` ELSE 0 END), 0) AS orderValueToday,
            COUNT(CASE WHEN sign = 0 THEN 1 END) AS unreportedOrders,
            COALESCE(SUM(CASE WHEN sign = 0 THEN \`sum\` ELSE 0 END), 0) AS unreportedOrderValue
         FROM ${orders}
         WHERE clientid IN (SELECT id FROM ${clients} WHERE account >= 50)) AS order_stats
        CROSS JOIN
        (SELECT COUNT(*) AS products, COUNT(CASE WHEN stock > 0 THEN 1 END) AS availableProducts
         FROM ${products}) AS product_stats
        CROSS JOIN (SELECT COUNT(*) AS posts FROM ${posts}) AS post_stats
        CROSS JOIN (SELECT COUNT(*) AS staff FROM ${users}) AS staff_stats`,
    Array(3).fill(systemTime.dayRange().map(sqlUtc)).flat());
    return Object.fromEntries(Object.entries(rows[0]).map(([key, value]) => [key, Number(value)]));
};

exports.dbGetServerVersion = async function() {
    const rows = await pool.query('SELECT VERSION() AS version');
    return rows[0].version;
};

//-----------------------------INIT----------------------------------//
exports.dbConnectionTest = async function() {
    try {
        await pool.getConnection();
    } catch (error) {
        console.error(error);
        process.exit(1);
    }
};

exports.createUserTable = async function() {
    try {
        return await pool.query("CREATE TABLE IF NOT EXISTS `" + tableUsers +
            "`(`userId` INT NOT NULL AUTO_INCREMENT," +
            "`class` INT NOT NULL DEFAULT '100'," +
            "`user` VARCHAR(45) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT 'user'," +
            "`password` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT 'pass'," +
            "`session_version` INT UNSIGNED NOT NULL DEFAULT 0," +
            "PRIMARY KEY (`userId`));"
        );
    } catch (err) {
        console.error("Error creating user table:", err);
        throw err;
    }
};

exports.createSessionTable = async function() {
    try {
        return await pool.query("CREATE TABLE IF NOT EXISTS `" + tableSessions +
            "`(`sessionId` INT NOT NULL AUTO_INCREMENT," +
            "`time` DATE ," +
            "`userClass` INT NOT NULL DEFAULT '100'," +
            "`userName` VARCHAR(45) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT 'userDefault'," +
            "`session` TEXT(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin ," +
            "PRIMARY KEY (`sessionId`));"
        );
    } catch (err) {
        console.error("Error creating session table:", err);
        throw err;
    }
};

exports.dbCreateTableClients = async function() {
    try {
        return await pool.query("CREATE TABLE IF NOT EXISTS `" + tableClients +
            "`(`id` INT NOT NULL AUTO_INCREMENT," +
            "`last_action` DATETIME NOT NULL DEFAULT (now())," +
            "`sum` INT NOT NULL DEFAULT '0'," +
            "`account` INT NOT NULL DEFAULT '1'," +
            "`name` CHAR(99) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL," +
            "`nick` CHAR(99) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL," +
            "PRIMARY KEY (`id`));"
        );
    } catch (err) {
        console.error("Error creating clients table:", err);
        throw err;
    }
};

exports.dbCreateTableOrders = async function() {
    try {
        return await pool.query("CREATE TABLE IF NOT EXISTS `" + tableOrders +
            "`(`orderid` INT NOT NULL AUTO_INCREMENT," +
            "`sign` INT NOT NULL DEFAULT '0'," +
            "`time` DATETIME NOT NULL DEFAULT (now())," +
            "`info` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin," +
            "`sum` INT NOT NULL DEFAULT '0'," +
            "`clientid` INT NOT NULL DEFAULT '1'," +
            "`client` CHAR(99) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL," +
            "PRIMARY KEY (`orderid`));"
        );
    } catch (err) {
        console.error("Error creating orders table:", err);
        throw err;
    }
};

exports.dbCreateTableProducts = async function() {
    try {
        return await pool.query("CREATE TABLE IF NOT EXISTS `" + tableProducts +
            "`(`itemid` INT NOT NULL AUTO_INCREMENT," +
            "`itemorder` INT NOT NULL DEFAULT '1'," +
            "`stock` INT NOT NULL DEFAULT '0'," +
            "`price` INT NOT NULL DEFAULT '10'," +
            "`itemname` CHAR(99) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT 'beer'," +
            "`itemimgpath` VARCHAR(1024) NOT NULL DEFAULT 'img/items/1.png'," +
            "PRIMARY KEY (`itemid`));"
        );
    } catch (err) {
        console.error("Error creating products table:", err);
        throw err;
    }
};

exports.dbCreateTablePosts = async function() {
    try {
        return await pool.query("CREATE TABLE IF NOT EXISTS `" + tablePosts + "`(" +
            "`postid` INT NOT NULL AUTO_INCREMENT," +
            "`date` DATE," +
            "`user` INT," +
            "`post` TEXT(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin," +
            "`img` VARCHAR(1024)," +
            "`pin` INT," +
            "`display_enabled` TINYINT NOT NULL DEFAULT 1," +
            "`display_order` INT NOT NULL DEFAULT 0," +
            "`display_priority` INT NOT NULL DEFAULT 1," +
            "`display_duration_min` INT NOT NULL DEFAULT 5," +
            "`display_is_temporary` TINYINT NOT NULL DEFAULT 0," +
            "`display_expires_at` DATETIME NULL," +
            "PRIMARY KEY (`postid`)" +
            ");"
        );
    } catch (err) {
        console.error("Error creating posts table:", err);
        throw err;
    }
};

async function columnExists(table, column) {
    const sql = "SELECT COUNT(*) AS count FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?;";
    const rows = await pool.query(sql, [table, column]);
    return rows && rows[0] && rows[0].count > 0;
}

exports.dbEnsurePostColumns = async function() {
    const columns = [
        { name: 'display_enabled', definition: 'TINYINT NOT NULL DEFAULT 1' },
        { name: 'display_order', definition: 'INT NOT NULL DEFAULT 0' },
        { name: 'display_priority', definition: 'INT NOT NULL DEFAULT 1' },
        { name: 'display_duration_min', definition: 'INT NOT NULL DEFAULT 5' },
        { name: 'display_is_temporary', definition: 'TINYINT NOT NULL DEFAULT 0' },
        { name: 'display_expires_at', definition: 'DATETIME NULL' }
    ];
    for (const column of columns) {
        const exists = await columnExists(tablePosts, column.name);
        if (exists) {
            continue;
        }
        const sql = `ALTER TABLE ${tablePosts} ADD COLUMN ${column.name} ${column.definition};`;
        await pool.query(sql);
    }
};

exports.dbCreateTableFacts = async function() {
    try {
        return await pool.query("CREATE TABLE IF NOT EXISTS `" + tableFacts + "`(" +
            "`factid` INT NOT NULL AUTO_INCREMENT," +
            "`date` DATE," +
            "`level` INT NOT NULL DEFAULT 50," +
            "`fact` TEXT(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin," +
            "`sort_order` INT NOT NULL DEFAULT 0," +
            "PRIMARY KEY (`factid`)" +
            ");"
        );
    } catch (err) {
        console.error("Error creating facts table:", err);
        throw err;
    }
};

exports.dbEnsureFactPriority = async function() {
    const table = quoteTable(tableFacts);
    const columns = await pool.query(
        "SELECT COLUMN_DEFAULT AS columnDefault, IS_NULLABLE AS nullable FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'level'",
        [tableFacts]
    );
    if (!columns.length) {
        await pool.query(`ALTER TABLE ${table} ADD COLUMN level INT NOT NULL DEFAULT 50`);
        return;
    }

    if (columns[0].nullable === 'YES' || Number(columns[0].columnDefault) !== 50) {
        await pool.query(`UPDATE ${table} SET level = CASE WHEN level IS NULL OR level = 0 THEN 50 ELSE LEAST(100, GREATEST(0, level)) END`);
        await pool.query(`ALTER TABLE ${table} MODIFY COLUMN level INT NOT NULL DEFAULT 50`);
    } else {
        await pool.query(`UPDATE ${table} SET level = LEAST(100, GREATEST(0, level)) WHERE level < 0 OR level > 100`);
    }
};

exports.dbEnsureFactOrder = async function() {
    const table = quoteTable(tableFacts);
    if (!(await columnExists(tableFacts, 'sort_order'))) {
        await pool.query(`ALTER TABLE ${table} ADD COLUMN sort_order INT NULL`);
    }
    await pool.query(`UPDATE ${table} SET sort_order = factid WHERE sort_order IS NULL`);
    await pool.query(`ALTER TABLE ${table} MODIFY COLUMN sort_order INT NOT NULL DEFAULT 0`);
};

// Create the database itself if it is missing (needs CREATE privilege).
async function ensureDatabase() {
    const dbName = process.env.DB_DB;
    const conn = await mariadb.createConnection({
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        port: process.env.DB_PORT ? Number(process.env.DB_PORT) : undefined
    });
    try {
        await conn.query("CREATE DATABASE IF NOT EXISTS `" + dbName.replace(/`/g, "``") +
            "` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;");
    } finally {
        await conn.end();
    }
}

// Ordered, idempotent schema steps. ADD EVERY FUTURE TABLE / COLUMN / INDEX CHANGE HERE
// (as a new step at the end) so it is applied on every startup and by `npm run init-db`.
const schemaSteps = [
    { name: "users table", run: () => exports.createUserTable() },
    { name: "sessions table", run: () => exports.createSessionTable() },
    { name: "clients table", run: () => exports.dbCreateTableClients() },
    { name: "orders table", run: () => exports.dbCreateTableOrders() },
    { name: "products table", run: () => exports.dbCreateTableProducts() },
    { name: "posts table", run: () => exports.dbCreateTablePosts() },
    { name: "posts columns", run: () => exports.dbEnsurePostColumns() },
    { name: "facts table", run: () => exports.dbCreateTableFacts() },
    { name: "fact priority", run: () => exports.dbEnsureFactPriority() },
    { name: "fact order", run: () => exports.dbEnsureFactOrder() },
    { name: "default admin user", run: ensureDefaultAdmin },
    { name: "personal order requests", run: () => pool.query(`CREATE TABLE IF NOT EXISTS ${quoteTable(tablePersonalOrders)} (
        request_id CHAR(36) NOT NULL PRIMARY KEY,
        client_id INT NOT NULL,
        fingerprint CHAR(64) NOT NULL,
        order_id BIGINT DEFAULT NULL,
        total INT DEFAULT NULL
    ) ENGINE=InnoDB`) },
    { name: "personal settings", run: () => pool.query(`CREATE TABLE IF NOT EXISTS ${quoteTable(tablePersonalSettings)} (
        id INT PRIMARY KEY, settings TEXT NOT NULL, session_version INT NOT NULL DEFAULT 0
    ) ENGINE=InnoDB`) },
    { name: "personal profiles", run: () => pool.query(`CREATE TABLE IF NOT EXISTS ${quoteTable(tablePersonalProfiles)} (
        client_id INT PRIMARY KEY, session_version INT NOT NULL DEFAULT 0, allowed_products TEXT DEFAULT NULL
    ) ENGINE=InnoDB`) },
    { name: "personal invitations", run: () => pool.query(`CREATE TABLE IF NOT EXISTS ${quoteTable(tablePersonalInvitations)} (
        token_hash CHAR(64) PRIMARY KEY, client_id INT NOT NULL, expires_at DATETIME NOT NULL, used_at DATETIME DEFAULT NULL
    ) ENGINE=InnoDB`) },
    { name: "personal messages", run: () => pool.query(`CREATE TABLE IF NOT EXISTS ${quoteTable(tablePersonalMessages)} (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY, client_id INT NOT NULL, message TEXT NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, read_at DATETIME DEFAULT NULL
    ) ENGINE=InnoDB`) },
    { name: "personal message read state", run: () => pool.query(`ALTER TABLE ${quoteTable(tablePersonalMessages)}
        ADD COLUMN IF NOT EXISTS read_at DATETIME DEFAULT NULL`) },
    { name: "personal default settings", run: () => pool.query(
        `INSERT IGNORE INTO ${quoteTable(tablePersonalSettings)} (id, settings) VALUES (1, ?)`, [JSON.stringify(personalSettings.defaults)]) },
    { name: "personal directory", run: () => pool.query(`CREATE TABLE IF NOT EXISTS ${quoteTable(tablePersonalDirectory)} (
        client_id INT PRIMARY KEY, registered TINYINT NOT NULL DEFAULT 0, registered_at DATETIME DEFAULT NULL,
        last_activity DATETIME DEFAULT NULL, blocked TINYINT NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT ''
    ) ENGINE=InnoDB`) },
    { name: "personal automations", run: () => pool.query(`CREATE TABLE IF NOT EXISTS ${quoteTable(tablePersonalAutomations)} (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY, system_key VARCHAR(32) DEFAULT NULL UNIQUE,
        name VARCHAR(100) NOT NULL, trigger_key VARCHAR(64) NOT NULL, enabled TINYINT NOT NULL,
        message TEXT NOT NULL, threshold INT DEFAULT NULL, schedule_time CHAR(5) DEFAULT NULL,
        schedule_days VARCHAR(32) DEFAULT NULL, next_run_at DATETIME DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4`) },
    { name: "personal automation columns", run: () => pool.query(`ALTER TABLE ${quoteTable(tablePersonalAutomations)}
        ADD COLUMN IF NOT EXISTS threshold INT DEFAULT NULL,
        ADD COLUMN IF NOT EXISTS schedule_time CHAR(5) DEFAULT NULL,
        ADD COLUMN IF NOT EXISTS schedule_days VARCHAR(32) DEFAULT NULL,
        ADD COLUMN IF NOT EXISTS next_run_at DATETIME DEFAULT NULL`) },
    { name: "personal automation counters", run: () => pool.query(`CREATE TABLE IF NOT EXISTS ${quoteTable(tablePersonalAutomationCounts)} (
        client_id INT PRIMARY KEY, login_count BIGINT NOT NULL DEFAULT 0, order_count BIGINT NOT NULL DEFAULT 0
    ) ENGINE=InnoDB`) },
    { name: "personal automation defaults", run: async () => {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            const result = await connection.query(`INSERT IGNORE INTO ${quoteTable(tablePersonalAutomations)}
                (system_key, name, trigger_key, enabled, message) VALUES ('bootstrap', '', '', 0, '')`);
            if (Number(result.affectedRows) === 1) {
                await connection.query(`INSERT INTO ${quoteTable(tablePersonalAutomations)}
                    (name, trigger_key, enabled, message) VALUES (?, 'first_login', 1, ?)`,
                ['הודעת ברוכים הבאים', 'ברוכים הבאים, {{name}}!']);
            }
            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    } },
    { name: "personal message audio", run: () => pool.query(`ALTER TABLE ${quoteTable(tablePersonalMessages)}
        ADD COLUMN IF NOT EXISTS audio_file CHAR(36) DEFAULT NULL,
        ADD COLUMN IF NOT EXISTS audio_request_id CHAR(36) DEFAULT NULL,
        ADD UNIQUE INDEX IF NOT EXISTS personal_audio_request (audio_request_id, client_id)`) },
    { name: "staff session version", run: () => pool.query(`ALTER TABLE ${quoteTable(tableUsers)}
        ADD COLUMN IF NOT EXISTS session_version INT UNSIGNED NOT NULL DEFAULT 0`) },
    { name: "QR login links", run: () => pool.query(`CREATE TABLE IF NOT EXISTS ${quoteTable(tableQrLogins)} (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY, nonce CHAR(32) NOT NULL, code_hash CHAR(64) NOT NULL UNIQUE,
        label VARCHAR(80) NOT NULL, created_by VARCHAR(45) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, expires_at DATETIME NOT NULL,
        revoked_at DATETIME DEFAULT NULL, uses INT NOT NULL DEFAULT 0, last_used_at DATETIME DEFAULT NULL,
        design MEDIUMTEXT DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`) },
    { name: "QR login controls", run: () => pool.query(`ALTER TABLE ${quoteTable(tableQrLogins)}
        ADD COLUMN IF NOT EXISTS paused TINYINT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS max_entries INT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS session_minutes INT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS open_from CHAR(5) DEFAULT NULL,
        ADD COLUMN IF NOT EXISTS open_to CHAR(5) DEFAULT NULL,
        ADD COLUMN IF NOT EXISTS open_days VARCHAR(7) NOT NULL DEFAULT '0123456'`) },
    { name: "QR login visits", run: () => pool.query(`CREATE TABLE IF NOT EXISTS ${quoteTable(tableQrVisits)} (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY, link_id INT NOT NULL,
        result VARCHAR(16) NOT NULL DEFAULT 'entered',
        entered_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, ended_at DATETIME DEFAULT NULL,
        ip VARCHAR(45) DEFAULT NULL, device VARCHAR(40) DEFAULT NULL,
        orders INT NOT NULL DEFAULT 0, total INT NOT NULL DEFAULT 0,
        INDEX qr_visit_link (link_id, id)
    ) ENGINE=InnoDB`) },
    { name: "QR visit device details", run: () => pool.query(`ALTER TABLE ${quoteTable(tableQrVisits)}
        ADD COLUMN IF NOT EXISTS link_label VARCHAR(80) DEFAULT NULL,
        ADD COLUMN IF NOT EXISTS device_id CHAR(32) DEFAULT NULL,
        ADD COLUMN IF NOT EXISTS user_agent VARCHAR(400) DEFAULT NULL,
        ADD COLUMN IF NOT EXISTS details TEXT DEFAULT NULL`) },
    { name: "QR visit orders", run: () => pool.query(`CREATE TABLE IF NOT EXISTS ${quoteTable(tableQrOrders)} (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY, visit_id BIGINT NOT NULL,
        order_id INT NOT NULL, client_id INT NOT NULL, client VARCHAR(100) DEFAULT NULL,
        info TEXT DEFAULT NULL, total INT NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX qr_order_visit (visit_id), INDEX qr_order_order (order_id)
    ) ENGINE=InnoDB`) },
    { name: "Spotify settings", run: () => pool.query(`CREATE TABLE IF NOT EXISTS ${quoteTable(tableSpotifySettings)} (
        id INT PRIMARY KEY, enabled TINYINT NOT NULL DEFAULT 0, device_id VARCHAR(128) DEFAULT NULL,
        normal_playlist CHAR(22) DEFAULT NULL, max_volume INT NOT NULL DEFAULT 100,
        auth_generation INT UNSIGNED NOT NULL DEFAULT 0
    ) ENGINE=InnoDB`) },
    { name: "Spotify default settings", run: () => pool.query(`INSERT IGNORE INTO ${quoteTable(tableSpotifySettings)}
        (id, enabled) VALUES (1, 0)`) },
    { name: "Spotify customer playlists", run: () => pool.query(`CREATE TABLE IF NOT EXISTS ${quoteTable(tableSpotifyPlaylists)} (
        client_id INT PRIMARY KEY, playlist_id CHAR(22) NOT NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        last_validated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB`) },
    { name: "Spotify customer playlist timestamps", run: () => pool.query(`ALTER TABLE ${quoteTable(tableSpotifyPlaylists)}
        ADD COLUMN IF NOT EXISTS updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        ADD COLUMN IF NOT EXISTS last_validated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP`) },
    { name: "Spotify customer playback preference", run: () => pool.query(`ALTER TABLE ${quoteTable(tableSpotifyPlaylists)}
        ADD COLUMN IF NOT EXISTS playback_preference VARCHAR(16) NOT NULL DEFAULT 'share'`) },
    { name: "Spotify order requests", run: () => pool.query(`CREATE TABLE IF NOT EXISTS ${quoteTable(tableSpotifyRequests)} (
        order_id BIGINT NOT NULL PRIMARY KEY, client_id INT NOT NULL, playlist_id CHAR(22) NOT NULL,
        request_source VARCHAR(16) NOT NULL DEFAULT 'automatic',
        status VARCHAR(16) NOT NULL DEFAULT 'pending', created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        track_uri VARCHAR(128) DEFAULT NULL, snapshot TEXT DEFAULT NULL, error_code VARCHAR(32) DEFAULT NULL,
        attempts INT NOT NULL DEFAULT 0, retry_after_ms BIGINT NOT NULL DEFAULT 0,
        INDEX spotify_status (status, order_id)
    ) ENGINE=InnoDB`) },
    { name: "Spotify volume limit", run: () => pool.query(`ALTER TABLE ${quoteTable(tableSpotifySettings)}
        ADD COLUMN IF NOT EXISTS max_volume INT NOT NULL DEFAULT 100`) },
    { name: "Spotify retry state", run: () => pool.query(`ALTER TABLE ${quoteTable(tableSpotifyRequests)}
        ADD COLUMN IF NOT EXISTS attempts INT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS retry_after_ms BIGINT NOT NULL DEFAULT 0`) },
    { name: "Spotify authorization generation", run: () => pool.query(`ALTER TABLE ${quoteTable(tableSpotifySettings)}
        ADD COLUMN IF NOT EXISTS auth_generation INT UNSIGNED NOT NULL DEFAULT 0`) },
    { name: "Spotify request source", run: () => pool.query(`ALTER TABLE ${quoteTable(tableSpotifyRequests)}
        ADD COLUMN IF NOT EXISTS request_source VARCHAR(16) NOT NULL DEFAULT 'automatic'`) },
    { name: "Spotify request timing", run: () => pool.query(`ALTER TABLE ${quoteTable(tableSpotifyRequests)}
        ADD COLUMN IF NOT EXISTS playback_timing VARCHAR(16) NOT NULL DEFAULT 'next'`) },
    { name: "Spotify request playback policy", run: () => pool.query(`ALTER TABLE ${quoteTable(tableSpotifyRequests)}
        ADD COLUMN IF NOT EXISTS playback_policy VARCHAR(16) NOT NULL DEFAULT 'standard'`) },
    { name: "Spotify test requests", run: async () => {
        if (!await columnExists(tableSpotifyRequests, 'request_id')) {
            await pool.query(`ALTER TABLE ${quoteTable(tableSpotifyRequests)}
                DROP PRIMARY KEY, MODIFY order_id BIGINT DEFAULT NULL,
                ADD COLUMN request_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY FIRST,
                ADD UNIQUE INDEX spotify_order (order_id)`);
        }
    } },
    { name: "retire automatic Spotify orders", run: async () => {
        if (process.env.APP_PORT_ROLE === 'agent') return;
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            const settings = await connection.query(`UPDATE ${quoteTable(tableSpotifySettings)} SET enabled = 0 WHERE enabled <> 0`);
            const requests = await connection.query(`UPDATE ${quoteTable(tableSpotifyRequests)}
                SET status = 'skipped', error_code = 'automatic_retired'
                WHERE request_source = 'automatic' AND status = 'pending'`);
            if (Number(settings.affectedRows) || Number(requests.affectedRows)) {
                await require('../tools/auditLog').recordAction({ action: '/jobs/spotify-retire-automatic', outcome: 'succeeded' });
            }
            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    } },
    { name: "customer RGB color", run: () => pool.query(`ALTER TABLE ${quoteTable(tableClients)}
        ADD COLUMN IF NOT EXISTS rgb_color CHAR(7) NULL`) }
];
schemaSteps.push({ name: 'supply tables', run: async () => {
    for (const sql of getSupplyStore().schema) await pool.query(sql);
} });
schemaSteps.push({ name: 'game scores', run: () => pool.query(`CREATE TABLE IF NOT EXISTS ${quoteTable(tableGameScores)} (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    client_id INT NOT NULL,
    game VARCHAR(32) NOT NULL,
    score INT NOT NULL,
    items INT NOT NULL DEFAULT 0,
    combo INT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY client_game (client_id, game, score),
    KEY game_score (game, score)
) ENGINE=InnoDB`) });
schemaSteps.push({ name: 'game progress', run: () => pool.query(`ALTER TABLE ${quoteTable(tableGameScores)}
    ADD COLUMN IF NOT EXISTS level INT NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS cleared BOOLEAN NOT NULL DEFAULT FALSE`) });

// A customer's standing in one game, from all of their rounds.
async function gameSummary(clientId, game) {
    const rows = await pool.query(`SELECT COUNT(*) AS rounds, COALESCE(SUM(score), 0) AS total,
        COALESCE(MAX(score), 0) AS best, COALESCE(MAX(level + IF(cleared, 1, 0)), 1) AS level
        FROM ${quoteTable(tableGameScores)} WHERE client_id = ? AND game = ?`,
    [clientId, game]);
    return { rounds: Number(rows[0].rounds), total: Number(rows[0].total), best: Number(rows[0].best),
        ...(game === 'picking' ? { level: Number(rows[0].level) } : {}) };
}

// A customer's saved standing in each game.
exports.dbGetGameScores = async function(clientId) {
    const rows = await pool.query(`SELECT game, COUNT(*) AS rounds, COALESCE(SUM(score), 0) AS total,
        COALESCE(MAX(score), 0) AS best, COALESCE(MAX(level + IF(cleared, 1, 0)), 1) AS level FROM ${quoteTable(tableGameScores)}
        WHERE client_id = ? GROUP BY game ORDER BY game`, [clientId]);
    return rows.map(row => ({ game: row.game, rounds: Number(row.rounds), total: Number(row.total), best: Number(row.best),
        ...(row.game === 'picking' ? { level: Number(row.level) } : {}) }));
};

// Saves a scored round; null when the customer no longer exists.
exports.dbAddGameScore = async function(clientId, game, { score, items, combo, level = 1, cleared = false }) {
    const before = await gameSummary(clientId, game);
    const result = await pool.query(`INSERT INTO ${quoteTable(tableGameScores)} (client_id, game, score, items, combo, level, cleared)
        SELECT id, ?, ?, ?, ?, ?, ? FROM ${quoteTable(tableClients)} WHERE id = ?`, [game, score, items, combo, level, cleared, clientId]);
    if (!result.affectedRows) return null;
    return { ...await gameSummary(clientId, game), isBest: before.rounds > 0 && score > before.best };
};

async function ensureDefaultAdmin() {
    const rows = await pool.query("SELECT COUNT(*) AS count FROM `" + tableUsers + "`;");
    if (Number(rows[0].count) > 0) return;
    if (!process.env.DEFAULTADMIN || !process.env.DEFAULTADMINPASS) {
        console.warn("DEFAULTADMIN / DEFAULTADMINPASS not set, skipping default admin creation");
        return;
    }
    const hash = await bcrypt.hash(process.env.DEFAULTADMINPASS, 10);
    const res = await exports.createUser(process.env.DEFAULTADMIN, hash, 0);
}

exports.dbInitSchema = async function() {
    await ensureDatabase();
    for (const step of schemaSteps) {
        try {
            await step.run();
        } catch (err) {
            console.error("Database init failed at step '" + step.name + "':", err);
            throw err;
        }
    }
};

exports.dbClose = async function() {
    await pool.end();
};

exports.connectionStatus = async function() {
};

//--------------------------------USER MANAGE--------------------------//
exports.createUser = async function(user, password, userclass) {
    try {
        let ifExist = await checkUserExist(user);
        if (ifExist && ifExist.length != 0) {
            return [0, user, `A USER NAME ${user} ALLREADY EXIST IN TABLE , ABORTING`];
        } else {
            let sql = `INSERT INTO ${tableUsers} (user,password,class) VALUES (?,?,?);`;
            let values = [user, password, userclass];
            await pool.query(sql, values);
            return [1, user, `USER ${user} ADDED TO USER TABLE , CONTINUE`];
        }
    } catch (err) {
        console.error("Error creating user:", err);
        throw err;
    }
};

exports.listUsers = async function() {
    return await pool.query(`SELECT userId, user, class FROM ${tableUsers} ORDER BY class, user;`);
};

exports.getUserById = async function(id) {
    const rows = await pool.query(`SELECT userId, user, class FROM ${tableUsers} WHERE userId = ?;`, [id]);
    return rows[0] || null;
};

exports.countUsersInClass = async function(userclass) {
    const rows = await pool.query(`SELECT COUNT(*) AS count FROM ${tableUsers} WHERE class = ?;`, [userclass]);
    return Number(rows[0].count);
};

// fields: { user?, class?, password? (already hashed) }
exports.updateUser = async function(id, fields) {
    const sets = [];
    const values = [];
    if (fields.user !== undefined) {
        const dup = await pool.query(`SELECT userId FROM ${tableUsers} WHERE user = ? AND userId <> ?;`, [fields.user, id]);
        if (dup.length) return { ok: false, error: `Username "${fields.user}" already exists` };
        sets.push('user = ?'); values.push(fields.user);
    }
    if (fields.class !== undefined) { sets.push('class = ?'); values.push(fields.class); }
    if (fields.password !== undefined) { sets.push('password = ?'); values.push(fields.password); }
    if (!sets.length) return { ok: false, error: 'Nothing to update' };
    sets.push('session_version = session_version + 1');
    values.push(id);
    const result = await pool.query(`UPDATE ${tableUsers} SET ${sets.join(', ')} WHERE userId = ?;`, values);
    if (Number(result.affectedRows) !== 1) return { ok: false, error: 'User not found' };
    return { ok: true };
};

exports.deleteUser = async function(id) {
    await pool.query(`DELETE FROM ${tableUsers} WHERE userId = ?;`, [id]);
};

exports.userLogin = async function(user, password) {
    try {
        let userQuery = await checkUserExist(user);
        if (userQuery && userQuery.length == 0) {
            return [0, user, `A USER NAME ${user} NOT EXIST IN TABLE , ACCESS DENIED`];
        } else {
            const hashedPassword = userQuery[0].password;
            if (await bcrypt.compare(password, hashedPassword)) {
                return [2, user, `USER ${user} IS VALID AND AUTHENTICTED, ACCESS GRANTED`, {
                    userId: Number(userQuery[0].userId),
                    userclass: Number(userQuery[0].class),
                    sessionVersion: Number(userQuery[0].session_version)
                }];
            } else {
                return [1, user, `USER ${user} USED WRONG PASSWORD , ACCESS DENIED`];
            }
        }
    } catch (err) {
        console.error("Error logging in:", err);
        throw err;
    }
};

async function checkUserExist(user) {
    const sql = `SELECT * FROM ${tableUsers} WHERE user = ?;`;
    return await pool.query(sql, [user]);
};

exports.getUserClassByName = async function getUserClassByName(user) {
    const sql = `SELECT class FROM ${tableUsers} WHERE user = ?;`;
    let userClass = await pool.query(sql, [user]);
    return userClass[0].class;
};

exports.getStaffSessionState = async function(id) {
    const rows = await pool.query(`SELECT userId, user, class, session_version FROM ${quoteTable(tableUsers)} WHERE userId = ?`, [id]);
    return rows[0] || null;
};

exports.getUserTableLength = async function getUserTableLength() {
    const sql = (`SELECT * FROM ${tableUsers};`)
    let userLength = await pool.query(sql);
    return userLength.length;
};

//----------------------------------------SESSION MANAGE-----------------------//

exports.storeSession = async function storeSession(username, userclass, session) {
    const sql = `INSERT INTO ${tableSessions} (time,userClass,userName,session) VALUES (NOW(),?,?,?);`;
    let storeSession = await pool.query(sql, [userclass, username, session]);
    return parseInt(storeSession.insertId);
};

exports.findSession = async function findSession(session) {
    const sql = `SELECT * FROM ${tableSessions} WHERE session = ?`;
    let results = await pool.query(sql, [session]);
    return (results.length === 1);
};

exports.removeSession = async function removeSession(sessionId) {
    const sql = `DELETE FROM ${tableSessions} WHERE sessionId = ?;`;
    return await pool.query(sql, [sessionId]);
};

exports.dbGetActiveSessions = async function() {
    const sessions = quoteTable(tableSessions);
    return await pool.query(`SELECT sessionId, time, userClass, userName, session FROM ${sessions};`);
};

//-----------------------GET PRODUCTS IF YESH----------------------//
exports.dbGetProducts = async function() {
    return await pool.query("SELECT * FROM " + tableProducts +
        " WHERE stock > 0 ORDER BY itemorder ASC;");
};

exports.dbPersonalSearchClients = function(query) {
    const term = '%' + query.replace(/[\\%_]/g, '\\$&') + '%';
    return pool.query(`SELECT id, name, nick FROM ${quoteTable(tableClients)}
        WHERE name LIKE ? OR nick LIKE ? ORDER BY name LIMIT 30`, [term, term]);
};

exports.dbPersonalClient = async function(id) {
    const rows = await pool.query(`SELECT id, name, nick, account, \`sum\` AS balance
        FROM ${quoteTable(tableClients)} WHERE id = ?`, [id]);
    return rows[0] || null;
};

exports.dbPersonalDirectory = function() {
    return pool.query(`SELECT c.id, c.name, c.nick, c.account, d.registered, d.registered_at,
        d.last_activity, d.blocked, COALESCE(p.session_version, 0) AS session_version
        FROM ${quoteTable(tableClients)} c
        LEFT JOIN ${quoteTable(tablePersonalDirectory)} d ON d.client_id = c.id
        LEFT JOIN ${quoteTable(tablePersonalProfiles)} p ON p.client_id = c.id ORDER BY c.name`);
};

exports.dbPersonalDirectoryEntry = async function(clientId) {
    const rows = await pool.query(`SELECT registered, registered_at, last_activity, blocked, notes
        FROM ${quoteTable(tablePersonalDirectory)} WHERE client_id = ?`, [clientId]);
    return rows[0] || { registered: 0, registered_at: null, last_activity: null, blocked: 0, notes: '' };
};

exports.dbRememberPersonalRegistration = function(clientId, knownDate) {
    return pool.query(`INSERT INTO ${quoteTable(tablePersonalDirectory)} (client_id, registered, registered_at)
        VALUES (?, 1, IF(?, NOW(), NULL))
        ON DUPLICATE KEY UPDATE registered_at = IF(registered = 0, VALUES(registered_at), registered_at), registered = 1`,
    [clientId, knownDate]);
};

async function ensureAutomationTables(connection, extra = []) {
    const names = [tablePersonalDirectory, tablePersonalMessages, tablePersonalAutomations, tablePersonalAutomationCounts, ...extra];
    const tables = await connection.query(`SELECT TABLE_NAME AS tableName, ENGINE AS engine
        FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${names.map(() => '?').join(', ')})`, names);
    if (tables.length !== names.length || tables.some(table => String(table.engine).toLowerCase() !== 'innodb')) {
        throw new Error('Personal automation requires InnoDB tables');
    }
}

async function automationDirectory(connection, clientId) {
    await connection.query(`INSERT INTO ${quoteTable(tablePersonalDirectory)} (client_id, registered)
        VALUES (?, 0) ON DUPLICATE KEY UPDATE client_id = VALUES(client_id)`, [clientId]);
    return (await connection.query(`SELECT registered, blocked FROM ${quoteTable(tablePersonalDirectory)}
        WHERE client_id = ? FOR UPDATE`, [clientId]))[0];
}

async function recordCustomerEvent(connection, client, directory, event, details = {}) {
    const isOrder = event === 'order';
    await connection.query(`INSERT INTO ${quoteTable(tablePersonalAutomationCounts)} (client_id, login_count, order_count)
        VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE login_count = login_count + VALUES(login_count),
        order_count = order_count + VALUES(order_count)`, [client.id, isOrder ? 0 : 1, isOrder ? 1 : 0]);
    const counters = (await connection.query(`SELECT login_count, order_count FROM ${quoteTable(tablePersonalAutomationCounts)}
        WHERE client_id = ? FOR UPDATE`, [client.id]))[0];
    const count = Number(isOrder ? counters.order_count : counters.login_count);
    if (!Number.isSafeInteger(count)) throw new Error('Personal automation counter exceeds safe range');
    if (!Number(directory.registered) || Number(directory.blocked)) return count;
    const keys = isOrder ? ['order', 'order_count'] : ['login_count'];
    const rules = await connection.query(`SELECT trigger_key, threshold, message FROM ${quoteTable(tablePersonalAutomations)}
        WHERE enabled = 1 AND trigger_key IN (?, ?) ORDER BY id`, [keys[0], keys[1] || keys[0]]);
    for (const rule of rules) {
        const threshold = Number(rule.threshold);
        const matches = rule.trigger_key === 'order' ||
            (rule.trigger_key === 'order_count' && threshold > 0 && count % threshold === 0) ||
            (rule.trigger_key === 'login_count' && threshold > 0 && count === threshold);
        if (matches) {
            const values = { name: client.name, nick: client.nick, order_count: count,
                login_count: count, order_id: details.orderId, order_total: details.total };
            await connection.query(`INSERT INTO ${quoteTable(tablePersonalMessages)} (client_id, message) VALUES (?, ?)`,
                [client.id, personalAutomations.render(rule.message, values)]);
        }
    }
    return count;
}

exports.dbRegisterPersonalClient = async function(client) {
    const connection = await pool.getConnection();
    let started = false;
    try {
        await ensureAutomationTables(connection);
        await connection.beginTransaction();
        started = true;
        const directory = await automationDirectory(connection, client.id);
        if (Number(directory.blocked)) {
            throw Object.assign(new Error('Personal access blocked'), { code: 'PERSONAL_BLOCKED' });
        }
        const firstRegistration = Number(directory.registered) === 0;
        if (firstRegistration) {
            const rules = await connection.query(`SELECT message FROM ${quoteTable(tablePersonalAutomations)}
                WHERE trigger_key = 'first_login' AND enabled = 1 ORDER BY id`);
            for (const rule of rules) {
                await connection.query(`INSERT INTO ${quoteTable(tablePersonalMessages)} (client_id, message) VALUES (?, ?)`,
                    [client.id, personalAutomations.render(rule.message, client)]);
            }
        }
        await connection.query(`UPDATE ${quoteTable(tablePersonalDirectory)}
            SET registered_at = IF(registered = 0, NOW(), registered_at), registered = 1, last_activity = NOW()
            WHERE client_id = ?`, [client.id]);
        await recordCustomerEvent(connection, client, { registered: 1, blocked: 0 }, 'login');
        await connection.commit();
        return { firstRegistration };
    } catch (error) {
        if (started) await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

exports.dbRecordKioskLogin = async function(client) {
    const connection = await pool.getConnection();
    let started = false;
    try {
        await ensureAutomationTables(connection);
        await connection.beginTransaction();
        started = true;
        const directory = await automationDirectory(connection, client.id);
        await recordCustomerEvent(connection, client, directory, 'login');
        await connection.commit();
    } catch (error) {
        if (started) await connection.rollback();
        throw error;
    } finally { connection.release(); }
};

exports.dbPersonalAutomations = function() {
    return pool.query(`SELECT id, name, trigger_key AS \`trigger\`, enabled, message,
        threshold, schedule_time AS time, schedule_days AS days
        FROM ${quoteTable(tablePersonalAutomations)} WHERE system_key IS NULL ORDER BY id`);
};

function sqlUtc(date) { return date.toISOString().slice(0, 19).replace('T', ' '); }

exports.dbSavePersonalAutomation = async function(id, rule) {
    const next = rule.enabled && rule.trigger === 'schedule' ?
        sqlUtc(personalAutomations.nextSchedule(new Date(), rule.time, rule.days)) : null;
    const days = rule.days === null ? null : JSON.stringify(rule.days);
    if (id === null) {
        return pool.query(`INSERT INTO ${quoteTable(tablePersonalAutomations)}
            (name, trigger_key, enabled, message, threshold, schedule_time, schedule_days, next_run_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [rule.name, rule.trigger, rule.enabled, rule.message, rule.threshold, rule.time, days, next]);
    }
    return pool.query(`UPDATE ${quoteTable(tablePersonalAutomations)}
        SET next_run_at = CASE WHEN trigger_key = 'schedule' AND ? = 'schedule' AND enabled = 1 AND ? = 1
            AND schedule_time = ? AND schedule_days = ? THEN next_run_at ELSE ? END,
            name = ?, trigger_key = ?, enabled = ?, message = ?, threshold = ?, schedule_time = ?, schedule_days = ?
        WHERE id = ? AND system_key IS NULL`,
    [rule.trigger, rule.enabled, rule.time, days, next, rule.name, rule.trigger, rule.enabled, rule.message,
        rule.threshold, rule.time, days, id]);
};

// Recomputes pending runs after the system time zone changes. Overdue runs are left to catch up.
exports.dbRescheduleAutomations = async function(now = new Date()) {
    const rows = await pool.query(`SELECT id, schedule_time, schedule_days FROM ${quoteTable(tablePersonalAutomations)}
        WHERE trigger_key = 'schedule' AND enabled = 1 AND next_run_at > ?`, [sqlUtc(now)]);
    for (const rule of rows) {
        const next = personalAutomations.nextSchedule(now, rule.schedule_time, JSON.parse(rule.schedule_days));
        await pool.query(`UPDATE ${quoteTable(tablePersonalAutomations)} SET next_run_at = ? WHERE id = ?`,
            [sqlUtc(next), rule.id]);
    }
};

exports.dbDeletePersonalAutomation = function(id) {
    return pool.query(`DELETE FROM ${quoteTable(tablePersonalAutomations)} WHERE id = ? AND system_key IS NULL`, [id]);
};

exports.dbRunNextPersonalSchedule = async function(now = new Date()) {
    const connection = await pool.getConnection();
    let started = false;
    try {
        await ensureAutomationTables(connection, [tableClients]);
        await connection.beginTransaction();
        started = true;
        const rows = await connection.query(`SELECT id, message, schedule_time, schedule_days,
            DATE_FORMAT(next_run_at, '%Y-%m-%dT%H:%i:%sZ') AS next_run
            FROM ${quoteTable(tablePersonalAutomations)}
            WHERE trigger_key = 'schedule' AND enabled = 1 AND next_run_at <= ?
            ORDER BY next_run_at, id LIMIT 1 FOR UPDATE`, [sqlUtc(now)]);
        if (!rows.length) {
            await connection.commit();
            return false;
        }
        const rule = rows[0];
        const occurrence = new Date(rule.next_run);
        const days = JSON.parse(rule.schedule_days);
        const next = personalAutomations.nextSchedule(occurrence, rule.schedule_time, days, occurrence);
        const clients = await connection.query(`SELECT c.id, c.name, c.nick FROM ${quoteTable(tablePersonalDirectory)} d
            JOIN ${quoteTable(tableClients)} c ON c.id = d.client_id
            WHERE d.registered = 1 AND d.blocked = 0 ORDER BY d.client_id FOR UPDATE`);
        for (const client of clients) {
            await connection.query(`INSERT INTO ${quoteTable(tablePersonalMessages)} (client_id, message) VALUES (?, ?)`,
                [client.id, personalAutomations.render(rule.message, client)]);
        }
        await connection.query(`UPDATE ${quoteTable(tablePersonalAutomations)} SET next_run_at = ? WHERE id = ?`,
            [sqlUtc(next), rule.id]);
        await connection.commit();
        return true;
    } catch (error) {
        if (started) await connection.rollback();
        throw error;
    } finally { connection.release(); }
};

exports.dbPersonalActivity = function(clientId) {
    return pool.query(`INSERT INTO ${quoteTable(tablePersonalDirectory)} (client_id, registered, last_activity)
        VALUES (?, 1, NOW()) ON DUPLICATE KEY UPDATE registered = 1, last_activity = NOW()`, [clientId]);
};

exports.dbSetPersonalDetails = async function(clientId, blocked, notes) {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();
        await connection.query(`INSERT INTO ${quoteTable(tablePersonalDirectory)} (client_id, blocked, notes)
            VALUES (?, 0, ?) ON DUPLICATE KEY UPDATE notes = VALUES(notes)`, [clientId, notes]);
        const rows = await connection.query(`SELECT blocked FROM ${quoteTable(tablePersonalDirectory)} WHERE client_id = ? FOR UPDATE`, [clientId]);
        if (Boolean(rows[0].blocked) !== blocked) {
            await connection.query(`UPDATE ${quoteTable(tablePersonalDirectory)} SET blocked = ? WHERE client_id = ?`, [blocked, clientId]);
            await connection.query(`INSERT INTO ${quoteTable(tablePersonalProfiles)} (client_id, session_version) VALUES (?, 1)
                ON DUPLICATE KEY UPDATE session_version = session_version + 1`, [clientId]);
        }
        await connection.commit();
    } catch (error) {
        await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

exports.dbUpdatePersonalCustomer = function(clientId, name, nick, account) {
    return pool.query(`UPDATE ${quoteTable(tableClients)} SET name = ?, nick = ?, account = ? WHERE id = ?`,
        [name, nick, account, clientId]);
};

exports.dbPersonalCustomerConflict = async function(clientId, name, nick, account) {
    const rows = await pool.query(`SELECT id FROM ${quoteTable(tableClients)}
        WHERE id <> ? AND (name = ? OR nick = ? OR (account = ? AND account <> 0)) LIMIT 1`,
    [clientId, name, nick, account]);
    return rows.length > 0;
};

exports.dbPersonalNickConflict = async function(clientId, nick) {
    const rows = await pool.query(`SELECT id FROM ${quoteTable(tableClients)} WHERE id <> ? AND nick = ? LIMIT 1`,
        [clientId, nick]);
    return rows.length > 0;
};

exports.dbDeletePersonalLastOrder = async function(clientId, expectedOrderId, globalVersion, userVersion) {
    const connection = await pool.getConnection();
    let started = false;
    try {
        const tables = await connection.query(`SELECT TABLE_NAME AS tableName, ENGINE AS engine
            FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?, ?, ?, ?, ?)`,
        [tableClients, tableOrders, tablePersonalSettings, tablePersonalProfiles, tablePersonalDirectory]);
        if (tables.length !== 5 || tables.some(table => String(table.engine).toLowerCase() !== 'innodb')) {
            throw new Error('Personal order deletion requires InnoDB customer, order, settings, profile and directory tables');
        }
        await connection.beginTransaction();
        started = true;
        const settings = await connection.query(`SELECT settings, session_version FROM ${quoteTable(tablePersonalSettings)} WHERE id = 1 FOR UPDATE`);
        const directory = await connection.query(`SELECT blocked FROM ${quoteTable(tablePersonalDirectory)} WHERE client_id = ? FOR UPDATE`, [clientId]);
        const profiles = await connection.query(`SELECT session_version FROM ${quoteTable(tablePersonalProfiles)} WHERE client_id = ? FOR UPDATE`, [clientId]);
        if (!parsePersonalSettings(settings[0]).enabled || (directory.length && directory[0].blocked) ||
            Number(settings[0].session_version) !== globalVersion ||
            (profiles.length ? Number(profiles[0].session_version) : 0) !== userVersion) {
            const error = new Error('Personal session no longer valid');
            error.code = 'SESSION_EXPIRED';
            throw error;
        }
        const clients = await connection.query(`SELECT \`sum\` FROM ${quoteTable(tableClients)} WHERE id = ? FOR UPDATE`, [clientId]);
        const orders = await connection.query(`SELECT orderid, \`sum\`, info FROM ${quoteTable(tableOrders)}
            WHERE clientid = ? ORDER BY orderid DESC LIMIT 1 FOR UPDATE`, [clientId]);
        if (!clients.length || !orders.length || Number(orders[0].orderid) !== expectedOrderId) {
            const error = new Error('Last order changed');
            error.code = 'ORDER_CHANGED';
            throw error;
        }
        const amount = Number(orders[0].sum);
        if (!Number.isSafeInteger(amount) || amount < 0 || amount > Number(clients[0].sum)) {
            const error = new Error('Invalid account balance');
            error.code = 'INVALID_BALANCE';
            throw error;
        }
        await connection.query(`UPDATE ${quoteTable(tableClients)} SET \`sum\` = \`sum\` - ? WHERE id = ?`, [amount, clientId]);
        await getSupplyStore().restoreOrder(connection, expectedOrderId);
        await connection.query(`DELETE FROM ${quoteTable(tableOrders)} WHERE orderid = ? AND clientid = ?`, [expectedOrderId, clientId]);
        await connection.commit();
        return { orderId: expectedOrderId, info: orders[0].info, total: amount };
    } catch (error) {
        if (started) await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

function parsePersonalSettings(row) {
    if (!row) throw new Error('Personal settings not initialized');
    return personalSettings.normalize(JSON.parse(row.settings));
}

exports.dbPersonalSettings = async function() {
    const rows = await pool.query(`SELECT settings, session_version FROM ${quoteTable(tablePersonalSettings)} WHERE id = 1`);
    return { settings: parsePersonalSettings(rows[0]), sessionVersion: Number(rows[0].session_version) };
};

exports.dbSavePersonalSettings = async function(settings) {
    personalSettings.validate(settings);
    const result = await pool.query(`UPDATE ${quoteTable(tablePersonalSettings)} SET settings = ? WHERE id = 1`, [JSON.stringify(settings)]);
    if (!result.affectedRows) await exports.dbPersonalSettings();
};

exports.dbPersonalProfile = async function(clientId) {
    const rows = await pool.query(`SELECT session_version, allowed_products FROM ${quoteTable(tablePersonalProfiles)} WHERE client_id = ?`, [clientId]);
    if (!rows.length) return { sessionVersion: 0, allowedProducts: null };
    const allowedProducts = rows[0].allowed_products == null ? null : JSON.parse(rows[0].allowed_products);
    if (allowedProducts !== null && (!Array.isArray(allowedProducts) ||
        allowedProducts.some(id => !Number.isSafeInteger(id) || id <= 0))) throw new Error('Invalid personal product policy');
    return { sessionVersion: Number(rows[0].session_version), allowedProducts };
};

exports.dbSetPersonalProducts = async function(clientId, allowedProducts) {
    await pool.query(`INSERT INTO ${quoteTable(tablePersonalProfiles)} (client_id, allowed_products) VALUES (?, ?)
        ON DUPLICATE KEY UPDATE allowed_products = VALUES(allowed_products)`,
    [clientId, allowedProducts === null ? null : JSON.stringify(allowedProducts)]);
};

exports.dbResetPersonalSessions = async function(clientId) {
    if (clientId === null) {
        const result = await pool.query(`UPDATE ${quoteTable(tablePersonalSettings)} SET session_version = session_version + 1 WHERE id = 1`);
        if (!result.affectedRows) throw new Error('Personal settings not initialized');
    } else {
        await pool.query(`INSERT INTO ${quoteTable(tablePersonalProfiles)} (client_id, session_version) VALUES (?, 1)
            ON DUPLICATE KEY UPDATE session_version = session_version + 1`, [clientId]);
    }
};

exports.dbDeletePersonalUser = async function(clientId) {
    const connection = await pool.getConnection();
    let started = false;
    try {
        await ensureAutomationTables(connection, [tablePersonalInvitations, tablePersonalProfiles]);
        await connection.beginTransaction();
        started = true;
        await automationDirectory(connection, clientId);
        await connection.query(`UPDATE ${quoteTable(tablePersonalDirectory)}
            SET registered = 0, registered_at = NULL, last_activity = NULL WHERE client_id = ?`, [clientId]);
        await connection.query(`DELETE FROM ${quoteTable(tablePersonalMessages)} WHERE client_id = ?`, [clientId]);
        await connection.query(`DELETE FROM ${quoteTable(tablePersonalInvitations)} WHERE client_id = ?`, [clientId]);
        await connection.query(`DELETE FROM ${quoteTable(tablePersonalAutomationCounts)} WHERE client_id = ?`, [clientId]);
        await connection.query(`INSERT INTO ${quoteTable(tablePersonalProfiles)} (client_id, session_version, allowed_products) VALUES (?, 1, NULL)
            ON DUPLICATE KEY UPDATE session_version = session_version + 1, allowed_products = NULL`, [clientId]);
        await connection.commit();
    } catch (error) {
        if (started) await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

exports.dbCreatePersonalInvite = async function(clientId, tokenHash, hours) {
    await pool.query(`INSERT INTO ${quoteTable(tablePersonalInvitations)} (token_hash, client_id, expires_at)
        VALUES (?, ?, NOW() + INTERVAL ? HOUR)`, [tokenHash, clientId, hours]);
};

exports.dbPersonalInvite = async function(tokenHash) {
    const rows = await pool.query(`SELECT client_id FROM ${quoteTable(tablePersonalInvitations)}
        WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()`, [tokenHash]);
    return rows.length ? Number(rows[0].client_id) : null;
};

exports.dbConsumePersonalInvite = async function(tokenHash, clientId) {
    const result = await pool.query(`UPDATE ${quoteTable(tablePersonalInvitations)} SET used_at = NOW()
        WHERE token_hash = ? AND client_id = ? AND used_at IS NULL AND expires_at > NOW()`, [tokenHash, clientId]);
    return result.affectedRows === 1;
};

exports.dbPersonalMessages = function(clientId, before = null) {
    return pool.query(`SELECT id, message, created_at, audio_file FROM ${quoteTable(tablePersonalMessages)}
        WHERE client_id = ? AND (? IS NULL OR id < ?) ORDER BY id DESC LIMIT 100`, [clientId, before, before]);
};

exports.dbPersonalUnreadMessages = function(clientId) {
    return pool.query(`SELECT id, message, created_at, audio_file FROM ${quoteTable(tablePersonalMessages)}
        WHERE client_id = ? AND read_at IS NULL ORDER BY id ASC LIMIT 100`, [clientId]);
};

exports.dbDismissPersonalMessage = function(clientId, messageId) {
    return pool.query(`UPDATE ${quoteTable(tablePersonalMessages)}
        SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP) WHERE client_id = ? AND id = ?`, [clientId, messageId]);
};

exports.dbSendPersonalMessage = function(clientId, message) {
    return pool.query(`INSERT INTO ${quoteTable(tablePersonalMessages)} (client_id, message) VALUES (?, ?)`, [clientId, message]);
};

exports.dbSendPersonalAudioMessages = async function(clientIds, audioId, requestId) {
    if (!Array.isArray(clientIds) || !clientIds.length || clientIds.length > 1000 ||
        clientIds.some(id => !Number.isSafeInteger(id) || id <= 0) || new Set(clientIds).size !== clientIds.length) {
        throw new TypeError('Invalid audio recipients');
    }
    const connection = await pool.getConnection();
    let started = false;
    try {
        const names = [tableClients, tablePersonalDirectory, tablePersonalMessages];
        const tables = await connection.query(`SELECT TABLE_NAME AS tableName, ENGINE AS engine
            FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?, ?, ?)`, names);
        if (tables.length !== names.length || tables.some(table => String(table.engine).toLowerCase() !== 'innodb')) {
            throw new Error('Personal audio delivery requires InnoDB customer, directory and message tables');
        }
        await connection.beginTransaction();
        started = true;
        const existing = await connection.query(`SELECT client_id, audio_file FROM ${quoteTable(tablePersonalMessages)}
            WHERE audio_request_id = ? ORDER BY client_id FOR UPDATE`, [requestId]);
        if (existing.length) {
            const requested = [...clientIds].sort((a, b) => a - b);
            if (existing.length !== requested.length || existing.some((row, index) =>
                Number(row.client_id) !== requested[index] || row.audio_file !== audioId)) {
                const error = new Error('Audio request conflict');
                error.code = 'AUDIO_REQUEST_CONFLICT';
                throw error;
            }
            await connection.commit();
            started = false;
            return { affectedRows: existing.length, replayed: true };
        }
        const rows = await connection.query(`SELECT d.client_id FROM ${quoteTable(tablePersonalDirectory)} d
            INNER JOIN ${quoteTable(tableClients)} c ON c.id = d.client_id
            WHERE d.registered = 1 AND d.blocked = 0 AND d.client_id IN (${clientIds.map(() => '?').join(', ')}) FOR UPDATE`,
        clientIds);
        if (rows.length !== clientIds.length) {
            const error = new Error('Personal recipients changed');
            error.code = 'RECIPIENT_CHANGED';
            throw error;
        }
        const result = await connection.query(`INSERT INTO ${quoteTable(tablePersonalMessages)} (client_id, message, audio_file, audio_request_id)
            VALUES ${clientIds.map(() => "(?, '', ?, ?)").join(', ')}`,
        clientIds.flatMap(id => [id, audioId, requestId]));
        await connection.commit();
        started = false;
        return result;
    } catch (error) {
        if (started) await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

exports.dbPersonalAudioMessage = async function(clientId, messageId) {
    const rows = await pool.query(`SELECT audio_file FROM ${quoteTable(tablePersonalMessages)}
        WHERE client_id = ? AND id = ? AND audio_file IS NOT NULL`, [clientId, messageId]);
    return rows.length ? rows[0].audio_file : null;
};

exports.dbDeletePersonalMessage = function(clientId, messageId) {
    return pool.query(`DELETE FROM ${quoteTable(tablePersonalMessages)} WHERE client_id = ? AND id = ?`, [clientId, messageId]);
};

exports.dbSpotifyQueueInteraction = async function(orderId, clientId, timing = 'next') {
    if (!Number.isSafeInteger(orderId) || orderId <= 0 || !Number.isSafeInteger(clientId) || clientId <= 0 ||
        !['next', 'instant', 'customer'].includes(timing)) {
        throw new Error('Invalid Spotify order');
    }
    const result = await pool.query(`INSERT INTO ${quoteTable(tableSpotifyRequests)} (order_id, client_id, playlist_id, request_source, playback_timing, playback_policy)
        SELECT o.orderid, o.clientid, p.playlist_id, 'interaction',
            CASE WHEN ? = 'customer' THEN CASE WHEN p.playback_preference = 'takeover' THEN 'instant' ELSE 'next' END ELSE ? END,
            CASE WHEN ? = 'customer' THEN p.playback_preference ELSE 'standard' END
        FROM ${quoteTable(tableOrders)} o
        INNER JOIN ${quoteTable(tableSpotifyPlaylists)} p ON p.client_id = o.clientid
        WHERE o.orderid = ? AND o.clientid = ?
        ON DUPLICATE KEY UPDATE order_id = VALUES(order_id)`, [timing, timing, timing, orderId, clientId]);
    if (Number(result.affectedRows) > 0) return true;
    const existing = await pool.query(`SELECT 1 FROM ${quoteTable(tableSpotifyRequests)}
        WHERE order_id = ? AND client_id = ?`, [orderId, clientId]);
    return existing.length > 0;
};

exports.dbSpotifyTestCustomers = async function() {
    const rows = await pool.query(`SELECT c.id, c.name, c.nick FROM ${quoteTable(tableClients)} c
        INNER JOIN ${quoteTable(tableSpotifyPlaylists)} p ON p.client_id = c.id ORDER BY c.name, c.id`);
    return rows.map(row => ({ id: Number(row.id), name: row.name, nick: row.nick }));
};

async function queueSpotifyCustomer(clientId, timing, source) {
    if (!Number.isSafeInteger(clientId) || clientId <= 0 || !['next', 'instant', 'customer'].includes(timing)) {
        throw new Error('Invalid Spotify customer');
    }
    const result = await pool.query(`INSERT INTO ${quoteTable(tableSpotifyRequests)} (client_id, playlist_id, request_source, playback_timing, playback_policy)
        SELECT c.id, p.playlist_id, ?,
            CASE WHEN ? = 'customer' THEN CASE WHEN p.playback_preference = 'takeover' THEN 'instant' ELSE 'next' END ELSE ? END,
            CASE WHEN ? = 'customer' THEN p.playback_preference ELSE 'standard' END
        FROM ${quoteTable(tableClients)} c
        INNER JOIN ${quoteTable(tableSpotifyPlaylists)} p ON p.client_id = c.id WHERE c.id = ?`, [source, timing, timing, timing, clientId]);
    return Number(result.affectedRows) === 1;
}

exports.dbSpotifyQueueTest = function(clientId, timing = 'next') {
    return queueSpotifyCustomer(clientId, timing, 'test');
};

exports.dbSpotifyQueueCustomer = function(clientId, timing = 'next') {
    return queueSpotifyCustomer(clientId, timing, 'event');
};

exports.dbSpotifySettings = async function() {
    const rows = await pool.query(`SELECT device_id, normal_playlist, max_volume, auth_generation FROM ${quoteTable(tableSpotifySettings)} WHERE id = 1`);
    if (!rows.length) throw new Error('Spotify settings are missing');
    return { deviceId: rows[0].device_id, normalPlaylist: rows[0].normal_playlist,
        maxVolume: Number(rows[0].max_volume), authGeneration: Number(rows[0].auth_generation) };
};

exports.dbSpotifyInvalidateAuthorization = async function() {
    const result = await pool.query(`UPDATE ${quoteTable(tableSpotifySettings)}
        SET auth_generation = auth_generation + 1 WHERE id = 1`);
    if (!result.affectedRows) throw new Error('Spotify settings are missing');
};

exports.dbSpotifyClearData = async function() {
    const connection = await pool.getConnection();
    let started = false;
    try {
        await connection.beginTransaction();
        started = true;
        const result = await connection.query(`UPDATE ${quoteTable(tableSpotifySettings)}
            SET enabled = 0, device_id = NULL, normal_playlist = NULL, auth_generation = auth_generation + 1 WHERE id = 1`);
        if (!result.affectedRows) throw new Error('Spotify settings are missing');
        await connection.query(`DELETE FROM ${quoteTable(tableSpotifyPlaylists)}`);
        await connection.query(`DELETE FROM ${quoteTable(tableSpotifyRequests)}`);
        await connection.commit();
    } catch (error) {
        if (started) await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

exports.dbSaveSpotifySettings = async function({ deviceId, normalPlaylist, maxVolume }) {
    if ((deviceId !== null && (typeof deviceId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(deviceId))) ||
        (normalPlaylist !== null && (typeof normalPlaylist !== 'string' || !/^[a-zA-Z0-9]{22}$/.test(normalPlaylist))) ||
        !Number.isInteger(maxVolume) || maxVolume < 0 || maxVolume > 100) throw new Error('Invalid Spotify settings');
    const result = await pool.query(`UPDATE ${quoteTable(tableSpotifySettings)}
        SET device_id = ?, normal_playlist = ?, max_volume = ? WHERE id = 1`, [deviceId, normalPlaylist, maxVolume]);
    if (!result.affectedRows) throw new Error('Spotify settings are missing');
};

exports.dbSpotifyPlaylist = async function(clientId) {
    const rows = await pool.query(`SELECT playlist_id FROM ${quoteTable(tableSpotifyPlaylists)} WHERE client_id = ?`, [clientId]);
    return rows.length ? rows[0].playlist_id : null;
};

exports.dbCustomerRgbColor = async function(clientId) {
    if (!Number.isSafeInteger(clientId) || clientId <= 0) throw new Error('Invalid customer ID');
    const rows = await pool.query(`SELECT rgb_color FROM ${quoteTable(tableClients)} WHERE id = ?`, [clientId]);
    if (!rows.length) throw new Error('Customer not found');
    return rows[0].rgb_color;
};

exports.dbSetCustomerRgbColor = async function(clientId, color) {
    if (!Number.isSafeInteger(clientId) || clientId <= 0 ||
        (color !== null && (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)))) throw new Error('Invalid customer color');
    const result = await pool.query(`UPDATE ${quoteTable(tableClients)} SET rgb_color = ? WHERE id = ?`,
        [color && color.toLowerCase(), clientId]);
    if (!Number(result.affectedRows)) await exports.dbCustomerRgbColor(clientId);
};

exports.dbSpotifyPlaylistDetails = async function(clientId) {
    if (!Number.isSafeInteger(clientId) || clientId <= 0) throw new Error('Invalid customer ID');
    const rows = await pool.query(`SELECT playlist_id, playback_preference, updated_at, last_validated_at
        FROM ${quoteTable(tableSpotifyPlaylists)} WHERE client_id = ?`, [clientId]);
    if (!rows.length) return { playlistId: null, preference: 'share', updatedAt: null, lastValidatedAt: null };
    return { playlistId: rows[0].playlist_id, preference: rows[0].playback_preference, updatedAt: rows[0].updated_at,
        lastValidatedAt: rows[0].last_validated_at };
};

exports.dbSaveSpotifyPlaylist = async function(clientId, playlistId, preference) {
    if (!Number.isSafeInteger(clientId) || clientId <= 0 ||
        (playlistId !== null && (typeof playlistId !== 'string' || !/^[a-zA-Z0-9]{22}$/.test(playlistId))) ||
        (preference !== undefined && !['share', 'takeover'].includes(preference))) {
        throw new Error('Invalid Spotify playlist');
    }
    if (playlistId === null) {
        const connection = await pool.getConnection();
        let started = false;
        try {
            await connection.beginTransaction();
            started = true;
            await connection.query(`DELETE FROM ${quoteTable(tableSpotifyPlaylists)} WHERE client_id = ?`, [clientId]);
            await connection.query(`UPDATE ${quoteTable(tableSpotifyRequests)} SET status = 'skipped', error_code = 'playlist_removed'
                WHERE client_id = ? AND status IN ('pending', 'waiting')`, [clientId]);
            await connection.commit();
        } catch (error) {
            if (started) await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    } else {
        await pool.query(`INSERT INTO ${quoteTable(tableSpotifyPlaylists)} (client_id, playlist_id, playback_preference) VALUES (?, ?, COALESCE(?, 'share'))
            ON DUPLICATE KEY UPDATE playlist_id = VALUES(playlist_id),
                playback_preference = COALESCE(?, playback_preference),
                updated_at = NOW(), last_validated_at = NOW()`, [clientId, playlistId, preference ?? null, preference ?? null]);
    }
};

exports.dbSpotifyRecentRequests = async function() {
    const rows = await pool.query(`SELECT order_id, client_id, request_source, status, error_code, created_at, updated_at
        FROM ${quoteTable(tableSpotifyRequests)} ORDER BY request_id DESC LIMIT 50`);
    return rows.map(row => ({ orderId: row.order_id === null ? null : String(row.order_id), source: row.request_source,
        clientId: Number(row.client_id), status: row.status,
        error: row.error_code, createdAt: row.created_at, updatedAt: row.updated_at }));
};

exports.dbSpotifyWithLock = async function(callback) {
    const connection = await pool.getConnection();
    const lockName = 'spotify:' + require('node:crypto').createHash('sha256').update(String(tableOrders)).digest('hex').slice(0, 40);
    let locked = false;
    try {
        const rows = await connection.query('SELECT GET_LOCK(?, 0) AS acquired', [lockName]);
        if (Number(rows[0].acquired) !== 1) return false;
        locked = true;
        const store = {
            async next() {
                const requests = await connection.query(`SELECT r.request_id, r.order_id, r.client_id, r.playlist_id, r.request_source, r.playback_timing, r.playback_policy, r.status, r.track_uri, r.snapshot,
                    r.attempts, r.retry_after_ms,
                    EXISTS(SELECT 1 FROM ${quoteTable(tableOrders)} o WHERE o.orderid = r.order_id AND o.clientid = r.client_id) AS order_exists,
                    EXISTS(SELECT 1 FROM ${quoteTable(tableClients)} c WHERE c.id = r.client_id) AS client_exists,
                    UNIX_TIMESTAMP(created_at) * 1000 AS created_ms, UNIX_TIMESTAMP(updated_at) * 1000 AS updated_ms
                    FROM ${quoteTable(tableSpotifyRequests)} r WHERE r.status IN ('pending', 'waiting', 'starting', 'playing', 'restoring')
                    ORDER BY CASE WHEN r.status = 'pending' THEN 1 ELSE 0 END, r.request_id LIMIT 1`);
                if (!requests.length) return null;
                const row = requests[0];
                return { requestId: String(row.request_id), orderId: row.order_id === null ? null : String(row.order_id),
                    clientId: Number(row.client_id), playlistId: row.playlist_id,
                    source: row.request_source, timing: row.playback_timing, policy: row.playback_policy,
                    status: row.status, trackUri: row.track_uri, snapshot: row.snapshot ? JSON.parse(row.snapshot) : null,
                    createdMs: Number(row.created_ms), updatedMs: Number(row.updated_ms), orderExists: Boolean(Number(row.order_exists)),
                    clientExists: Boolean(Number(row.client_exists)),
                    attempts: Number(row.attempts), retryAfterMs: Number(row.retry_after_ms) };
            },
            async update(job, status, values = {}) {
                const columns = { trackUri: 'track_uri', snapshot: 'snapshot', error: 'error_code',
                    attempts: 'attempts', retryAfterMs: 'retry_after_ms' };
                const entries = Object.entries(values);
                if (entries.some(([key]) => !Object.hasOwn(columns, key))) throw new Error('Invalid Spotify request update');
                const result = await connection.query(`UPDATE ${quoteTable(tableSpotifyRequests)} SET status = ?, updated_at = NOW()${entries.map(([key]) => `, ${columns[key]} = ?`).join('')}
                    WHERE request_id = ? AND status = ?`,
                [status, ...entries.map(([key, value]) => key === 'snapshot' && value !== null ? JSON.stringify(value) : value), job.requestId, job.status]);
                return Number(result.affectedRows) === 1;
            }
        };
        await callback(store);
        return true;
    } finally {
        try {
            if (locked) {
                const result = await connection.query('SELECT RELEASE_LOCK(?) AS released', [lockName]);
                if (Number(result[0].released) !== 1) throw new Error('Unable to release Spotify worker lock');
            }
        } catch (error) {
            connection.destroy();
            throw error;
        }
        connection.release();
    }
};

exports.dbPlacePersonalOrder = async function(clientId, requestId, fingerprint, items, expectedTotal, onCommitted) {
    const connection = await pool.getConnection();
    let transactionStarted = false;
    try {
        await ensureAutomationTables(connection, [tableClients, tableOrders, tablePersonalOrders, tablePersonalSettings, tablePersonalProfiles]);
        await connection.beginTransaction();
        transactionStarted = true;
        await connection.query(`INSERT INTO ${quoteTable(tablePersonalOrders)}
            (request_id, client_id, fingerprint) VALUES (?, ?, ?)
            ON DUPLICATE KEY UPDATE request_id = request_id`, [requestId, clientId, fingerprint]);
        const requests = await connection.query(`SELECT client_id, fingerprint, order_id, total
            FROM ${quoteTable(tablePersonalOrders)} WHERE request_id = ? FOR UPDATE`, [requestId]);
        const request = requests[0];
        if (Number(request.client_id) !== clientId || request.fingerprint !== fingerprint) {
            const error = new Error('Order request already used');
            error.code = 'ORDER_CONFLICT';
            throw error;
        }
        if (request.order_id != null) {
            await connection.commit();
            return { orderId: String(request.order_id), total: Number(request.total) };
        }
        const settingsRows = await connection.query(`SELECT settings FROM ${quoteTable(tablePersonalSettings)} WHERE id = 1 FOR UPDATE`);
        const settings = parsePersonalSettings(settingsRows[0]);
        if (!settings.enabled || !settings.orderingEnabled) {
            const error = new Error('Personal ordering is paused');
            error.code = 'ORDER_PAUSED';
            throw error;
        }
        const directory = await automationDirectory(connection, clientId);
        if (Number(directory.blocked)) {
            const error = new Error('Personal access blocked');
            error.code = 'PERSONAL_BLOCKED';
            throw error;
        }
        const profiles = await connection.query(`SELECT allowed_products FROM ${quoteTable(tablePersonalProfiles)} WHERE client_id = ? FOR UPDATE`, [clientId]);
        const allowed = profiles.length && profiles[0].allowed_products !== null ? JSON.parse(profiles[0].allowed_products) : null;
        if (allowed !== null && (!Array.isArray(allowed) ||
            allowed.some(id => !Number.isSafeInteger(id) || id <= 0) || items.some(item => !allowed.includes(item.id)))) {
            const error = new Error('Product is not available for customer');
            error.code = 'ORDER_CHANGED';
            throw error;
        }
        const clients = await connection.query(`SELECT name, nick FROM ${quoteTable(tableClients)} WHERE id = ? FOR UPDATE`, [clientId]);
        if (!clients.length) {
            const error = new Error('Customer no longer exists');
            error.code = 'CUSTOMER_NOT_FOUND';
            throw error;
        }
        let total = 0;
        const descriptions = [];
        for (const item of items) {
            const products = await connection.query(`SELECT itemname, price FROM ${quoteTable(tableProducts)}
                WHERE itemid = ? AND stock > 0 FOR UPDATE`, [item.id]);
            if (!products.length) {
                const error = new Error('Product no longer available');
                error.code = 'ORDER_CHANGED';
                throw error;
            }
            const price = Number(products[0].price);
            if (!Number.isSafeInteger(price) || price < 0) {
                const error = new Error('Invalid product price');
                error.code = 'INVALID_ORDER';
                throw error;
            }
            if (price !== item.expectedPrice) {
                const error = new Error('Product prices changed');
                error.code = 'ORDER_CHANGED';
                throw error;
            }
            total += price * item.quantity;
            descriptions.push(`${products[0].itemname} - ${item.quantity}`);
        }
        const info = descriptions.join(', ') + ', ';
        if (!Number.isSafeInteger(total) || total < 0 || total > 2147483647 || info.length > 255) {
            const error = new Error('Order is too large');
            error.code = 'INVALID_ORDER';
            throw error;
        }
        if (total !== expectedTotal) {
            const error = new Error('Product prices changed');
            error.code = 'ORDER_CHANGED';
            throw error;
        }
        const result = await connection.query(`INSERT INTO ${quoteTable(tableOrders)}
            (time, info, sum, clientid, client) VALUES (NOW(), ?, ?, ?, ?)`,
        [info, total, clientId, clients[0].name]);
        await connection.query(`UPDATE ${quoteTable(tableClients)}
            SET last_action = NOW(), sum = sum + ? WHERE id = ?`, [total, clientId]);
        await connection.query(`UPDATE ${quoteTable(tablePersonalOrders)}
            SET order_id = ?, total = ? WHERE request_id = ?`, [result.insertId, total, requestId]);
        await getSupplyStore().countOrder(connection, result.insertId, items);
        const orderCount = await recordCustomerEvent(connection, { id: clientId, ...clients[0] }, directory, 'order',
            { orderId: String(result.insertId), total });
        await connection.commit();
        transactionStarted = false;
        if (onCommitted) {
            try {
                await onCommitted(Number(result.insertId), orderCount);
            } catch (error) {
                console.error('Unable to trigger order interactions');
            }
        }
        return { orderId: String(result.insertId), total };
    } catch (error) {
        if (transactionStarted) await connection.rollback();
        throw error;
    } finally {
        connection.release();
    }
};

exports.dbPlaceLegacyOrder = async function(clientId, orderInfo, totalPrice, items) {
    if (!Number.isSafeInteger(clientId) || clientId <= 0 ||
        typeof orderInfo !== 'string' || orderInfo.length > 255 ||
        !Number.isSafeInteger(totalPrice) || totalPrice < 0 || totalPrice > 2147483647) {
        throw new Error('Invalid order');
    }
    const connection = await pool.getConnection();
    let started = false;
    try {
        await ensureAutomationTables(connection, [tableClients, tableOrders]);
        await connection.beginTransaction();
        started = true;
        const directory = await automationDirectory(connection, clientId);
        const clients = await connection.query(`SELECT name, nick FROM ${quoteTable(tableClients)} WHERE id = ? FOR UPDATE`, [clientId]);
        if (!clients.length) throw new Error('Customer not found');
        const result = await connection.query(`INSERT INTO ${quoteTable(tableOrders)}
            (time, info, sum, clientid, client) VALUES (NOW(), ?, ?, ?, ?)`,
        [orderInfo, totalPrice, clientId, clients[0].name]);
        await connection.query(`UPDATE ${quoteTable(tableClients)} SET last_action = NOW(), sum = sum + ? WHERE id = ?`,
            [totalPrice, clientId]);
        await getSupplyStore().countOrder(connection, result.insertId, items);
        const orderCount = await recordCustomerEvent(connection, { id: clientId, ...clients[0] }, directory, 'order',
            { orderId: String(result.insertId), total: totalPrice });
        await connection.commit();
        return { ...result, orderCount };
    } catch (error) {
        if (started) await connection.rollback();
        throw error;
    } finally { connection.release(); }
};

exports.dbGetProductsAll = async function() {
    return await pool.query("SELECT * FROM " + tableProducts +
        " ORDER BY itemorder ASC;");
};

exports.dbGetPricesAll = async function() {
    return await pool.query("SELECT price FROM " + tableProducts + " ORDER BY itemid ASC;");
};

//--------------------INSERT NEW CLIENT TO DB----------------//
exports.dbInsertClient = async function(newClient) {
    let name = newClient[0];
    let nick = newClient[1];
    let account = newClient[2];
    
    try {
        let ifName = await this.dbGetNameIfExist(name);
        let ifNick = await this.dbGetNickIfExist(nick);
        let ifAccount = await this.dbGetAccountIfExist(account);
        
        if (ifName.length != 0) { return ("שם משתמש תפוס"); }
        if (ifNick.length != 0) { return ("כינוי תפוס"); }
        if (ifAccount.length != 0 && account != 0) { return ("מספר חשבון תפוס"); }

        await pool.query("INSERT INTO " + tableClients +
                " (name,nick,account) VALUES (?,?,?);", [name, nick, account]);
        
        return ("התווסף קליינט : " + name + " במספר שירות: " + account + " וכינויו: " + nick);
    } catch (err) {
        console.error("Error inserting client:", err);
        throw err;
    }
};

//--------------------EDIT CLIENT FIELDS----------------//
exports.dbEditClient = async function(clientId, field, value) {
    var fieldHeb;
    if (field == 'name') { fieldHeb = ("שם משתמש") };
    if (field == 'nick') { fieldHeb = ("כינוי") };
    if (field == 'account') { fieldHeb = ("מספר חשבון") };
    
    const allowedFields = ['name', 'nick', 'account'];
    if (!allowedFields.includes(field)) {
        return ("שדה לא חוקי");
    }

    try {
        await pool.query(`UPDATE ${tableClients} SET ${field} = ? WHERE id = ?;`, [value, clientId]);
        return ("למשתמש מספר " + clientId + " עודכן " + fieldHeb + " ונרשם: " + value);
    } catch (err) {
        console.error("Error editing client:", err);
        throw err;
    }
};

//--------------------VALIDATE LAST ORDER EXIST BY CLIEND ID----------------//
exports.dbConfirmDeleteLastOrderById = async function(clientId) {
    try {
        let lastOrderDetails = await pool.query("SELECT sign,orderid,sum,info," +
                utcColumn('`time`') + " AS `time`,client FROM " + tableOrders +
                " WHERE clientid = ? ORDER BY orderid DESC LIMIT 1;", [clientId]);
        localized(lastOrderDetails, 'time', 'YYYY-MM-DD HH:mm');
        
        if (lastOrderDetails[0] == null) {  return ("no such order"); };

        let clientDetail = await pool.query("SELECT sum FROM " + tableClients +
            " WHERE id = ?;", [clientId]);
        
        if (lastOrderDetails[0].sum > clientDetail[0].sum) {
            // return ("ERROR WITH THE NUMBERS");
        };

        return lastOrderDetails[0];
    } catch (err) {
        console.error("Error confirming delete last order:", err);
        throw err;
    }
};

//--------------------DELETE LAST ORDER BY CLIEND ID----------------//
exports.dbDeleteLastOrderById = async function(clientId, { unpaidOnly = false, onDeleted } = {}) {
    const connection = await pool.getConnection();
    let started = false;
    let deletedOrder;
    try {
        const engines = await connection.query(`SELECT ENGINE AS engine FROM information_schema.TABLES
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?, ?)`, [tableClients, tableOrders]);
        if (engines.length !== 2 || engines.some(row => row.engine !== 'InnoDB')) {
            throw new Error('Order deletion requires InnoDB customer and order tables');
        }
        await connection.beginTransaction();
        started = true;
        // Serialize balance changes with order placement and period closing.
        const clientDetail = await connection.query(`SELECT \`sum\` FROM ${quoteTable(tableClients)}
            WHERE id = ? FOR UPDATE`, [clientId]);
        const lastOrderDetails = await connection.query(`SELECT orderid, \`sum\`, info, sign FROM ${quoteTable(tableOrders)}
            WHERE clientid = ? ORDER BY orderid DESC LIMIT 1 FOR UPDATE`, [clientId]);
        if (!lastOrderDetails.length) return 'no such order';
        if (!clientDetail.length) return 'CLIENT NOT FOUND IN DATABASE';
        if (unpaidOnly && lastOrderDetails[0].sign != 0) return 'order already paid';
        if (lastOrderDetails[0].sum > clientDetail[0].sum) return 'ERROR WITH THE NUMBERS';
        const deleted = await connection.query(`DELETE FROM ${quoteTable(tableOrders)} WHERE orderid = ?`,
            [lastOrderDetails[0].orderid]);
        if (!deleted.affectedRows) { return ("order not deleted"); };
        await getSupplyStore().restoreOrder(connection, lastOrderDetails[0].orderid);
        await connection.query(`UPDATE ${quoteTable(tableClients)}
            SET \`sum\` = \`sum\` - ? WHERE id = ?`, [lastOrderDetails[0].sum, clientId]);
        await connection.commit();
        started = false;
        deletedOrder = lastOrderDetails[0];
    } catch (err) {
        console.error("Error deleting last order");
        throw err;
    } finally {
        try {
            if (started) await connection.rollback();
        } finally {
            connection.release();
        }
    }
    onDeleted?.(deletedOrder);
    return ("DELETE LAST ORDER FROM: " + clientId + " SUM OF: " + deletedOrder.sum);
};

//--------------------INSERT NEW NAME TO DB----------------//
exports.dbInsertName = async function(name) {
    try {
        let ifExist = await this.dbGetExactName(name);
        if (ifExist.length != 0) {
            return ("NAME ALLREADY EXIST IN DATABASE");
        } else {
            await pool.query(`INSERT INTO ${tableClients} (listed,last_action,item1,item2,item3,item4,sum,name) VALUES (1,(now()),0,0,0,0,0,?);`, [name]);
            return ("INSERTED INTO DATABASE -- NO PROOF YET");
        }
    } catch (err) {
        console.error("Error inserting name:", err);
        throw err;
    }
};

//--------------------DELETE CLIENT BY ID----------------//
exports.dbDeleteClient = async function(clientId) {
    const connection = await pool.getConnection();
    let started = false;
    try {
        await connection.beginTransaction();
        started = true;
        const existing = await connection.query(`SELECT id FROM ${quoteTable(tableClients)} WHERE id = ? FOR UPDATE`, [clientId]);
        if (!existing.length) {
            await connection.commit();
            return 'CLIENT NOT FOUND IN DATABASE';
        }
        await connection.query(`DELETE FROM ${quoteTable(tableSpotifyPlaylists)} WHERE client_id = ?`, [clientId]);
        await connection.query(`UPDATE ${quoteTable(tableSpotifyRequests)} SET status = 'skipped', error_code = 'customer_removed'
            WHERE client_id = ? AND status = 'pending'`, [clientId]);
        await connection.query(`DELETE FROM ${quoteTable(tableGameScores)} WHERE client_id = ?`, [clientId]);
        await connection.query(`DELETE FROM ${quoteTable(tableClients)} WHERE id = ?`, [clientId]);
        await connection.commit();
        return 'REMOVED FROM DATABASE -- NO PROOF YET';
    } catch (err) {
        if (started) await connection.rollback();
        console.error("Error deleting client:", err);
        throw err;
    } finally {
        connection.release();
    }
};

//--------------------INSERT ORDER TO ORDERS TABLE----------------//
exports.dbInsertOrderToOrdersOld = async function(orderTime, clientId, orderInfo, totalPrice) {
    try {
        let clientName = await this.dbGetClientNameById(clientId);
        let insertReturn = await pool.query(`INSERT INTO ${tableOrders} 
         (time,info,sum,clientid,client)
          VALUES (now(), ? , ? , ? , ?);`, [orderInfo, totalPrice, clientId, clientName[0].name]);
        
        await this.dbInsertOrderToClient(orderTime, clientId, totalPrice);
        
        let insertId = insertReturn.insertId.toString();
        let name = clientName[0].name.toString();
        return (`רישום מספר ${insertId}, נרשם בהצלחה, על חשבון, ${name} `);
    } catch (err) {
        console.error("Error inserting order (old):", err);
        throw err;
    }
};

//--------------------INSERT ORDER TO ORDERS TABLE----------------//
exports.dbInsertOrderToOrders = async function(orderTime, clientId, orderInfo, totalPrice) {
    try {
        let clientName = await this.dbGetClientNameById(clientId);
        let sql = ('INSERT INTO ' + tableOrders + ' (time,info,sum,clientid,client) VALUES (now(),?);');
        let values = [
            [orderInfo, totalPrice, clientId, clientName[0].name]
        ];
        return await pool.query(sql, values);
    } catch (err) {
        console.error("Error inserting order:", err);
        throw err;
    }
};

//--------------------INSERT ORDER TO CLIENT TABLE----------------//
exports.dbInsertOrderToClient = async function(orderTime, clientId, totalPrice) {
    let sql = (`UPDATE ${tableClients} SET last_action = (NOW()),
  sum = sum+?
  WHERE id = ?;`);
    let values = [
        totalPrice, clientId
    ];
    return await pool.query(sql, values);
};

exports.dbInsertOrderToClientOld = async function(orderTime, clientId, totalPrice) {
    try {
        let orderResult = await pool.query(`UPDATE ${tableClients} SET last_action = (NOW()),
       sum = sum+?
       WHERE id = ?;`, [totalPrice, clientId]);
        
        let affectedRows = orderResult.affectedRows.toString();
        return affectedRows;
    } catch (err) {
        console.error("Error inserting order to client (old):", err);
        throw err;
    }
};

//-----------------------GET CLIENT NAME BY ID----------------------//
exports.dbGetClientNameById = function(id) {
    return pool.query("SELECT name FROM " + tableClients + " WHERE id = ?;", [id]);
};

//-----------------------GET ALL CLIENT DETAILS BY NAME OR NICK OR NUMBER----------------------//
exports.dbGetClientDetailsByFields = function(name, nick, account) {
    return pool.query("SELECT name,nick,account FROM " + tableClients +
        " WHERE name LIKE ? OR nick LIKE ? OR account LIKE ?;", [name, nick, account]);
};

//-----------------------GET CLIENT DETAILS BY ID----------------------//
exports.dbGetClientDetailsById = function(clientId) {
    return pool.query("SELECT name,nick,account FROM " + tableClients +
        " WHERE id= ?;", [clientId]);
};

//-----------------------CHANGE USER NICKNAME BY ID----------------------//
exports.dbChangeNickById = function(newNick, clientId) {
    let sql = ("UPDATE " + tableClients + " SET nick = ? WHERE id = ?;");
    let values = [
        newNick, clientId
    ];
    return pool.query(sql, values);
};

//-----------------------GET ALL CLIENT DETAILS BY ID----------------------//
exports.dbGetClientInfoById = function(id) {
    return pool.query("SELECT sign,sum,info," +
        utcColumn('`time`') + " AS `formatted_date`,orderid FROM " +
        tableOrders +
        " WHERE clientid = ? " +
        " ORDER BY time DESC;", [id])
        .then(rows => localized(rows, 'formatted_date', 'YYYY-MM-DD HH:mm'));
};

//-----------------------GET EXACT NAME FROM DB----------------------//
exports.dbGetExactName = function(name, nick, account) {
    return pool.query("SELECT name FROM " + tableClients +
        " WHERE name LIKE ? OR nick LIKE ? OR account LIKE ?;", [name, nick, account]);
};

//-----------------------GET BY NAME FROM DB----------------------//
exports.dbGetNameIfExist = function(name) {
    return pool.query("SELECT name FROM " + tableClients +
        " WHERE name LIKE ?;", [name]);
};

//-----------------------GET BY NICK FROM DB----------------------//
exports.dbGetNickIfExist = function(nick) {
    return pool.query("SELECT nick FROM " + tableClients +
        " WHERE nick LIKE ?;", [nick]);
};

//-----------------------GET BY ACCOUNT FROM DB----------------------//
exports.dbGetAccountIfExist = function(account) {
    return pool.query("SELECT account FROM " + tableClients +
        " WHERE account LIKE ?;", [account]);
};

//-----------------------GET ID NICK AND NAME FROM DB BY NAME SEARCH----------------------//
exports.dbGetNameBySearchName = function(clientName) {
    return pool.query("SELECT id,account,name,nick FROM " + tableClients +
        " WHERE name LIKE ? ORDER BY last_action DESC;", ['%' + clientName + '%']);
};

//-----------------------GET ID NICK AND NAME FROM DB BY NICK ----------------------//
exports.dbGetNameByNick = function(query) {
    let queryList = query.split(" ");
    if (queryList[1] == null) { queryList[1] = queryList[0] };
    if (queryList[2] == null) { queryList[2] = queryList[0] };
    if (queryList[3] == null) { queryList[3] = queryList[0] };
    if (queryList[4] == null) { queryList[4] = queryList[0] };
    return pool.query("SELECT id,nick,name FROM " + tableClients +
        " WHERE nick LIKE ? OR nick LIKE ? OR nick LIKE ? OR nick LIKE ? OR name LIKE ? OR name LIKE ? OR name LIKE ? OR name LIKE ? ORDER BY last_action DESC;",
        ['%' + queryList[0] + '%', '%' + queryList[1] + '%', '%' + queryList[2] + '%', '%' + queryList[3] + '%',
         '%' + queryList[0] + '%', '%' + queryList[1] + '%', '%' + queryList[2] + '%', '%' + queryList[3] + '%']);
};

//-----------------------ALL NAMES FOR THE KIOSK'S SEARCH, MOST RECENTLY ACTIVE FIRST----------------------//
exports.dbGetSearchableNames = function() {
    return pool.query("SELECT id,nick,name FROM " + tableClients + " ORDER BY last_action DESC;");
};

//-----------------------GET ID NICK AND NAME FROM DB BY EXACT NICK ----------------------//
exports.dbGetNameByNickExact = function(query) {
    return pool.query("SELECT id,nick,name FROM " + tableClients +
        " WHERE nick LIKE ? ORDER BY last_action DESC;", [query]);
};

//-----------------------GET ID NICK AND NAME FROM DB BY NICK AND NAME----------------------//
exports.dbGetNameBySearch = function(query) {
    let queryList = query.split(" ");
    if (queryList[1] == null) { queryList[1] = queryList[0] };
    if (queryList[2] == null) { queryList[2] = queryList[0] };
    if (queryList[3] == null) { queryList[3] = queryList[0] };
    if (queryList[4] == null) { queryList[4] = queryList[0] };
    return pool.query("SELECT id,nick,name FROM " + tableClients +
        " WHERE nick LIKE ? AND nick LIKE ? AND nick LIKE ? AND nick LIKE ? OR name LIKE ? OR name LIKE ? OR name LIKE ? OR name LIKE ? ORDER BY last_action DESC;",
        ['%' + queryList[0] + '%', '%' + queryList[1] + '%', '%' + queryList[2] + '%', '%' + queryList[3] + '%',
         '%' + queryList[0] + '%', '%' + queryList[1] + '%', '%' + queryList[2] + '%', '%' + queryList[3] + '%']);
};

//-----------------------GET INFO BY SCOPE----------------------//
exports.dbGetDataByScope = async function(scope) {
    if (scope == 1) { //SCOPE ORDERS
        return localized(await pool.query("SELECT orderid," + utcColumn('`time`') + " AS `formatted_date`" +
            ",info,sum,clientid,client FROM " + tableOrders +
            " WHERE clientid IN ( SELECT id FROM " + tableClients + " WHERE account >= 50 )" +
            " ORDER BY orderid DESC;"), 'formatted_date', 'DD-MM-YY');
    };
    if (scope == 2) { //SCOPE CLIENTS ALL
        return localized(await pool.query("SELECT id," + utcColumn('`last_action`') + " AS `formatted_date`" +
            ",sum,account,name,nick FROM " + tableClients +
            " WHERE account > 50" +
            " ORDER BY name;"), 'formatted_date', 'DD-MM-YY HH:mm');
    };
    if (scope == 3) { //SCOPE CLIENTS REAL
        return localized(await pool.query("SELECT id," + utcColumn('`last_action`') + " AS `formatted_date`" +
            ",sum,account,name,nick FROM " + tableClients +
            " ORDER BY name;"), 'formatted_date', 'DD-MM-YY HH:mm');
    };
    if (scope == 4) { //SCOPE REPORT WITH TOTAL SUM PER CLIENT
        return localized(await pool.query("SELECT sum," +
            utcColumn('`last_action`') + " AS `formatted_date`" +
            ",name,account FROM " + tableClients +
            " WHERE account >= 50 AND sum > 0 " +
            " ORDER BY last_action DESC ;"), 'formatted_date', 'DD/MM/YY');
    };
    if (scope == 5) { //SCOPE REPORT WITH ORDERS MERGED BY DATE
        // Merged here because the day depends on the system time zone.
        const orders = localized(await pool.query("SELECT " +
            tableOrders + ".sum AS `sum`," +
            utcColumn('`time`') + " AS `date`," +
            tableOrders + ".info AS `info`," +
            tableOrders + ".client AS `client`," +
            tableOrders + ".clientid AS `clientid`," +
            tableClients + ".account AS `account`" +
            " FROM " + tableOrders +
            " INNER JOIN " + tableClients + " ON " + tableOrders + ".clientid = clients.id " +
            " WHERE sign = 0 AND " +
            " clientid IN ( SELECT id FROM " + tableClients + " WHERE account >= 50 AND sum > 0)" +
            " ORDER BY orderid DESC;"), 'date', 'DD-MM-YY');
        const merged = new Map();
        for (const { clientid, sum, info, ...order } of orders) {
            const key = `${order.date} ${clientid}`;
            const row = merged.get(key);
            if (!row) {
                merged.set(key, { ...order, sum: Number(sum), info });
                continue;
            }
            row.sum += Number(sum);
            row.info = [row.info, info].filter(value => value !== null).join(',');
        }
        return [...merged.values()];
    };
};

//-----------------------GET ARCHIVE REPORT BY DATE----------------------//
exports.dbGetDataFromArchiveByDate = async function(archiveTableName) {
    const archives = await exports.dbGetListOfArchiveReport();
    if (typeof archiveTableName !== 'string' || !archives.some(row => Object.values(row).includes(archiveTableName))) {
        throw Object.assign(new Error('Unknown customer archive'), { status: 400 });
    }
    return localized(await pool.query("SELECT sum," +
        utcColumn('`last_action`') + " AS `formatted_date`" +
        ",name,account FROM " + quoteTable(archiveTableName) +
        " WHERE account >= 50 AND sum > 0 " +
        " ORDER BY last_action DESC ;"), 'formatted_date', 'DD/MM/YY');
};

//-----------------------GET ACCOUNT ORDERS BY ID----------------------//
exports.dbGetClientOrdersById = async function(clientId) {
    return localized(await pool.query("SELECT orderid," + utcColumn('`time`') + " AS `formatted_date`" +
        ",info,sum,client FROM " + tableOrders +
        " WHERE clientid = ? " +
        " ORDER BY orderid DESC;", [clientId]), 'formatted_date', 'YYYY-MM-DD HH:mm');
};

//-----------------------BACKUP TABLES INTERNALLY-----------------------//
exports.dbBackupTable = async function(time) {
    try {
        let tsmp = time.toString();
        tsmp = tsmp.replace("/", "");
        tsmp = tsmp.replace(",", "");
        tsmp = tsmp.replace(":", "");
        tsmp = tsmp.replace(" ", "");
        tsmp = tsmp.replace("/", "");
        tsmp = tsmp.replace(":", "");
        const backupTableName = (`${tableClients}_${tsmp}`);
        let backup_table = await pool.query(`CREATE OR REPLACE TABLE ${backupTableName} LIKE ${tableClients};`);
        let backup_rows = await pool.query(`INSERT IGNORE INTO ${backupTableName} SELECT * FROM ${tableClients}`);
        return (backupTableName);
    } catch (err) {
        console.error("Error backing up table:", err);
        throw err;
    }
};

//-----------------------GET LIST OF ARCHIVE REPORT-----------------------//
exports.dbGetListOfArchiveReport = async function() {
    const escaped = tableClients.replace(/[\\%_]/g, value => '\\' + value);
    return await pool.query("SHOW TABLES LIKE ?;", [escaped + '\\_%']);
};
//-----------------------DELETE OLD BACKUP TABLES INTERNALLY-----------------------//
exports.dbDeleteOldBackups = async function(time) {
    try {
        let tableBackups = await pool.query(`SHOW TABLES LIKE 'bk_%';`);
        for (i = 0; i < tableBackups.length - 1; i++) {
            let tableName = (JSON.stringify(tableBackups).split(',')[i].split(':')[1].replace('"', '').replace('"', '').replace('}', ''));
            let tableDropResponse = await pool.query("DROP TABLE " + tableName + ";");
        }
        return;
    } catch (err) {
        console.error("Error deleting old backups:", err);
        throw err;
    }
};

//-----------------------RESET CLIENTS ORDERS AFTER REPORT-----------------------//
exports.dbResetClientOrders = async function() {
    try {
        let resetClientOrders = await pool.query("UPDATE " + tableClients + " SET sum=0;");
        let resetOrders = await pool.query("UPDATE " + tableOrders + " SET sign=1 WHERE sign = 0;");
        return;
    } catch (err) {
        console.error("Error resetting client orders:", err);
        throw err;
    }
};

//--------------------INSERT NEW PRODUCTS TO DB----------------//
exports.dbInsertProduct = async function(newProduct) {
    let name = newProduct[0];
    let price = newProduct[1];
    let img = newProduct[2];
    let stock = newProduct[3];
    img = ("img/items/" + img);
    
    try {
        await pool.query("INSERT INTO " + tableProducts +
                " (itemname,price,itemimgpath,stock) VALUES (?,?,?,?);", [name, price, img, stock]);
        
        return ("התווסף מוצר : " + name + " במחיר : " + price);
    } catch (err) {
        console.error("Error inserting product:", err);
        throw err;
    }
};

//--------------------EDIT PRODUCT IN DB----------------//
exports.dbEditProductImage = async function(productId, filename) {
    return await pool.query(
        "UPDATE " + tableProducts + " SET itemimgpath = ? WHERE itemid = ?;",
        ["img/items/" + filename, productId]
    );
};

exports.dbEditProduct = async function(values, onStockChanged) {
    let productId = values[0];
    let newName = values[1];
    let newPrice = values[2];
    let newImage = "img/items/" + values[3];
    let newStock = values[4];
    let newOrder = values[5];
    
    const connection = await pool.getConnection();
    let started = false;
    let changedStock;
    try {
        await connection.beginTransaction();
        started = true;
        const previous = await connection.query(`SELECT stock FROM ${quoteTable(tableProducts)} WHERE itemid = ? FOR UPDATE`, [productId]);
        await connection.query("UPDATE " + tableProducts +
                " SET itemname = ? ,price = ? ,itemimgpath = ? ,stock = ? ,itemorder = ? WHERE itemid = ?;",
                [newName, newPrice, newImage, newStock, newOrder, productId]);
        const updated = previous.length ? await connection.query(`SELECT stock FROM ${quoteTable(tableProducts)} WHERE itemid = ?`, [productId]) : [];
        await connection.commit();
        started = false;
        if (updated.length && Number(previous[0].stock) !== Number(updated[0].stock)) {
            changedStock = Number(updated[0].stock);
        }
    } catch (err) {
        if (started) await connection.rollback();
        console.error("Error editing product:", err);
        throw err;
    } finally {
        connection.release();
    }
    if (onStockChanged && changedStock !== undefined) {
        await onStockChanged(Number(productId), changedStock);
    }
    return productId;
}

//--------------------DELETE PRODUCT BY ID----------------//
exports.dbDeleteProduct = async function(productId) {
    try {
        await pool.query(`DELETE FROM ${tableProducts} WHERE itemid = ?;`, [productId]);
        return ("REMOVED FROM DATABASE -- NO PROOF YET");
    } catch (err) {
        console.error("Error deleting product:", err);
        throw err;
    }
};

//----------------------GET ITEMS BOUGHT IN CURRENT REPORT---------------------//
exports.dbGetItemsBought = async function() {
    try {
        let item1Bought = await pool.query("SELECT SUM(item1) FROM " + tableClients + " WHERE account > 50;");
        let item2Bought = await pool.query("SELECT SUM(item2) FROM " + tableClients + " WHERE account > 50;");
        
        // Safe extraction
        let val1 = item1Bought[0]['SUM(item1)'] || 0;
        let val2 = item2Bought[0]['SUM(item2)'] || 0;
        
        return [val1, val2];
    } catch (err) {
        console.error("Error getting items bought:", err);
        throw err;
    }
};

//----------------------GET PRODUCTS INFO FOR ORDER---------------------//

exports.dbGetProductDetailsById = async function(itemId) {
    return await pool.query(`SELECT itemorder,itemname,price,itemimgpath FROM ${tableProducts}
 WHERE itemid = ?;`, [itemId]);
};

//----------------------MESSAGE BOARD POSTS---------------------//

exports.dbInsertPost = async function(post, user, img) {
    if (user == null) { user = 0 }
    if (img == null) { img = 0 }
    let sql = ('INSERT INTO ' + tablePosts + ' (user, post, img, date) VALUES (?, ?, ?, ?);');
    return await pool.query(sql, [user, post, img, systemTime.date()]);
};

exports.dbGetRecentPostIdsBefore = async function(postId, limit) {
    return await pool.query(`SELECT postid FROM ${tablePosts} WHERE postid < ? ORDER BY postid DESC LIMIT ?`, [postId, limit]);
};

// Text posts for the bots, newest first; sinceDate (YYYY-MM-DD) skips undated and older posts.
exports.dbGetPostsForBots = async function(limit, sinceDate, beforePostId) {
    const params = [];
    let sql = `SELECT postid, DATE_FORMAT(date, '%Y-%m-%d') AS date, user, post FROM ${tablePosts} WHERE post IS NOT NULL AND post <> ''`;
    if (sinceDate) { sql += ' AND date >= ?'; params.push(sinceDate); }
    if (beforePostId != null) { sql += ' AND postid < ?'; params.push(beforePostId); }
    sql += ' ORDER BY postid DESC LIMIT ?;';
    params.push(limit);
    return await pool.query(sql, params);
};

exports.dbGetAllPosts = async function() {
    let sql = (`SELECT * FROM ${tablePosts} ORDER BY postid ASC;`);
    return await pool.query(sql);
};

exports.dbGetPindPosts = async function() {
    let sql = (`SELECT post FROM ${tablePosts} WHERE pin = 1 ORDER BY RAND();`);
    return await pool.query(sql);
};

exports.dbGetDisplayPosts = async function(excludeSystem = false) {
    let sql = (`SELECT postid, post, display_priority FROM ${tablePosts}
        WHERE pin = 1
          ${excludeSystem ? 'AND COALESCE(user, 0) <> 77' : ''}
          AND display_enabled = 1
          AND (display_expires_at IS NULL OR display_expires_at > NOW())
        ORDER BY display_order ASC, postid ASC;`);
    return await pool.query(sql);
};

exports.dbGetManagePosts = async function() {
    let sql = (`SELECT postid, DATE_FORMAT(date, '%Y-%m-%d') AS date, post, img, user, pin, display_enabled, display_order, display_priority, display_is_temporary,
        display_duration_min, display_expires_at,
        (pin = 1 AND display_enabled = 1 AND (display_expires_at IS NULL OR display_expires_at > NOW())
            AND post IS NOT NULL AND TRIM(post) <> '') AS display_active
        FROM ${tablePosts}
        WHERE (post IS NOT NULL AND TRIM(post) <> '')
           OR (img IS NOT NULL AND img <> '' AND img <> '0')
        ORDER BY postid DESC;`);
    return await pool.query(sql);
};

exports.dbGetManagePinnedPosts = async function() {
    let sql = (`SELECT postid, post, user, pin, display_enabled, display_order, display_priority, display_is_temporary,
        display_duration_min, display_expires_at
        FROM ${tablePosts}
        WHERE pin = 1
        ORDER BY display_order ASC, postid DESC;`);
    return await pool.query(sql);
};

exports.dbGetPostById = async function(postid) {
    let sql = (`SELECT * FROM ${tablePosts} WHERE postid = ?;`);
    return await pool.query(sql, [postid]);
};

exports.dbIsPostPindById = async function(postid) {
    let sql = (`SELECT pin FROM ${tablePosts} WHERE postid = ?;`);
    let values = [
        [postid]
    ];
    return await pool.query(sql, values);
};

exports.dbPinPostById = async function(pin, postid) {
    // A fresh pin shows again even if an earlier time limit hid the message.
    const revive = pin ? ', display_enabled=1, display_is_temporary=0, display_expires_at=NULL' : '';
    let sql = (`UPDATE ${tablePosts} SET pin=?${revive} WHERE postid=?;`);
    return await pool.query(sql, [pin, postid]);
};

exports.dbUpdatePinnedPostText = async function(postid, previousText, text) {
    const sql = `UPDATE ${tablePosts} SET post = ? WHERE postid = ? AND pin = 1 AND BINARY post <=> BINARY ?`;
    return await pool.query(sql, [text, postid, previousText]);
};

exports.dbUpdateDisplayPost = async function(postid, displayEnabled, displayTemporary, durationMin, displayOrder, displayPriority, pinValue, post) {
    const setPin = Number.isInteger(pinValue);
    const setPost = typeof post === 'string';
    const sql = `UPDATE ${tablePosts}
        SET display_enabled = ?,
            display_is_temporary = ?,
            display_duration_min = ?,
            display_order = ?,
            display_priority = ?,
            display_expires_at = CASE WHEN ? = 1 AND ? = 1 THEN DATE_ADD(NOW(), INTERVAL ? MINUTE) ELSE NULL END
            ${setPin ? ', pin = ?' : ''}
            ${setPost ? ', post = ?' : ''}
        WHERE postid = ?;`;
    const values = [
        displayEnabled,
        displayTemporary,
        durationMin,
        displayOrder,
        displayPriority,
        displayEnabled,
        displayTemporary,
        durationMin
    ];
    if (setPin) {
        values.push(pinValue);
    }
    if (setPost) {
        values.push(post);
    }
    values.push(postid);
    return await pool.query(sql, values);
};

exports.dbInsertManagePost = async function(post, durationMin, displayOrder, displayPriority, displayTemporary) {
    const sql = (`INSERT INTO ${tablePosts}
        (user, post, img, date, pin, display_enabled, display_is_temporary, display_duration_min, display_order, display_priority, display_expires_at)
        VALUES (?, ?, 0, ?, 1, 1, ?, ?, ?, ?, CASE WHEN ? = 1 THEN DATE_ADD(NOW(), INTERVAL ? MINUTE) ELSE NULL END);`);
    const values = [77, post, systemTime.date(), displayTemporary, durationMin, displayOrder, displayPriority, displayTemporary, durationMin];
    return await pool.query(sql, values);
};

exports.dbDeletePostById = async function(postid) {
    let sql = ('DELETE FROM ' + tablePosts + ' WHERE postid = ?;');
    return await pool.query(sql, [postid]);
};

exports.dbDeletePostsByIds = async function(postids) {
    const placeholders = postids.map(() => '?').join(', ');
    return await pool.query(`DELETE FROM ${tablePosts} WHERE postid IN (${placeholders});`, postids);
};

exports.dbRemovePostImage = async function(postid) {
    const sql = `UPDATE ${tablePosts} SET img = '0'
        WHERE postid = ? AND img IS NOT NULL AND img <> '' AND img <> '0';`;
    return await pool.query(sql, [postid]);
};

// Sizes and row counts are the server's estimates.
exports.dbGetStorageUsage = async function() {
    const rows = await pool.query(`SELECT TABLE_NAME AS name, TABLE_ROWS AS row_count,
        COALESCE(DATA_LENGTH, 0) + COALESCE(INDEX_LENGTH, 0) AS bytes
        FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE';`);
    return rows.map(row => ({ name: row.name, rows: Number(row.row_count), bytes: Number(row.bytes) }));
};

exports.dbGetImageReferences = async function() {
    const products = await pool.query(`SELECT itemid, itemimgpath FROM ${tableProducts};`);
    const posts = await pool.query(`SELECT postid, img, user FROM ${tablePosts}
        WHERE img IS NOT NULL AND img <> '' AND img <> '0';`);
    return { products, posts };
};

// Passing newPath = null resets the products to the default image.
exports.dbReplaceProductImage = async function(oldPath, newPath) {
    return await pool.query(`UPDATE ${tableProducts} SET itemimgpath = ? WHERE itemimgpath IN (?, ?);`,
        [newPath || 'img/items/1.png', oldPath, '/' + oldPath]);
};

// Passing newImg = null removes the image from the posts.
exports.dbReplacePostImage = async function(oldImg, newImg) {
    return await pool.query(`UPDATE ${tablePosts} SET img = ? WHERE img = ? AND (user IS NULL OR user <> 77);`,
        [newImg === null ? '0' : newImg, oldImg]);
};

//-------------------------CHATBOT FACTS----------------------//
exports.dbInsertFact = async function(fact, level) {
    if (level == null) { level = 50 };
    if (!Number.isSafeInteger(level) || level < 0 || level > 100) throw new Error('Invalid fact priority');
    const rows = await pool.query(`SELECT COALESCE(MAX(sort_order), 0) + 1 AS nextOrder FROM ${quoteTable(tableFacts)}`);
    return await pool.query(
        `INSERT INTO ${quoteTable(tableFacts)} (fact, level, sort_order) VALUES (?, ?, ?)`,
        [fact, level, Number(rows[0].nextOrder)]
    );
};

exports.dbRemoveFact = async function(fact, level) {
    if (level == null) { level = 0 };
    let sql = ("DELETE FROM " + tableFacts + " WHERE fact LIKE ? AND factid > 1;");
    return await pool.query(sql, ['%' + fact + '%']);
};

exports.dbRemoveOldestFact = async function(fact, level) {
    if (level == null) { level = 0 };
    let sql = ("DELETE FROM " + tableFacts + " WHERE factid > 1 ORDER BY factid ASC LIMIT 1;");
    return await pool.query(sql);
};

exports.dbRemoveAllFacts = async function() {
    let sql = ("DELETE FROM " + tableFacts + " WHERE factid > 1;");
    return await pool.query(sql);
};

exports.dbRemoveEmptyFacts = async function() {
    return await pool.query(`DELETE FROM ${quoteTable(tableFacts)} WHERE fact IS NULL OR TRIM(fact) = ''`);
};

exports.dbGetFactsList = async function() {
    return await pool.query(`SELECT factid AS id, fact, level FROM ${quoteTable(tableFacts)} ORDER BY sort_order ASC, factid ASC`);
};

exports.dbReorderFacts = async function(ids) {
    if (!Array.isArray(ids) || !ids.every(Number.isSafeInteger) || new Set(ids).size !== ids.length) {
        throw new Error('Invalid fact order');
    }
    const rows = await exports.dbGetFactsList();
    const currentIds = new Set(rows.map(row => Number(row.id)));
    if (ids.length !== currentIds.size || ids.some(id => !currentIds.has(id))) {
        throw new Error('Fact order does not match the current facts');
    }
    if (!ids.length) return;
    const cases = ids.map(() => 'WHEN ? THEN ?').join(' ');
    const placeholders = ids.map(() => '?').join(', ');
    const parameters = ids.flatMap((id, index) => [id, index]).concat(ids);
    await pool.query(
        `UPDATE ${quoteTable(tableFacts)} SET sort_order = CASE factid ${cases} ELSE sort_order END WHERE factid IN (${placeholders})`,
        parameters
    );
};

exports.dbUpdateFactById = async function(id, fact, level) {
    if (level === undefined) {
        return await pool.query('UPDATE ' + tableFacts + ' SET fact = ? WHERE factid = ?;', [fact, id]);
    }
    if (!Number.isSafeInteger(level) || level < 0 || level > 100) throw new Error('Invalid fact priority');
    return await pool.query('UPDATE ' + tableFacts + ' SET fact = ?, level = ? WHERE factid = ?;', [fact, level, id]);
};

exports.dbRemoveFactById = async function(id) {
    return await pool.query('DELETE FROM ' + tableFacts + ' WHERE factid = ? AND factid > 1;', [id]);
};

exports.dbGetFacts = async function() {
    let sql = ('SELECT fact FROM ' + tableFacts + ';');
    return await pool.query(sql);
};

//-------------------------------DISPLAY MESSAGES----------------//

exports.dbGetDisplayInfoByClient = async function() {
    let sql = ('SELECT fact FROM ' + tableFacts + ';');
    return await pool.query(sql);
};

const qrLoginColumns = `l.id, l.nonce, l.code_hash, l.label, l.created_by, ${utcColumn('l.created_at')} AS created_at,
    ${utcColumn('l.expires_at')} AS expires_at, ${utcColumn('l.revoked_at')} AS revoked_at,
    ${utcColumn('l.last_used_at')} AS last_used_at, l.uses, l.paused, l.max_entries, l.session_minutes,
    l.open_from, l.open_to, l.open_days, (l.revoked_at IS NULL AND l.expires_at > NOW()) AS active`;

// A visitor is "online" when seen within the last five minutes.
const qrLoginUsage = () => {
    const visits = `FROM ${quoteTable(tableQrVisits)} v WHERE v.link_id = l.id`;
    return `(SELECT COUNT(*) ${visits} AND v.result = 'entered' AND v.ended_at IS NULL
            AND v.last_seen_at > NOW() - INTERVAL 5 MINUTE) AS online,
        (SELECT COALESCE(SUM(v.orders), 0) ${visits}) AS orders,
        (SELECT COALESCE(SUM(v.total), 0) ${visits}) AS total`;
};

exports.dbCreateQrLogin = async function(nonce, codeHash, label, hours, createdBy) {
    const result = await pool.query(`INSERT INTO ${quoteTable(tableQrLogins)}
        (nonce, code_hash, label, created_by, expires_at)
        VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))`, [nonce, codeHash, label, createdBy, hours]);
    return Number(result.insertId);
};

exports.dbListQrLogins = async function() {
    return pool.query(`SELECT ${qrLoginColumns}, ${qrLoginUsage()}
        FROM ${quoteTable(tableQrLogins)} l ORDER BY l.id DESC LIMIT 100`);
};

exports.dbGetQrLogin = async function(id) {
    const rows = await pool.query(`SELECT ${qrLoginColumns}, ${qrLoginUsage()}, l.design
        FROM ${quoteTable(tableQrLogins)} l WHERE l.id = ?`, [id]);
    return rows[0] || null;
};

exports.dbFindQrLogin = async function(codeHash) {
    const rows = await pool.query(`SELECT ${qrLoginColumns} FROM ${quoteTable(tableQrLogins)} l
        WHERE l.code_hash = ?`, [codeHash]);
    return rows[0] || null;
};

// Atomic, so simultaneous scans cannot pass the entry limit.
exports.dbCountQrLoginEntry = async function(id) {
    const result = await pool.query(`UPDATE ${quoteTable(tableQrLogins)} SET uses = uses + 1, last_used_at = NOW()
        WHERE id = ? AND (max_entries = 0 OR uses < max_entries)`, [id]);
    return Number(result.affectedRows) === 1;
};

exports.dbUpdateQrLogin = async function(id, settings) {
    const { label, hours, maxEntries, sessionMinutes, openFrom, openTo, openDays } = settings;
    const values = [label, maxEntries, sessionMinutes, openFrom, openTo, openDays];
    if (hours !== null) values.push(hours);
    const result = await pool.query(`UPDATE ${quoteTable(tableQrLogins)} SET label = ?, max_entries = ?,
        session_minutes = ?, open_from = ?, open_to = ?, open_days = ?
        ${hours === null ? '' : ', expires_at = DATE_ADD(NOW(), INTERVAL ? HOUR)'}
        WHERE id = ? AND revoked_at IS NULL`, [...values, id]);
    return Number(result.affectedRows) === 1;
};

exports.dbSetQrLoginPaused = async function(id, paused) {
    const result = await pool.query(`UPDATE ${quoteTable(tableQrLogins)} SET paused = ?
        WHERE id = ? AND revoked_at IS NULL`, [paused ? 1 : 0, id]);
    return Number(result.affectedRows) === 1;
};

exports.dbReplaceQrLoginCode = async function(id, nonce, codeHash) {
    const result = await pool.query(`UPDATE ${quoteTable(tableQrLogins)} SET nonce = ?, code_hash = ?
        WHERE id = ? AND revoked_at IS NULL`, [nonce, codeHash, id]);
    return Number(result.affectedRows) === 1;
};

exports.dbSaveQrLoginDesign = async function(id, design) {
    const result = await pool.query(`UPDATE ${quoteTable(tableQrLogins)} SET design = ? WHERE id = ?`, [design, id]);
    return Number(result.affectedRows) === 1;
};

exports.dbListQrDesigns = async function() {
    return pool.query(`SELECT id, design FROM ${quoteTable(tableQrLogins)} WHERE design IS NOT NULL`);
};

exports.dbRevokeQrLogin = async function(id) {
    const result = await pool.query(`UPDATE ${quoteTable(tableQrLogins)} SET revoked_at = COALESCE(revoked_at, NOW())
        WHERE id = ?`, [id]);
    return Number(result.affectedRows) === 1;
};

// Revoked or expired links can be removed. Their visit and order history is kept.
exports.dbDeleteQrLogin = async function(id) {
    await pool.query(`UPDATE ${quoteTable(tableQrVisits)} v JOIN ${quoteTable(tableQrLogins)} l ON l.id = v.link_id
        SET v.link_label = l.label WHERE l.id = ? AND v.link_label IS NULL`, [id]);
    const result = await pool.query(`DELETE FROM ${quoteTable(tableQrLogins)}
        WHERE id = ? AND (revoked_at IS NOT NULL OR expires_at <= NOW())`, [id]);
    return Number(result.affectedRows) === 1;
};

exports.dbAddQrVisit = async function(linkId, result, ip, device, client = {}) {
    const inserted = await pool.query(`INSERT INTO ${quoteTable(tableQrVisits)}
        (link_id, result, ip, device, link_label, device_id, user_agent, details) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [linkId, result, ip, device, client.label ?? null, client.deviceId ?? null, client.userAgent ?? null,
        client.details ? JSON.stringify(client.details) : null]);
    return Number(inserted.insertId);
};

// The visit together with its link, for validating a visitor's session.
exports.dbGetQrVisit = async function(visitId) {
    const rows = await pool.query(`SELECT ${qrLoginColumns}, v.link_id, v.ended_at IS NOT NULL AS ended,
        (l.session_minutes = 0 OR v.entered_at > NOW() - INTERVAL l.session_minutes MINUTE) AS within_time
        FROM ${quoteTable(tableQrVisits)} v JOIN ${quoteTable(tableQrLogins)} l ON l.id = v.link_id
        WHERE v.id = ? AND v.result = 'entered'`, [visitId]);
    return rows[0] || null;
};

exports.dbTouchQrVisit = async function(visitId) {
    await pool.query(`UPDATE ${quoteTable(tableQrVisits)} SET last_seen_at = NOW()
        WHERE id = ? AND last_seen_at < NOW() - INTERVAL 30 SECOND`, [visitId]);
};

exports.dbRecordQrVisitOrder = async function(visitId, order) {
    await pool.query(`INSERT INTO ${quoteTable(tableQrOrders)}
        (visit_id, order_id, client_id, client, info, total) VALUES (?, ?, ?, ?, ?, ?)`,
    [visitId, order.orderId, order.clientId, order.client, order.info, order.total]);
    await pool.query(`UPDATE ${quoteTable(tableQrVisits)} SET orders = orders + 1, total = total + ?
        WHERE id = ?`, [order.total, visitId]);
};

// Disconnects one visitor, or all of a link's visitors when visitId is null.
exports.dbEndQrVisits = async function(linkId, visitId = null) {
    await pool.query(`UPDATE ${quoteTable(tableQrVisits)} SET ended_at = NOW()
        WHERE link_id = ? AND ended_at IS NULL AND result = 'entered'${visitId === null ? '' : ' AND id = ?'}`,
    visitId === null ? [linkId] : [linkId, visitId]);
};

const qrVisitColumns = () => `v.id, v.link_id, COALESCE(l.label, v.link_label) AS label, v.result,
    ${utcColumn('v.entered_at')} AS entered_at, ${utcColumn('v.last_seen_at')} AS last_seen_at,
    ${utcColumn('v.ended_at')} AS ended_at, v.ip, v.device, v.device_id, v.orders, v.total,
    v.last_seen_at > NOW() - INTERVAL 5 MINUTE AS recent`;

// Shared filters for the visit and order logs, newest first.
function qrLogFilter(filter, idColumn, timeColumn, searched) {
    const where = [];
    const values = [];
    const add = (sql, ...parameters) => { where.push(sql); values.push(...parameters); };
    if (filter.linkId) add('v.link_id = ?', filter.linkId);
    if (filter.visitId) add('v.id = ?', filter.visitId);
    if (filter.before) add(`${idColumn} < ?`, filter.before);
    if (filter.from) add(`${timeColumn} >= ?`, sqlUtc(filter.from));
    if (filter.to) add(`${timeColumn} < ?`, sqlUtc(filter.to));
    if (filter.search) {
        const like = `%${filter.search.replace(/[\\%_]/g, '\\$&')}%`;
        add(`(${searched.map(column => `${column} LIKE ?`).join(' OR ')})`, ...searched.map(() => like));
    }
    return { where: where.length ? 'WHERE ' + where.join(' AND ') : '', values };
}

exports.dbListQrVisitLog = async function(filter = {}) {
    const { where, values } = qrLogFilter(filter, 'v.id', 'v.entered_at',
        ['l.label', 'v.link_label', 'v.ip', 'v.device', 'v.device_id', 'v.user_agent', 'v.details']);
    return pool.query(`SELECT ${qrVisitColumns()} FROM ${quoteTable(tableQrVisits)} v
        LEFT JOIN ${quoteTable(tableQrLogins)} l ON l.id = v.link_id ${where} ORDER BY v.id DESC LIMIT 100`, values);
};

exports.dbGetQrVisitDetails = async function(visitId) {
    const rows = await pool.query(`SELECT ${qrVisitColumns()}, v.user_agent, v.details
        FROM ${quoteTable(tableQrVisits)} v LEFT JOIN ${quoteTable(tableQrLogins)} l ON l.id = v.link_id
        WHERE v.id = ?`, [visitId]);
    return rows[0] || null;
};

// Each order with the login it came from and whether it is still in the orders table.
exports.dbListQrOrders = async function(filter = {}) {
    const { where, values } = qrLogFilter(filter, 'q.id', 'q.created_at',
        ['q.client', 'q.info', 'l.label', 'v.link_label', 'v.ip', 'v.device', 'v.device_id', 'v.user_agent',
            'v.details']);
    return pool.query(`SELECT q.id, q.visit_id, q.order_id, q.client, q.info, q.total,
        ${utcColumn('q.created_at')} AS created_at, COALESCE(l.label, v.link_label) AS label,
        v.ip, v.device, v.device_id,
        CASE WHEN o.orderid IS NULL THEN 'removed' WHEN o.sign = 0 THEN 'open' ELSE 'paid' END AS state
        FROM ${quoteTable(tableQrOrders)} q JOIN ${quoteTable(tableQrVisits)} v ON v.id = q.visit_id
        LEFT JOIN ${quoteTable(tableQrLogins)} l ON l.id = v.link_id
        LEFT JOIN ${quoteTable(tableOrders)} o ON o.orderid = q.order_id AND o.clientid = q.client_id
            AND o.sum = q.total
        ${where} ORDER BY q.id DESC LIMIT 100`, values);
};

// Which of these orders came from a QR login.
exports.dbGetQrOrderSources = async function(orderIds) {
    if (!orderIds.length) return [];
    return pool.query(`SELECT q.order_id, q.client_id, q.total, q.visit_id, v.ip, v.device,
        COALESCE(l.label, v.link_label) AS label
        FROM ${quoteTable(tableQrOrders)} q JOIN ${quoteTable(tableQrVisits)} v ON v.id = q.visit_id
        LEFT JOIN ${quoteTable(tableQrLogins)} l ON l.id = v.link_id
        WHERE q.order_id IN (${orderIds.map(() => '?').join(', ')})`, orderIds);
};

exports.dbGetQrVisitStats = async function(linkId) {
    const rows = await pool.query(`SELECT COALESCE(SUM(result = 'entered'), 0) AS entries,
        COALESCE(SUM(result = 'entered' AND entered_at >= ? AND entered_at < ?), 0) AS today,
        COALESCE(SUM(result <> 'entered'), 0) AS blocked,
        COUNT(DISTINCT CASE WHEN result = 'entered' THEN CONCAT_WS('|', ip, device) END) AS devices
        FROM ${quoteTable(tableQrVisits)} WHERE link_id = ?`, [...systemTime.dayRange().map(sqlUtc), linkId]);
    return Object.fromEntries(Object.entries(rows[0]).map(([key, value]) => [key, Number(value)]));
};
