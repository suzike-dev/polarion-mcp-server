# Contributing

1. Fork the repository and create a focused branch.
2. Use Node.js 22.12 or newer.
3. Run `npm ci`, `npm test`, `npm run smoke`, and `npm audit --omit=dev`.
4. Never commit credentials, internal Polarion URLs, private project IDs, requirement content, or generated credential files.
5. Keep write operations behind explicit confirmations and add tests proving rejection happens before a network write.
6. Use Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).

Live integration tests require your own Polarion instance and must target disposable work items. Do not run write tests against a formal requirements document.
