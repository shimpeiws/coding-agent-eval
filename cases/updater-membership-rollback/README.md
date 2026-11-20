# updater-membership-rollback

Mode A evaluation case. An update pipeline migrates a managed file set
from an old manifest to a target manifest over an injected filesystem.
The submission must validate the **exact** member set — extras left
behind by older releases refuse without mutation — verify digests on
both disk state and source bytes, and roll a failed apply back to the
byte-identical prior state, removing only members the attempt itself
introduced.

Based on incident `CWI-110` and recovery work `CWI-PR-106` /
`CWI-PR-55`. See `task.md` (agent-visible contract),
`requirements.md`, `provenance.md`, and `validation.md`.
