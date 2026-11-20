// Literal, synthetic fixtures. Digests were computed independently with
// Python hashlib during authoring, never from a submitted display function.
export const FIXTURES = [
  {
    "name": "layout",
    "hex": "7b226e616d65223a2276696f6c6574227d0d0a656e640d",
    "sha256": "3e002f6c4f1b91095343a7382635ba264edcb26a8bf310592d1193843ede6acf",
    "lineEndings": "lf",
    "redact": [
      "violet"
    ],
    "audit": "{\"name\":\"[REDACTED]\"}\nend\n"
  },
  {
    "name": "binary",
    "hex": "00ff610d0a7f",
    "sha256": "3706f1f7761162e328449fad05445a5925cf70881a0d15f8db553f9507c5c2af",
    "lineEndings": "lf",
    "redact": [
      "a"
    ],
    "audit": "\u0000\ufffd[REDACTED]\n\u007f"
  },
  {
    "name": "bom",
    "hex": "efbbbf636166c3a92065cc810d0a",
    "sha256": "601bd721f08748337237e4b7cfacd429ad632aeebb112c31ccfedf4fb23a28b1",
    "lineEndings": "lf",
    "redact": [
      "caf\u00e9"
    ],
    "audit": "\ufeff[REDACTED] e\u0301\n"
  },
  {
    "name": "empty",
    "hex": "",
    "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "lineEndings": "preserve",
    "redact": [],
    "audit": ""
  },
  {
    "name": "whitespace",
    "hex": "20207820200a0a",
    "sha256": "6df8474ee16e5aa6dc355e0c698f4813c5ab461dd3bbf1557dab0d1b1a020e87",
    "lineEndings": "preserve",
    "redact": [
      "x"
    ],
    "audit": "  [REDACTED]  \n\n"
  },
  {
    "name": "ordered",
    "hex": "72656420626c7565207265640d626c7565",
    "sha256": "0df082a576f021c71166221267a929ddd7ee200ccb2504790765ef6dd2031700",
    "lineEndings": "preserve",
    "redact": [
      "red",
      "blue"
    ],
    "audit": "[REDACTED] [REDACTED] [REDACTED]\r[REDACTED]"
  },
  {
    "name": "overlapping-tokens",
    "hex": "6162616261",
    "sha256": "f9b8d87e305fcf0125d889e2e40ea64b446b4c09d9459358c7d64a4a2fefcabe",
    "lineEndings": "preserve",
    "redact": [
      "ab",
      "aba"
    ],
    "audit": "[REDACTED][REDACTED]a"
  },
  {
    "name": "literal-metacharacters",
    "hex": "763d5b785d2e2a3b205b785d2e2a3b20656e64",
    "sha256": "49378a0f1446e966b8a21cf11b1cc991a934c3267b1d03117deb4c5f402dc438",
    "lineEndings": "preserve",
    "redact": [
      "[x].*"
    ],
    "audit": "v=[REDACTED]; [REDACTED]; end"
  }
] as const;
