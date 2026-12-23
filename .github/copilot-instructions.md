# Action auditing

- Route every new auditable action through `module/tools/auditLog.js`. HTTP
  mutation requests are already recorded by the middleware mounted in `app.js`;
  do not duplicate them in route handlers.
- For non-HTTP actions, await the singleton's `recordAction` method. Do not use
  legacy action/order loggers or introduce a second action logging mechanism.
- Do not add state-changing GET routes. If maintaining a legacy mutation GET,
  add its path to the middleware's `getActions` and test it.
- Never log credentials, tokens, cookies, session IDs, message text, arbitrary
  user input, request bodies, or query strings. Surface audit write failures.
- Follow the field contract and limitations in
  [the project specification](../docs/PROJECT_SPEC.md#action-auditing), and
  test new audit behavior.

# Local server testing

- Never start or stop the user's main application. Use `npm run start:agent`
  for a test server, and stop only the process you started. Unit tests should
  use an OS-assigned port (`listen(0)`).
- The agent port does not isolate the database, sessions, files, scheduled
  jobs, or external services. Use isolated test resources before starting the
  application or making changes through it; do not mutate live data.
