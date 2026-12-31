import { useState, useEffect, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Monitor,
  Activity,
  Wrench,
  Package,
  Settings,
  LogOut,
  ArrowRight,
  Plus,
  ChevronRight,
  ChevronLeft,
  X,
  Play,
  Printer,
  Search,
  ArrowLeftRight,
  AlertTriangle,
  Cpu,
  Layers,
  Menu,
  FlaskConical,
  Server,
  Square,
  RefreshCw,
} from "lucide-react";
import {
  checks,
  type Kind,
  type Result,
  transitions,
  pending,
  blockers,
} from "../shared";
import "@fontsource-variable/inter";
import "@fontsource/ibm-plex-mono/500.css";
import "./style.css";

import {
  api,
  type Device,
  type Job,
  type Part,
  type Repair,
  type State,
  short,
  status,
  outcome,
  active,
  date,
  title,
} from "./client";
import { Metrics, Comparison, Fields, Empty, Report } from "./evidence";
const nav = [
  ["Overview", LayoutDashboard],
  ["Devices", Monitor],
  ["Diagnostics", Activity],
  ["Repairs", Wrench],
  ["Inventory", Package],
  ["Settings", Settings],
] as const;
const options = Object.entries(checks).map(([key, value]) => (
  <option key={key} value={key}>
    {value}
  </option>
));
function Brand() {
  return (
    <div className="brand">
      <img src="/benchos.svg" width="32" height="32" alt="" />
      BenchOS
    </div>
  );
}
function App() {
  const [state, set] = useState<State | null>(),
    [error, err] = useState(""),
    [busy, wait] = useState(false),
    [menu, showMenu] = useState(false);
  const [route, routeTo] = useState(location.hash.slice(1) || "Overview"),
    [modal, open] = useState(""),
    [query, search] = useState(""),
    [page, setPage] = useState(0);
  const [inventorySnapshot, setSnapshot] = useState<{
    created: string;
    result: Result;
  } | null>(null);
  const [chosen, pick] = useState(""),
    [test, select] = useState<Kind>("INVENTORY"),
    [code, pairCode] = useState(""),
    [filter, filterBy] = useState("");
  const [history, store] = useState<Job[]>([]),
    [job, inspect] = useState<Job>(),
    [trace, graph] = useState<Job>(),
    [notice, msg] = useState("");
  const [tab, id] = route.split("/");
  const go = (s: string) => {
    location.hash = s;
    showMenu(false);
    search("");
    filterBy("");
    open("");
    setPage(0);
    err("");
  };
  useEffect(() => {
    const fn = () => {
      store([]);
      inspect(undefined);
      setSnapshot(null);
      routeTo(location.hash.slice(1) || "Overview");
      window.scrollTo(0, 0);
      open("");
      search("");
      setPage(0);
    };
    window.addEventListener("hashchange", fn);
    return () => window.removeEventListener("hashchange", fn);
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        open("");
        showMenu(false);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const [rev, reload] = useState(0);
  useEffect(() => {
    let closed = false,
      timeout: number;
    const poll = async () => {
      let delay = 4000;
      try {
        const data = await api<State>("state");
        if (closed) return;
        set(data);
        if (data.jobs.some((j) => pending.includes(j.status))) delay = 1000;
        if (tab === "Devices" && id) {
          const snapshot = await api("devices/" + id + "/inventory");
          if (!closed) setSnapshot(snapshot);
        }
        if (tab === "Diagnostics" && id) {
          const j = await api<Job>("jobs/" + id);
          if (!closed) inspect(j);
        }
        if (
          ((tab === "Devices" || tab === "Repairs") && id) ||
          (tab === "Diagnostics" && !id)
        ) {
          const key =
            tab === "Devices"
              ? "deviceId=" + id
              : tab === "Repairs"
                ? "repairId=" + id
                : "";
          const jobs = await api<Job[]>("jobs?page=" + page + "&" + key);
          if (!closed) store(jobs);
        }
        if (tab === "Overview") {
          const j = data.jobs.find(
            (j) =>
              ["CPU", "SENSORS", "GPU"].includes(j.kind) &&
              ["RUNNING", "COMPLETED"].includes(j.status),
          );
          const t = j ? await api<Job>("jobs/" + j.id) : undefined;
          if (!closed) graph(t);
        }
      } catch (e: any) {
        if (!closed) {
          if (e.status === 401) {
            set(null);
            store([]);
            graph(undefined);
            inspect(undefined);
            return;
          }
          err(e.message);
        }
      }
      if (!closed) timeout = window.setTimeout(poll, delay);
    };
    poll();
    return () => {
      closed = true;
      clearTimeout(timeout);
    };
  }, [route, page, rev]);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => msg(""), 3000);
      return () => clearTimeout(t);
    }
  }, [notice]);
  async function act(
    url: string,
    data: object = {},
    next?: string | ((a: any) => void),
  ) {
    if (busy) return;
    wait(true);
    err("");
    try {
      const value = await api(url, data);
      open("");
      reload((n) => n + 1);
      if (typeof next === "function") next(value);
      else if (next) go(next);
      else msg("Changes saved");
    } catch (e: any) {
      err(e.message);
    } finally {
      wait(false);
    }
  }
  function submit(fn: (d: Record<string, string>, f: FormData) => void) {
    return (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      fn(Object.fromEntries(f) as Record<string, string>, f);
    };
  }
  const alert = error && (
    <button className="alert" onClick={() => err("")}>
      {error}
      <X size={16} />
    </button>
  );
  if (state === undefined)
    return <div className="loading">{alert || "Connecting to BenchOS…"}</div>;
  if (!state) {
    const demoOnly = import.meta.env.VITE_DEMO_ONLY === "true";
    const explore = () => act("demo", {}, "Overview");
    return (
      <main className="signin">
        <div className="signin-bar">
          <div className="signin-width">
            <Brand />
            <span>Diagnostics &amp; repair</span>
          </div>
        </div>
        <div className="signin-width signin-body">
          <div className="signin-copy">
            {demoOnly ? (
              <>
                <h1>Workshop demo</h1>
                <p>
                  Investigate a storage fault and verify the repair on a
                  simulated PC.
                </p>
              </>
            ) : (
              <form onSubmit={submit((d) => act("login", d, "Overview"))}>
                <h1>Technician sign in</h1>
                <label>
                  Username
                  <input name="name" autoComplete="username" required />
                </label>
                <label>
                  Password
                  <input
                    type="password"
                    name="password"
                    autoComplete="current-password"
                    required
                  />
                </label>
                <button className="signin-action" disabled={busy}>
                  Sign in <ArrowRight />
                </button>
              </form>
            )}
            <button
              type="button"
              className={demoOnly ? "explore signin-action" : "explore"}
              disabled={busy}
              onClick={explore}
            >
              Explore demo <ArrowRight />
            </button>
            <small>Simulated hardware · Demo expires in 2 hours</small>
          </div>
          <button
            type="button"
            className="repair-ticket"
            disabled={busy}
            onClick={explore}
            aria-label="Open Studio PC demo repair ticket"
            aria-describedby="ticket-details"
          >
            <span className="ticket-top">
              Repair ticket <span>Demo</span>
            </span>
            <span className="ticket-device">Studio PC</span>
            <span id="ticket-details">
              Intermittent storage errors
              <span className="ticket-line">
                Original drive <b>512 GB NVMe</b>
              </span>
              <span className="ticket-line">
                Media errors <b className="ticket-count">14</b>
              </span>
              <span className="ticket-line">
                Status <b>In repair</b>
              </span>
            </span>
            <span className="ticket-code" aria-hidden="true" />
          </button>
        </div>
        {alert}
      </main>
    );
  }
  const { devices, repairs, parts, jobs, role } = state;
  const demo = role === "DEMO";
  const device = (key: string) => devices.find((d) => d.id === key);
  const desk = (key: string) =>
    repairs.find((c) => c.deviceId === key && active(c));
  const online = (d: Device) =>
    demo || (!!d.lastSeen && Date.now() - Date.parse(d.lastSeen) < 45000);
  const tone = (d: Device) =>
    status(online(d) ? "ONLINE" : d.paired ? "OFFLINE" : "UNPAIRED");
  const dev = device(id),
    repair = repairs.find((c) => c.id === id),
    part = parts.find((p) => p.id === id);
  const focus = dev?.id || repair?.deviceId || devices[0]?.id || "";
  const show = (name: string, key = focus, kind: Kind = "INVENTORY") => {
    pick(key);
    open(name);
    select(kind);
    err("");
  };
  const run = (key = focus, kind: Kind = "INVENTORY") =>
    show(devices.length ? "Run diagnostic" : "Add device", key, kind);
  const button = (
    <button className="primary" onClick={() => run()}>
      <Play />
      Run diagnostic
    </button>
  );
  const link = (path: string, label: string) => (
    <button className="link" onClick={() => go(path)}>
      {label}
      <ChevronRight />
    </button>
  );
  const label = (key: string) => device(key)?.label || "Unknown";
  const match = (...values: string[]) =>
    values.join(" ").toLowerCase().includes(query.toLowerCase());
  const find = (
    <div className="find">
      <Search />
      <input
        placeholder="Search records"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
    </div>
  );
  const pager = (
    <div className="pager">
      <button disabled={!page} onClick={() => setPage(page - 1)}>
        <ChevronLeft />
      </button>
      Page {page + 1}
      <button disabled={history.length < 50} onClick={() => setPage(page + 1)}>
        <ChevronRight />
      </button>
    </div>
  );
  const panel = (heading: string, body: ReactNode, right?: ReactNode) => (
    <section className="panel">
      <div className="row">
        <h3>{heading}</h3>
        {right}
      </div>
      {body}
    </section>
  );
  const heading = (heading: string, caption: string, buttons?: ReactNode) => (
    <header>
      <div>
        <h1>{heading}</h1>
        <p>{caption}</p>
      </div>
      <div className="actions">{buttons}</div>
    </header>
  );
  const table = (headers: string[], rows: ReactNode[][], paths: string[]) => (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr
              key={paths[i]}
              tabIndex={0}
              onClick={() => go(paths[i])}
              onKeyDown={(e) => e.key === "Enter" && go(paths[i])}
            >
              {row.map((item, j) => (
                <td key={j}>{item}</td>
              ))}
              <td>
                <ChevronRight />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <Empty text="No records to show." />}
    </div>
  );
  const jobList = (list: Job[]) =>
    table(
      ["Diagnostic", "Device", "Requested", "Result"],
      list.map((j) => [
        <b className="item">
          <Cpu />
          {checks[j.kind]}
        </b>,
        label(j.deviceId),
        date(j.created),
        status(outcome(j)),
      ]),
      list.map((j) => "Diagnostics/" + j.id),
    );
  const caseList = (list: Repair[]) =>
    table(
      ["Case", "Device", "Reported issue", "Stage"],
      list.map((c) => [
        <span className="mono">#{short(c.id)}</span>,
        label(c.deviceId),
        c.issue,
        status(c.stage),
      ]),
      list.map((c) => "Repairs/" + c.id),
    );
  const waiting = jobs.filter((j) => pending.includes(j.status));
  const unresolved = jobs.filter(
    (j, i) =>
      ["FAIL", "FAILED", "INCONCLUSIVE", "TIMED_OUT"].includes(outcome(j)) &&
      !jobs
        .slice(0, i)
        .some(
          (n) =>
            n.deviceId === j.deviceId &&
            n.kind === j.kind &&
            n.status === "COMPLETED",
        ),
  );
  function overview() {
    const stats = [
      [Monitor, "Connected devices", devices.filter(online).length, "Devices"],
      [Wrench, "Open repairs", repairs.filter(active).length, "Repairs"],
      [Activity, "Active jobs", waiting.length, "Diagnostics"],
      [AlertTriangle, "Needs review", unresolved.length, "Diagnostics"],
    ] as const;
    return (
      <>
        {heading(
          "Overview",
          demo
            ? "Simulated workshop · All measurements are examples."
            : "Workshop activity and recent system checks.",
          <>
            <button onClick={() => show("Add device")}>
              <Plus />
              Add device
            </button>
            {button}
          </>,
        )}
        <div className="stats">
          {stats.map(([Icon, s, n, path], i) => (
            <button
              key={s}
              onClick={() => {
                go(path);
                if (i === 3) filterBy("REVIEW");
              }}
            >
              <span className={"tile t" + i}>
                <Icon />
              </span>
              <span>
                {s}
                <strong>{n}</strong>
              </span>
            </button>
          ))}
        </div>
        <div className="split">
          <section className="panel telemetry">
            <Metrics job={trace} />
            <div className="foot">
              {trace ? (
                <>
                  <span>
                    {label(trace.deviceId)} · {date(trace.created)}
                  </span>
                  {link("Diagnostics/" + trace.id, "View run")}
                </>
              ) : (
                button
              )}
            </div>
          </section>
          {panel(
            "Repair queue",
            <div className="queue">
              {repairs
                .filter(active)
                .slice(0, 4)
                .map((c) => (
                  <button key={c.id} onClick={() => go("Repairs/" + c.id)}>
                    <div>
                      <b>{label(c.deviceId)}</b>
                      <small>{c.issue}</small>
                    </div>
                    {status(c.stage)}
                  </button>
                ))}
              {!repairs.some(active) && <Empty text="No open cases." />}
            </div>,
            link("Repairs", "View all"),
          )}
        </div>
        {panel(
          "Recent diagnostics",
          jobList(jobs.slice(0, 6)),
          link("Diagnostics", "All runs"),
        )}
      </>
    );
  }
  function devicesPage() {
    const list = devices.filter((d) => match(d.label, d.model));
    if (!dev)
      return (
        <>
          {heading(
            "Devices",
            "Registered computers and their agent connections.",
            <button className="primary" onClick={() => show("Add device")}>
              <Plus />
              Add device
            </button>,
          )}
          {panel(
            "Device registry",
            table(
              ["Device", "Model", "Agent", "Last seen"],
              list.map((d) => [
                <b className="item">
                  <Monitor />
                  {d.label}
                </b>,
                d.model,
                tone(d),
                demo ? "Simulated" : d.lastSeen ? date(d.lastSeen) : "Never",
              ]),
              list.map((d) => "Devices/" + d.id),
            ),
            find,
          )}
        </>
      );
    const c = desk(dev.id);
    const inv = inventorySnapshot;
    return (
      <>
        {heading(
          dev.label,
          dev.model,
          <>
            {c ? (
              link("Repairs/" + c.id, "Open repair")
            ) : (
              <button onClick={() => show("New repair")}>New repair</button>
            )}
            {button}
          </>,
        )}
        {panel(
          "Agent connection",
          <div className="pad row">
            <p>
              {demo
                ? "Simulator processes queued jobs."
                : dev.paired
                  ? "Paired agent · last seen " +
                    (dev.lastSeen ? date(dev.lastSeen) : "pending")
                  : "Pair the local agent to run diagnostics."}
            </p>
            {role === "ADMIN" && (
              <div className="actions">
                {dev.paired && (
                  <button onClick={() => show("Revoke agent")}>
                    Revoke agent
                  </button>
                )}
                {!dev.paired && (
                  <button
                    onClick={() =>
                      act(
                        "devices/" + id + "/access",
                        { action: "pair" },
                        (v) => {
                          pairCode(v.code);
                          open("Pair agent");
                        },
                      )
                    }
                  >
                    Get pairing code
                  </button>
                )}
              </div>
            )}
          </div>,
          tone(dev),
        )}
        {panel(
          "Latest inventory",
          inv ? (
            <>
              <div className="pad">
                <small>
                  {date(inv.created)} · {inv.result.summary}
                </small>
              </div>
              <Fields data={inv.result.fields} />
            </>
          ) : (
            <Empty text="Run a hardware inventory to capture system specifications." />
          ),
          <button onClick={() => run(id)}>
            <RefreshCw />
            Scan
          </button>,
        )}
        {panel(
          "Repair history",
          caseList(repairs.filter((c) => c.deviceId === id)),
        )}
        {panel(
          "Diagnostic history",
          <>
            {jobList(history)}
            {pager}
          </>,
          <button onClick={() => show("Compare runs")}>
            <ArrowLeftRight />
            Compare
          </button>,
        )}
      </>
    );
  }
  function diagnostics() {
    if (id && job?.id !== id) return <Empty text="Loading run details…" />;
    if (id && job?.id === id) {
      const d = job;
      return (
        <>
          {heading(
            checks[d.kind],
            label(d.deviceId) + " · " + date(d.created),
            <>
              {pending.includes(d.status) ? (
                <button onClick={() => act("jobs/" + id + "/cancel")}>
                  <Square />
                  Cancel job
                </button>
              ) : (
                <button
                  className="primary"
                  onClick={() => run(d.deviceId, d.kind)}
                >
                  <Play />
                  Run again
                </button>
              )}
            </>,
          )}
          {panel(
            "Run #" + short(id),
            <>
              <div className="pad">
                <p>
                  {d.result?.summary ||
                    (
                      {
                        QUEUED:
                          "Waiting for the paired agent to pick up this job.",
                        RUNNING:
                          "Running on the paired agent. Check the local console for approval requests.",
                        TIMED_OUT: "Agent did not respond in time.",
                      } as Record<string, string>
                    )[d.status] ||
                    title(d.status)}
                </p>
                <small>
                  {title(d.status)} · Requested by {d.actor} · {d.attempt}{" "}
                  attempts {d.result && " · Adapter " + d.result.version}
                </small>
              </div>
              {!!d.samples?.length && <Metrics job={d} />}
              {d.result && <Fields data={d.result.fields} />}
              <div className="foot">
                {link("Devices/" + d.deviceId, "Device details")}
                {d.repairId && link("Repairs/" + d.repairId, "Repair case")}
              </div>
            </>,
            status(outcome(d)),
          )}
        </>
      );
    }
    const list =
      filter === "REVIEW"
        ? unresolved
        : history.filter((j) =>
            match(label(j.deviceId), checks[j.kind], j.status, outcome(j)),
          );
    return (
      <>
        {heading(
          "Diagnostics",
          "Queue checks, review results and compare runs.",
          <>
            <button
              onClick={() => show("Compare runs")}
              disabled={!devices.length}
            >
              <ArrowLeftRight />
              Compare
            </button>
            {button}
          </>,
        )}
        {panel(
          "Run history",
          <>
            {jobList(list)}
            {filter !== "REVIEW" && pager}
          </>,
          <div className="actions">
            <button onClick={() => filterBy(filter ? "" : "REVIEW")}>
              {filter ? "All runs" : "Needs review"}
            </button>
            {!filter && find}
          </div>,
        )}
      </>
    );
  }

  function repairsPage() {
    if (!repair)
      return (
        <>
          {heading(
            "Repairs",
            "Track each case from intake through validation.",
            <button
              className="primary"
              onClick={() =>
                devices.length ? show("New repair") : show("Add device")
              }
            >
              <Plus />
              New repair
            </button>,
          )}
          {panel(
            "Case log",
            caseList(
              repairs.filter((c) =>
                match(c.id, c.issue, c.stage, label(c.deviceId)),
              ),
            ),
            find,
          )}
        </>
      );
    const c = repair;
    const fresh = (page === 0 ? history : jobs).filter(
      (j) =>
        j.repairId === id &&
        c.validationAt &&
        Date.parse(j.created) >= Date.parse(c.validationAt),
    );
    const missing = blockers(c.required, fresh);
    return (
      <>
        {heading(
          label(c.deviceId),
          "Repair #" + short(c.id) + " · Opened " + date(c.created),
          <>
            <button onClick={() => show("Service report")}>
              <Printer />
              Report
            </button>
            {active(c) && button}
          </>,
        )}
        {panel(
          "Reported issue",
          <div className="pad">
            <p>{c.issue}</p>
            <small>
              Required for closure ·{" "}
              {c.required.map((k) => checks[k]).join(", ")}
            </small>
          </div>,
          status(c.stage),
        )}
        {c.stage === "VALIDATION" &&
          panel(
            "Post-repair checks",
            <div className="pad">
              {c.required.map((k) => (
                <div className="row" key={k}>
                  {checks[k]}
                  {missing.includes(k) ? (
                    <button onClick={() => run(c.deviceId, k)}>
                      Run check
                    </button>
                  ) : (
                    status("PASS")
                  )}
                </div>
              ))}
            </div>,
          )}
        {active(c) &&
          panel(
            "Update case",
            <form
              className="pad"
              onSubmit={submit((d) =>
                act("repairs/" + id, {
                  note: d.note,
                  version: c.version,
                  target: d.stage || undefined,
                }),
              )}
              key={c.version}
            >
              <label>
                Finding or action
                <textarea
                  required
                  maxLength={600}
                  name="note"
                  placeholder="Document work performed or explain a change of stage."
                />
              </label>
              <div className="actions">
                <select name="stage" aria-label="Next stage">
                  <option value="">Keep current stage</option>
                  {transitions[c.stage].map((s) => (
                    <option key={s} value={s}>
                      Move to {title(s)}
                    </option>
                  ))}
                </select>
                <button className="primary" disabled={busy}>
                  Save update
                </button>
                {c.stage === "REPAIR" && (
                  <button type="button" onClick={() => show("Install part")}>
                    Install part
                  </button>
                )}
              </div>
            </form>,
          )}
        {panel(
          "Activity",
          <div className="timeline">
            {c.events.map((e, i) => (
              <div key={i}>
                <span>{e.detail}</span>
                <small>
                  {e.actor} · {date(e.created)}
                </small>
              </div>
            ))}
          </div>,
        )}
        {panel(
          "Case diagnostics",
          <>
            {jobList(history.filter((j) => j.repairId === id))}
            {pager}
          </>,
          <button onClick={() => show("Compare runs")}>
            <ArrowLeftRight />
            Compare
          </button>,
        )}
      </>
    );
  }
  function inventory() {
    const list = parts.filter((p) => match(p.sku, p.label));
    return part ? (
      <>
        {heading(
          part.label,
          part.sku +
            " · " +
            part.stock +
            " on hand · $" +
            (part.cost / 100).toFixed(2) +
            " CAD each",
          role !== "TECH" && (
            <button className="primary" onClick={() => show("Restock")}>
              <Plus />
              Restock
            </button>
          ),
        )}
        {panel(
          "Latest stock movements",
          <div className="timeline">
            {part.movements.map((m, i) => (
              <div key={i}>
                {m.delta > 0 ? "+" : ""}
                {m.delta} · {m.detail}
                <small>
                  {m.actor} · {date(m.created)}
                </small>
              </div>
            ))}
          </div>,
        )}
      </>
    ) : (
      <>
        {heading(
          "Inventory",
          "Record installed parts from an active repair.",
          role !== "TECH" && (
            <button className="primary" onClick={() => show("Add part")}>
              <Plus />
              Add part
            </button>
          ),
        )}
        {panel(
          "Parts on hand",
          table(
            ["Part", "SKU", "Unit cost (CAD)", "In stock"],
            list.map((p) => [
              <b>{p.label}</b>,
              p.sku,
              "$" + (p.cost / 100).toFixed(2),
              p.stock,
            ]),
            list.map((p) => "Inventory/" + p.id),
          ),
          find,
        )}
      </>
    );
  }
  function settings() {
    return (
      <>
        {heading(
          "Settings",
          "Workspace access and diagnostic agent configuration.",
        )}
        {panel(
          "Account",
          <div className="pad">
            <p>
              {demo ? "Demo technician" : state!.name} · {title(role)}
            </p>
            <div className="actions">
              {role === "ADMIN" && (
                <button onClick={() => show("Add technician")}>
                  Add technician
                </button>
              )}
              {!demo && (
                <button onClick={() => show("Change password")}>
                  Change password
                </button>
              )}
            </div>
          </div>,
        )}
        {panel(
          "Windows agent",
          <div className="pad">
            {demo ? (
              <p>
                This isolated demo uses simulated hardware. Sign in as an
                administrator to connect a real PC.
              </p>
            ) : (
              <>
                <p>
                  Add a device, generate a pairing code, then start the agent on
                  the target PC.
                </p>
                <code>BenchOS-Agent.exe --server {location.origin} --pair</code>
                <p>
                  Keep the console open. Only approve load tests while present.
                  The agent sends system specifications and requested
                  measurements to this server.
                </p>
              </>
            )}
          </div>,
        )}
      </>
    );
  }
  const pages: Record<string, () => ReactNode> = {
    Overview: overview,
    Devices: devicesPage,
    Repairs: repairsPage,
    Inventory: inventory,
    Diagnostics: diagnostics,
    Settings: settings,
  };
  const choose = (
    <label>
      Device
      <select
        name="deviceId"
        value={chosen}
        onChange={(e) => pick(e.target.value)}
        required
      >
        {devices.map((d) => (
          <option key={d.id} value={d.id}>
            {d.label}
          </option>
        ))}
      </select>
    </label>
  );
  const save = (name: string) => (
    <button className="primary" disabled={busy}>
      {name}
      <ArrowRight />
    </button>
  );
  function dialog() {
    switch (modal) {
      case "Add device":
        return (
          <form
            onSubmit={submit((d) =>
              act("devices", d, (v) => go("Devices/" + v.id)),
            )}
          >
            <label>
              Device name
              <input
                required
                name="label"
                maxLength={80}
                placeholder="Studio workstation"
              />
            </label>
            <label>
              Model
              <input name="model" required maxLength={80} />
            </label>
            {save("Register device")}
          </form>
        );
      case "New repair":
        return (
          <form
            onSubmit={submit((d, f) =>
              act("repairs", { ...d, required: f.getAll("required") }, (v) =>
                go("Repairs/" + v.id),
              ),
            )}
          >
            {choose}
            <label>
              Reported issue
              <textarea name="issue" required maxLength={600} />
            </label>
            <p>
              Require fresh passes after entering validation. Choose at least
              one supported check.
            </p>
            {Object.entries(checks).map(([key, name]) => (
              <label className="tick" key={key}>
                <input
                  type="checkbox"
                  name="required"
                  value={key}
                  defaultChecked={key === "SMART"}
                />
                {name}
              </label>
            ))}
            {save("Open case")}
          </form>
        );
      case "Run diagnostic":
        return (
          <form
            onSubmit={submit((d) =>
              act(
                "jobs",
                {
                  ...d,
                  kind: test,
                  duration: Number(d.duration || 30),
                  repairId: d.repairId || null,
                },
                (v) => go("Diagnostics/" + v.id),
              ),
            )}
          >
            {choose}
            <label>
              Diagnostic
              <select
                aria-label="Diagnostic type"
                value={test}
                onChange={(e) => select(e.target.value as Kind)}
              >
                {options}
              </select>
            </label>
            {["CPU", "SENSORS", "GPU"].includes(test) && (
              <label>
                Duration
                <select name="duration" defaultValue={30}>
                  {[10, 30, 60].map((d) => (
                    <option key={d} value={d}>
                      {d} seconds
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Attach to
              <select name="repairId" key={chosen}>
                {desk(chosen) && (
                  <option value={desk(chosen)!.id}>
                    Case #{short(desk(chosen)!.id)} · {desk(chosen)!.issue}
                  </option>
                )}
                <option value="">Standalone test</option>
              </select>
            </label>
            <p>
              {demo
                ? "The demo worker uses simulated readings and accelerated timing."
                : "Only request checks on a device you control. CPU and memory workloads require approval at the local console."}
            </p>
            {save("Queue diagnostic")}
          </form>
        );
      case "Install part":
        return (
          <form
            onSubmit={submit((d) =>
              act("repairs/" + id, {
                ...d,
                version: repair!.version,
                quantity: Number(d.quantity),
              }),
            )}
          >
            <label>
              Part
              <select name="partId" required>
                {parts.map((p) => (
                  <option disabled={!p.stock} key={p.id} value={p.id}>
                    {p.label} · {p.stock} available
                  </option>
                ))}
              </select>
            </label>
            <label>
              Quantity
              <input
                type="number"
                min="1"
                defaultValue="1"
                name="quantity"
                required
              />
            </label>
            <label>
              Repair note
              <input name="note" required />
            </label>
            {save("Record installation")}
          </form>
        );
      case "Restock":
        return (
          <form
            onSubmit={submit((d) =>
              act("parts/" + id + "/restock", { quantity: Number(d.quantity) }),
            )}
          >
            <label>
              Additional units
              <input name="quantity" type="number" min="1" required />
            </label>
            {save("Restock")}
          </form>
        );
      case "Add part":
        return (
          <form
            onSubmit={submit((d) =>
              act("parts", {
                ...d,
                cost: Math.round(Number(d.cost) * 100),
                stock: Number(d.stock),
              }),
            )}
          >
            <label>
              Part name
              <input required name="label" />
            </label>
            <label>
              SKU
              <input required name="sku" />
            </label>
            <label>
              Unit cost (CAD)
              <input name="cost" required type="number" min="0" step=".01" />
            </label>
            <label>
              Starting stock
              <input required name="stock" type="number" min="0" />
            </label>
            {save("Save part")}
          </form>
        );
      case "Change password":
        return (
          <form onSubmit={submit((d) => act("password", d))}>
            <label>
              Current password
              <input name="oldPassword" type="password" required />
            </label>
            <label>
              New password
              <input
                name="newPassword"
                type="password"
                minLength={12}
                required
              />
            </label>
            {save("Change password")}
          </form>
        );
      case "Add technician":
        return (
          <form onSubmit={submit((d) => act("users", d))}>
            <label>
              Username
              <input required name="name" minLength={3} />
            </label>
            <label>
              Password
              <input name="password" type="password" required minLength={12} />
            </label>
            {save("Create account")}
          </form>
        );
      case "Pair agent":
        return (
          <>
            <p>
              Run this command on the target PC, then enter the code within five
              minutes.
            </p>
            <code>BenchOS-Agent.exe --server {location.origin} --pair</code>
            <h2>{code}</h2>
          </>
        );
      case "Revoke agent":
        return (
          <>
            <p>
              This disconnects the agent and cancels all pending jobs on{" "}
              {dev?.label}.
            </p>
            <button
              onClick={() =>
                act("devices/" + id + "/access", { action: "revoke" })
              }
            >
              Confirm revocation
            </button>
          </>
        );
      case "Compare runs":
        return (
          <>
            {choose}
            <Comparison key={chosen} device={chosen} />
          </>
        );
      case "Service report":
        return (
          repair && (
            <Report
              repair={repair}
              device={label(repair.deviceId)}
              demo={demo}
            />
          )
        );
    }
  }
  return (
    <div className="layout">
      <aside className={menu ? "open" : ""}>
        <Brand />
        <div className="eyebrow">WORKSPACE</div>
        {nav.map(([s, Icon]) => (
          <button
            key={s}
            className={tab === s ? "current" : ""}
            onClick={() => go(s)}
          >
            <Icon />
            {s}
            {s === "Repairs" && <em>{repairs.filter(active).length}</em>}
          </button>
        ))}
        <div className="push" />
        <div className="context">
          <Server />
          <div>
            {demo ? "Demo workspace" : "Local workspace"}
            <small>{demo ? "Simulated hardware" : "Native agents"}</small>
          </div>
        </div>
        <button
          onClick={() =>
            act("logout", {}, () => {
              set(null);
              store([]);
              graph(undefined);
              inspect(undefined);
              go("Overview");
            })
          }
        >
          <LogOut />
          Sign out
        </button>
      </aside>
      <div className="workspace">
        <div className="bar">
          <button
            aria-label="Menu"
            className="mobile"
            onClick={() => showMenu(!menu)}
          >
            <Menu />
          </button>
          <Layers />
          Workspace <ChevronRight />
          <button onClick={() => go(tab)}>{tab}</button>
          {id && <span className="mono">/ {short(id)}</span>}
          <div className="push" />
          {demo && (
            <span className="demo">
              <FlaskConical />
              Demo mode
            </span>
          )}
          <div className="avatar">
            {demo ? "DT" : state.name.slice(0, 2).toUpperCase()}
          </div>
        </div>
        <main>{(pages[tab] || overview)()}</main>
      </div>
      {modal && (
        <div
          className="shade"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) open("");
          }}
        >
          <section
            className={"modal " + (modal === "Service report" ? "report" : "")}
            role="dialog"
            aria-label={modal}
          >
            <div className="row">
              <h2>{modal}</h2>
              <button aria-label="Close" onClick={() => open("")}>
                <X />
              </button>
            </div>
            {dialog()}
          </section>
        </div>
      )}
      {alert}
      {notice && !error && <div className="notice">{notice}</div>}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
