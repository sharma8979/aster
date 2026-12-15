/**
 * Runs once when the server boots. In production, refuse to start with missing/weak configuration so a
 * misconfigured deploy fails loudly at boot instead of at the first user request.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const { checkProductionEnv } = await import("@/lib/env-check");
  const problems = checkProductionEnv(process.env);
  if (problems.length) {
    console.error(`\n[config] Refusing to start - fix these environment problems:\n${problems.map((p) => ` - ${p}`).join("\n")}\n`);
    throw new Error("Invalid production configuration");
  }
}