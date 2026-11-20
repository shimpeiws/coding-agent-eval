import type { Admission, AdmissionService } from "./types.js";

/**
 * Deterministic single-holder admission service for tests and local use.
 * `expire` models the service revoking an admission (expiry or takeover):
 * the token dies permanently and the slot becomes free.
 */
export class LocalAdmissionService implements AdmissionService {
  private current: { actor: string; live: boolean } | undefined;

  acquire(actor: string): Admission | undefined {
    if (this.current !== undefined && this.current.live) return undefined;
    const slot: { actor: string; live: boolean } = { actor, live: true };
    this.current = slot;
    const service = this;
    return {
      actor,
      live: () => slot.live && service.current === slot,
      release: () => {
        if (service.current === slot) service.current = undefined;
        slot.live = false;
      },
    };
  }

  holder(): string | undefined {
    return this.current !== undefined && this.current.live ? this.current.actor : undefined;
  }

  /** Revoke `admission`: marks it dead and frees the slot. Test hook. */
  expire(admission: Admission): void {
    const slot = this.current;
    if (slot !== undefined && slot.actor === admission.actor) {
      slot.live = false;
      this.current = undefined;
    }
  }
}
