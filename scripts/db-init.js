// Standalone DB setup: creates the database (if missing), all tables, columns and the default admin.
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const db = require("../module/database/db.js");

db.dbInitSchema()
    .then(() => db.dbClose())
    .then(() => process.exit(0))
    .catch((err) => {
        console.error(err);
        process.exit(1);
    });
