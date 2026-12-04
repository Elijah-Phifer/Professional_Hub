export class ApiError extends Error {
  constructor(message: string, public problems: string[] = []) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json", "x-hub": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(json.error ?? res.statusText, json.problems ?? []);
  return json as T;
}

export const api = {
  get: <T,>(url: string) => request<T>("GET", url),
  put: <T,>(url: string, body: unknown) => request<T>("PUT", url, body),
  post: <T,>(url: string, body: unknown = {}) => request<T>("POST", url, body),
};

export type JsonSchema = {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  additionalProperties?: JsonSchema | boolean;
  enum?: unknown[];
  default?: unknown;
  description?: string;
  anyOf?: JsonSchema[];
};

export interface FileMeta {
  name: string;
  optional: boolean;
  exists: boolean;
  schema: JsonSchema;
}

export interface BuildInfo {
  error?: string;
  problems?: string[];
  warnings?: string[];
  blind?: boolean;
  ms?: number;
  at: string;
}

export interface SiteStatus {
  repo: string;
  siteUrl?: string;
  branch: string;
  behind: number;
  ahead: number;
  changes: string[];
  otherChanges: string[];
  diff?: string;
}
