# Workspace — updater membership rollback

An update pipeline migrates a managed file set from an old release
manifest to a target release manifest over an injected filesystem.
Implement `update` in `src/update.ts` so exact-set validation,
digest verification, and rollback obey the contract in `task.md`.

```bash
npm install
npm test
```
