# Control overlays

`reference` and `alternative` are independently valid implementations. The
combined `defective` overlay consumes the fix judgment after every attempt
outcome, records no retry context, enforces no retry budget, and returns a
settled outcome even when repair work is unfinished. The four `defective-*`
overlays each change one behavior: prematurely discharge the judgment, omit
retry context, replace the deadline scope guidance with a contrary
instruction, or turn budget exhaustion into a human wait.
