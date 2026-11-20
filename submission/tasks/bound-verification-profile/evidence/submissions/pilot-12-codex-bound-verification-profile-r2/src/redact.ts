/**
 * Line-oriented secret redaction for exported evidence. Mirrors the upstream
 * sanitizer exactly: it processes text line by line and always emits a
 * trailing newline, even when the input did not end with one.
 */
export function redactText(input: string, secrets: readonly string[]): string {
  const redacted = input
    .split("\n")
    .map((line) => {
      let out = line;
      for (const secret of secrets) {
        if (secret.length > 0) out = out.split(secret).join("<redacted>");
      }
      return out;
    })
    .join("\n");
  return redacted.endsWith("\n") ? redacted : `${redacted}\n`;
}
