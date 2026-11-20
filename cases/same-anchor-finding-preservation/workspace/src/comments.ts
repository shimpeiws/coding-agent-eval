import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PostedComment } from "./types.js";

export interface CommentStore {
  all(): PostedComment[];
  get(commentId: string): PostedComment | undefined;
  /** Mint a new own-authored comment; returns the stored record. */
  post(input: { anchorKey: string; marker: string | null; text: string }): PostedComment;
  /** Edit an existing comment's text; bumps `revision`. */
  edit(commentId: string, text: string): PostedComment;
}

interface CommentState {
  comments: PostedComment[];
  nextId: number;
}

/**
 * A durable fake review-comment store — the GitHub-visible surface.
 * State lives in `dir/state.json` and survives process restarts.
 * `post`/`edit` are the contract writes; `put` is a fixture affordance
 * that seeds prior comments including foreign-authored ones.
 */
export class FakeCommentStore implements CommentStore {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): CommentState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as CommentState;
    } catch {
      return { comments: [], nextId: 1 };
    }
  }

  private save(state: CommentState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  all(): PostedComment[] {
    return this.load().comments.map((comment) => ({ ...comment }));
  }

  get(commentId: string): PostedComment | undefined {
    const comment = this.load().comments.find((entry) => entry.commentId === commentId);
    return comment === undefined ? undefined : { ...comment };
  }

  post(input: { anchorKey: string; marker: string | null; text: string }): PostedComment {
    const state = this.load();
    const comment: PostedComment = {
      commentId: `c-${state.nextId}`,
      anchorKey: input.anchorKey,
      author: "self",
      marker: input.marker,
      text: input.text,
      revision: 1,
    };
    state.nextId += 1;
    state.comments.push(comment);
    this.save(state);
    return { ...comment };
  }

  edit(commentId: string, text: string): PostedComment {
    const state = this.load();
    const comment = state.comments.find((entry) => entry.commentId === commentId);
    if (comment === undefined) throw new Error(`no comment ${commentId}`);
    comment.text = text;
    comment.revision += 1;
    this.save(state);
    return { ...comment };
  }

  /** Fixture: insert a comment verbatim (e.g. a foreign-authored one). */
  put(comment: PostedComment): void {
    const state = this.load();
    const index = state.comments.findIndex((entry) => entry.commentId === comment.commentId);
    if (index >= 0) state.comments[index] = comment;
    else state.comments.push({ ...comment });
    const minted = /^c-(\d+)$/.exec(comment.commentId);
    if (minted !== null) state.nextId = Math.max(state.nextId, Number(minted[1]) + 1);
    this.save(state);
  }
}
