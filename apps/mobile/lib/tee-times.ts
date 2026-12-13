/**
 * Open tee times — mobile. Spec: docs/OPEN_TEE_TIMES_SPEC.md.
 * Data access (RPC, posts, reports, blocks) is added in step 7 (§4b).
 */

/**
 * "Everyone" (public) posts are built but hidden for launch: tee times start
 * friends-only. Keep in step with TEE_TIMES_PUBLIC_ENABLED in
 * apps/web/src/lib/tee-times.ts.
 */
export const TEE_TIMES_PUBLIC_ENABLED = false;
