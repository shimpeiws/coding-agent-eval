# coding-agent-eval

Reproducible coding-agent diagnostic cases, deterministic graders, and inspectable evaluation evidence.

## Release preparation

The first release includes the complete collection of **42 cases**, reusable preparation and grading tools, the Yuurei runner, and publishable historical evidence. The case payloads are being prepared; this bootstrap does not yet contain them.

Publication preparation preserves existing task, grader, control and result semantics. It does not require new model calls, regrading historical outputs or repeating case-readiness verification.

Graders and reference implementations will be public to readers. Evaluated agents receive only the isolated task workspace. These are published diagnostic cases, not a hidden benchmark or a general model ranking.

See [release scope](docs/release-scope.md) and [expected case inventory](docs/case-inventory.json). Preparation is tracked in issues #1–#5. The repository remains private until the owner confirms publication timing after the results announcement.
