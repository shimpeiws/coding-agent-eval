# Provenance — <slug>

Maintainer-only. Never copied into an agent workspace.

- Incident: <identifier>
- Primary evidence: <pull request / issue numbers, corrective commit ids>
- No URLs are recorded: the source repository is private and this repository may
  become public.

## Mechanism retained

Describe which parts of the original failure mechanism this case preserves.

## Simplifications

Describe what was removed or reduced and why the failure mechanism survives.

## Uncertainty

Record details the evidence could not establish. Do not invent history.

## Mode

State the evaluation mode (`A` or `B`). Every Mode A manifest omits
`intermediate_state` and `review_finding`.

For Mode B also record:

- The source revision and whether the intermediate state is a historical
  revision or a labelled synthetic reconstruction (`synthetic:<state-id>`).
- The fixture path `intermediate/<state-id>/`, its tracked base tree and
  overlay, and how its `manifest.json` was regenerated.
- The one delivered review finding (claim and anchor) and why it is valid at
  that intermediate state.
- Evidence that the intermediate state contains no later findings, correction
  diff, or complete correction history.
- For a variant of an existing Mode A case: the source case slug and why this
  is a separate case entry rather than a flip of the existing `mode`.
