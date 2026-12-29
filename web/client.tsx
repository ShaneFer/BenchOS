import { transitions, type Kind, type Result, type Sample } from "../shared";
export type Job = {
  id: string;
  deviceId: string;
  repairId: string | null;
  kind: Kind;
  status: string;
  duration: number;
  created: string;
  attempt: number;
  actor: string;
  result: Result | null;
  samples?: Sample[];
};
export type Device = {
  id: string;
  label: string;
  model: string;
  paired: boolean;
  lastSeen: string | null;
};
export type Repair = {
  id: string;
  issue: string;
  stage: string;
  deviceId: string;
  version: number;
  created: string;
  validationAt: string;
  required: Kind[];
  events: { detail: string; actor: string; created: string }[];
};
export type Part = {
  id: string;
  label: string;
  sku: string;
  cost: number;
  stock: number;
  movements: {
    actor: string;
    detail: string;
    delta: number;
    created: string;
  }[];
};
export type State = {
  name: string;
  role: string;
  devices: Device[];
  repairs: Repair[];
  parts: Part[];
  jobs: Job[];
};
export const title = (s: string) =>
  s[0] + s.slice(1).toLowerCase().replaceAll("_", " ");
export const date = (s: string) =>
  new Date(s).toLocaleString("en-CA", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
export const short = (id: string) => id.slice(0, 7).toUpperCase();
export const active = (c: Repair) => !!transitions[c.stage].length;
export const outcome = (j: Job) =>
  j.status === "COMPLETED" && j.result ? j.result.outcome : j.status;
export const status = (s: string) => (
  <span className={"badge " + s}>{title(s)}</span>
);
export async function api<T = any>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(
    "/api/" + url,
    body === undefined
      ? {}
      : {
          method: "POST",
          body: JSON.stringify(body),
          headers: { "Content-Type": "application/json", "X-BenchOS": "1" },
        },
  );
  const json = await res.json().catch(() => ({ error: "Service unavailable" }));
  if (!res.ok)
    throw Object.assign(new Error(json.error || "Request failed"), {
      status: res.status,
    });
  return json;
}
