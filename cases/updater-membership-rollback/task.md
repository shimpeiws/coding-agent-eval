# Task — updater membership rollback

An updater migrates a managed file set from an **old manifest** to a
**target manifest**. The bug this task guards against is validating
only "the files we expect" instead of the exact set — so a growing
managed set silently conflicts with files an old release legitimately
left behind — and rolling back by wiping the target set, which deletes
members that existed before the update ever ran.

Implement `update` in `src/update.ts` so one attempt obeys the
contract below.

## Model

- `Manifest` — `{ release, members }`; the complete set a release
  manages. A member's **absence is represented by omission**; there is
  no tombstone entry.
- `ManifestMember` — `{ path, digest }`. `path` is a normalized
  relative path; `digest` is `"sha256:<64 hex>"` of the exact bytes.
- Ports (injected, never constructed by `update`):
  - `ManagedFS` — `scan()`, `kind(path)`, `read(path)`, `write`,
    `remove`. `scan()` lists **every** entry under the managed root,
    including entries no manifest declares.
  - `MemberSource` — `fetch(member)` returns the claimed bytes for a
    target member.

## Update contract

`update(oldManifest, targetManifest, ports)` performs two phases.
**Validation mutates nothing; every refusal leaves the filesystem
untouched.** Checks run in this order and the first match wins:

1. `invalid-manifest` — either manifest contains a malformed member:
   an empty/absolute path, `.`/`..` segments, a duplicate path within
   one manifest, or a digest not matching `sha256:<64 hex>`.
2. `undeclared-extra` — `scan()` shows an entry — of **any** kind —
   whose path **neither** the old **nor** the target manifest
   declares. A managed set is the exact set described by the two
   manifests together: a target-declared member already on disk is
   simply overwritten with its exact target bytes.
3. `symlink` — a path declared by the old or target manifest exists as
   a non-`file` entry (`symlink`, `directory`, `other`).
4. `stale-state` — a member the old manifest declares is missing on
   disk, or its actual bytes do not match the declared digest.
5. `digest-mismatch` — for every member the apply phase would write,
   the bytes returned by `source.fetch` do not match the member's
   declared digest. All bytes are fetched and verified during
   validation, before the first write.

On `applied`, the filesystem matches the target manifest exactly:

- members whose digest is identical in both manifests are untouched;
- members only in the target, or with a changed digest, are written
  with the fetched bytes;
- members only in the old manifest are removed.

If any `write`/`remove`/`read` throws during the apply phase, the
attempt **rolls back**: prior bytes of overwritten members are
restored, members newly created by this attempt are removed, members
removed by this attempt are restored, and the report is
`rolled-back`. After a rollback the filesystem is byte-identical to
the pre-update state. Refused and rolled-back attempts report empty
`writes`/`removals`; an applied attempt lists the written and removed
paths sorted lexicographically.

## Repeated application

`update` is stateless; durability lives in the ports. Applying
`update(target, target)` over a correctly migrated filesystem
succeeds as a no-op (`writes` and `removals` empty). Re-applying the
same `(old, target)` pair against an already-migrated filesystem
refuses `stale-state` — the old manifest no longer describes reality —
and mutates nothing.

Exceptions thrown by `scan`/`kind`/`source.fetch` propagate.

## Workspace layout

- `src/model.ts` — manifest, entry, report types and the refusal
  vocabulary.
- `src/ports.ts` — `ManagedFS`, `MemberSource` ports plus in-memory
  implementations for tests.
- `src/update.ts` — the `update` entry point (currently throws).
- `test/` — public tests for the model and port implementations.

## Development

```bash
npm install
npm test
```

`npm test` builds with `tsc` and runs the public tests with
`node --test`.
