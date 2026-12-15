export class ApiError extends Error {
  constructor(message: string, public status: number, public details?: unknown) {
    super(message);
  }
}

/** Turn API error details (zod flatten / string[]) into one readable line. */
export function describeError(e: unknown): string {
  if (!(e instanceof ApiError)) return e instanceof Error ? e.message : "Something went wrong";
  const d = e.details as { fieldErrors?: Record<string, string[]>; formErrors?: string[] } | string[] | undefined;
  if (Array.isArray(d) && d.every((x) => typeof x === "string")) return `${e.message}: ${d.join("; ")}`;
  if (d && !Array.isArray(d) && typeof d === "object" && "fieldErrors" in d) {
    const parts = Object.entries(d.fieldErrors ?? {}).map(([k, v]) => `${k}: ${v.join(", ")}`).concat(d.formErrors ?? []);
    if (parts.length) return `${e.message} — ${parts.join("; ")}`;
  }
  return e.message;
}

export async function api<T = unknown>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((data as { error?: string }).error ?? "Request failed", res.status, (data as { details?: unknown }).details);
  return data as T;
}
