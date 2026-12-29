export const checks = {
  INVENTORY: "Hardware inventory",
  DEVICES: "Connected devices",
  SMART: "Storage health",
  CPU: "CPU load test",
  MEMORY: "Memory check",
  SENSORS: "Sensor recording",
  GPU: "GPU monitoring",
  SELFTEST: "Drive self-test history",
};
export type Kind = keyof typeof checks;
export const transitions: Record<string, string[]> = {
  INTAKE: ["DIAGNOSIS", "CANCELLED"],
  DIAGNOSIS: ["REPAIR", "CANCELLED"],
  REPAIR: ["WAITING", "VALIDATION", "CANCELLED"],
  WAITING: ["REPAIR", "CANCELLED"],
  VALIDATION: ["COMPLETED", "REPAIR", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};
export type Result = {
  outcome: "PASS" | "FAIL" | "INCONCLUSIVE" | "UNSUPPORTED";
  summary: string;
  fields: Record<string, string | number | boolean>;
  version: string;
};
export type Sample = {
  second: number;
  cpu: number;
  ram: number;
  temp?: number;
  gpu?: number;
};
export function compare(a: Result, b: Result) {
  return [...new Set([...Object.keys(a.fields), ...Object.keys(b.fields)])]
    .sort()
    .filter((k) => a.fields[k] !== b.fields[k])
    .map((key) => ({ key, before: a.fields[key], after: b.fields[key] }));
}
export const pending = ["QUEUED", "RUNNING"];
export function blockers(
  required: string[],
  jobs: { kind: string; status: string; result: unknown }[],
) {
  return required.filter((k) => {
    const last = jobs.find((j) => j.kind === k);
    return (
      !last ||
      last.status !== "COMPLETED" ||
      (last.result as Result)?.outcome !== "PASS"
    );
  });
}
