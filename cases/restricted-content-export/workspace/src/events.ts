/**
 * The recorded event vocabulary of an execution session.
 *
 * Every recorded event is an object with a unique increasing integer `seq`
 * and a string `channel`. The session source guarantees those two envelope
 * fields; everything else is channel payload, documented per channel below.
 *
 * | channel       | documented fields                                                            |
 * | ------------- | ---------------------------------------------------------------------------- |
 * | `lifecycle`   | `phase`: `"started" \| "interrupted" \| "finished"`, `at`: string          |
 * | `metric`      | `name`: string, `value`: number, `unit`?: string                            |
 * | `message`     | `role`: string, `text`: string                                                |
 * | `tool_call`   | `tool`: string, `callId`: string, `title`: string, `input`: unknown        |
 * | `tool_result` | `tool`: string, `callId`: string, `outcome`: `"ok" \| "failed" \| "refused"`, `durationMs`: number, `output`: unknown |
 * | `error`       | `text`: string, `context`?: unknown                                           |
 * | `artifact`    | `name`: string, `path`: string                                                |
 *
 * An event whose channel is not listed, or whose payload does not match its
 * channel's documented shape, is unrecognized. The export contract in
 * `export.ts` defines how each class of event is projected.
 */
export interface SessionEvent {
  readonly seq: number;
  readonly channel: string;
  readonly [field: string]: unknown;
}
