# Local testing

- Never start or stop the user's main application. Use `npm run start:agent`
  for a test server, and stop only processes you started. Automated tests should
  use an OS-assigned port (`listen(0)`).
- The agent port does not isolate the database, sessions, files, scheduled jobs,
  or external services. Use isolated test resources before starting the app or
  testing mutations; do not modify live data.
