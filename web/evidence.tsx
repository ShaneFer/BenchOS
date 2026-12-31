import { useEffect, useState } from "react";
import { ArrowRight, Printer } from "lucide-react";
import { checks, type Result, type Sample, compare, pending } from "../shared";
import {
  api,
  type Job,
  type Repair,
  short,
  status,
  outcome,
  date,
  title,
} from "./client";
export function Metrics({ job }: { job?: Job }) {
  const samples = job?.samples || [];
  const line = (key: keyof Sample) =>
    samples
      .map((p, i) =>
        p[key] !== undefined
          ? [
              (p.second / Math.max(1, samples.at(-1)!.second)) * 600,
              138 - Number(p[key]) * 1.3,
            ].join(",")
          : "",
      )
      .join(" ");
  const last = samples.at(-1);
  return (
    <div className="chart">
      <div className="row">
        <h3>System telemetry</h3>
        {job && (
          <span className="mono">
            {pending.includes(job.status) ? "● LIVE" : title(job.status)} ·{" "}
            {checks[job.kind]}
          </span>
        )}
      </div>
      {last ? (
        <>
          <div className="legends">
            {(
              [
                ["cpu", "CPU", "%"],
                ["ram", "Memory", "%"],
                ["temp", "CPU temp", "°C"],
                ["gpu", "GPU", "%"],
              ] as const
            ).map(
              ([key, name, unit]) =>
                last[key] != null && (
                  <span key={key} className={key}>
                    {name}{" "}
                    <b>
                      {last[key]}
                      {unit}
                    </b>
                  </span>
                ),
            )}
          </div>
          <div className="plot">
            <div>
              {[100, 75, 50, 25, 0].map((n) => (
                <small key={n}>{n}</small>
              ))}
            </div>
            <svg
              viewBox="0 0 600 146"
              preserveAspectRatio="none"
              aria-label="Recorded utilization and temperature"
            >
              <defs>
                <linearGradient id="fill" x2="0" y2="1">
                  <stop stopColor="var(--accent)" stopOpacity=".2" />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity=".01" />
                </linearGradient>
              </defs>
              {[8, 40.5, 73, 105.5, 138].map((y) => (
                <path
                  key={y}
                  d={`M0 ${y}H600`}
                  stroke="var(--line)"
                  strokeDasharray="4,4"
                />
              ))}
              <polygon
                points={"0,138 " + line("cpu") + " 600,138"}
                fill="url(#fill)"
              />
              {(["cpu", "ram", "temp", "gpu"] as const).map((key) => (
                <polyline
                  key={key}
                  className={key}
                  points={line(key)}
                  stroke="currentColor"
                  strokeWidth="2.2"
                  fill="none"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
          </div>
          <div className="axis">
            {[0, 0.25, 0.5, 0.75, 1].map((k) => (
              <small key={k}>{Math.round(last.second * k)}s</small>
            ))}
          </div>
        </>
      ) : (
        <Empty text="Run a sensor recording or CPU test for a trace." />
      )}
    </div>
  );
}
export function Empty({ text }: { text: string }) {
  return <div className="empty">{text}</div>;
}
export function Fields({ data }: { data: Result["fields"] }) {
  return (
    <div className="fields">
      {Object.entries(data).map(([k, v]) => (
        <div key={k}>
          <span>{k}</span>
          <b>{String(v)}</b>
        </div>
      ))}
    </div>
  );
}
function useHistory(key: string, value: string) {
  const [list, store] = useState<Job[]>([]),
    [loaded, loadedSet] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let stale = false;
    async function load() {
      let page = 0,
        all: Job[] = [];
      while (!stale) {
        const rows = await api<Job[]>(`jobs?${key}=${value}&page=${page++}`);
        all = all.concat(rows);
        if (rows.length < 50) break;
      }
      if (!stale) {
        store(all);
        loadedSet(true);
      }
    }
    load().catch(() => setError("Could not load history. Reopen to retry."));
    return () => {
      stale = true;
    };
  }, [key, value]);
  return { list, error, loaded };
}
export function Comparison({ device }: { device: string }) {
  const { list, error } = useHistory("deviceId", device);
  const [old, selectOld] = useState(""),
    [recent, selectRecent] = useState("");
  const complete = list.filter((j) => j.status === "COMPLETED" && j.result);
  const b = complete.find((j) => j.id === recent) || complete[0];
  const other = complete.filter((j) => j.kind === b?.kind && j.id !== b.id);
  const a = other.find((j) => j.id === old) || other[0];
  const opts = (items: Job[]) =>
    items.map((j) => (
      <option key={j.id} value={j.id}>
        {checks[j.kind]} · {date(j.created)} · {short(j.id)}
      </option>
    ));
  const diffs = a && b ? compare(a.result!, b.result!) : [];
  return (
    <>
      {error || (
        <>
          <label>
            Selected run
            <select
              value={b?.id || ""}
              onChange={(e) => selectRecent(e.target.value)}
            >
              {opts(complete)}
            </select>
          </label>
          {a && b ? (
            <>
              <label>
                Compare against
                <select
                  value={a.id}
                  onChange={(e) => selectOld(e.target.value)}
                >
                  {opts(other)}
                </select>
              </label>
              <div className="actions">
                {status(outcome(a))}
                <ArrowRight />
                {status(outcome(b))}
              </div>
              {(a.duration !== b.duration ||
                a.result?.version !== b.result?.version) && (
                <p>
                  Workload versions or durations differ. Performance figures may
                  not be comparable.
                </p>
              )}
              {diffs.length ? (
                <Fields
                  data={Object.fromEntries(
                    diffs.map((d) => [
                      d.key,
                      String(d.before ?? "Absent") +
                        " → " +
                        String(d.after ?? "Absent"),
                    ]),
                  )}
                />
              ) : (
                <p>No change in recorded fields.</p>
              )}
            </>
          ) : (
            <p>Complete two runs of the same check to compare them.</p>
          )}
        </>
      )}
    </>
  );
}
export function Report({
  repair: c,
  device,
  demo,
}: {
  repair: Repair;
  device: string;
  demo: boolean;
}) {
  const { list, error, loaded } = useHistory("repairId", c.id);
  const [details, include] = useState(false);
  return (
    <>
      <h2 className="report-brand">
        <img src="/benchos.svg" width="24" height="24" alt="" />
        BenchOS / {device}
      </h2>
      <p>
        {demo ? "SIMULATION · " : ""}#{short(c.id)} · {date(c.created)} ·{" "}
        {c.stage}
      </p>
      <p>{c.issue}</p>
      <label className="tick">
        <input
          type="checkbox"
          checked={details}
          onChange={(e) => include(e.target.checked)}
        />
        Include detailed hardware fields
      </label>
      <p>Required checks · {c.required.map((k) => checks[k]).join(", ")}</p>
      <h3>Service history</h3>
      {[...c.events].reverse().map((e, i) => (
        <p key={i}>
          {date(e.created)} · {e.actor} · {e.detail}
        </p>
      ))}
      <h3>Diagnostic evidence</h3>
      {error ||
        list.map((j) => (
          <article key={j.id}>
            <b>
              {checks[j.kind]} · {outcome(j)}
            </b>
            <small>
              {date(j.created)} · {j.actor} · Run {short(j.id)} · v
              {j.result?.version || "?"} · {j.duration}s requested
            </small>
            {j.result?.summary}
            {details && j.result && <Fields data={j.result.fields} />}
          </article>
        ))}
      <p>
        Results apply only to recorded workloads and available sensors. Review
        notes and hardware fields before sharing.
      </p>
      <button
        className="primary"
        disabled={!!error || !loaded}
        onClick={() => window.print()}
      >
        <Printer />
        Print or save PDF
      </button>
    </>
  );
}
