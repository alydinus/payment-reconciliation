import { useState } from "react";
import type { Request, Run, RunList } from "./api";
import { entryRow } from "./AccountView";
import { Feedback, Reference, Table, Timestamp } from "./components";
import { label } from "./format";

function RunDetails({ run }: { run: Run }) {
  return (
    <article className={"run run-" + run.status}>
      <h3>{label(run.status) + " · " + run.id}</h3>
      <p className="run-time">Started <Timestamp value={run.startedAt} />{run.finishedAt && <> · Finished <Timestamp value={run.finishedAt} /></>}</p>
      <p className="run-counts">{run.scanned + " scanned · " + run.recovered.length + " recovered · " + run.duplicates + " already processed"}</p>
      {run.error && <p className="run-error">{label(run.error)}</p>}
      {run.recovered.length > 0 && (
        <Table headings={["Entry ID", "Change", "Source", "Top-up ID", "Run ID", "Created", "Operator payment ID"]}
          rows={run.recovered.map((item) => {
            const { key, cells } = entryRow(item);
            return { key, cells: [...cells, <Reference id={item.paymentId} />] };
          })} />
      )}
      {run.discrepancies.map((issue) => (
        <p key={issue.id} className="run-issue">{[issue.reason, issue.shopRef || issue.paymentId, issue.createdAt].filter(Boolean).join(" · ")}</p>
      ))}
    </article>
  );
}

interface Props { history?: RunList; request: Request; refresh: () => Promise<void> }

export function RunsView({ history, request, refresh }: Props) {
  const [feedback, setFeedback] = useState("");
  const [starting, setStarting] = useState(false);
  const runs = history?.runs;
  const hidden = history ? history.totalRuns - history.runs.length : 0;

  async function reconcile() {
    setStarting(true);
    try {
      const { ok, data } = await request<{ id: string }>("/api/reconciliations", {});
      setFeedback(ok ? "Run started · " + data.id : label(data.error) + (data.id ? " · " + data.id : ""));
      await refresh();
    } catch {
      setFeedback("Could not confirm reconciliation started. Check the run history.");
    } finally {
      setStarting(false);
    }
  }

  return (
    <>
      <div className="office-intro">
        <h1 className="section-title">Reconciliation</h1>
        <p>Credits recovered from the payment operator, and notifications the shop refused.</p>
      </div>
      <section className="panel">
        <h2>Rejected notifications</h2>
        <Table id="notification-issues" headings={["Reason", "Top-up ID", "Operator payment ID", "Received"]}
          rows={history?.notificationIssues.map((item) => ({
            key: item.id,
            cells: [label(item.reason), <Reference id={item.shopRef} />, <Reference id={item.paymentId} />, <Timestamp value={item.createdAt} />],
          }))} />
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Reconciliation runs</h2>
          <button id="reconcile" disabled={starting} onClick={reconcile}>Start reconciliation</button>
        </div>
        <Feedback id="run-feedback">{feedback}</Feedback>
        <p id="runs-note">{hidden > 0 ? "Showing " + runs?.length + " of " + history?.totalRuns +
          " runs: the latest, plus recent ones that recovered credits or had problems." : ""}</p>
        <div id="runs">{runs && (runs.length ? runs.map((run) => <RunDetails key={run.id} run={run} />) : <p className="empty-note">No runs yet.</p>)}</div>
      </section>
    </>
  );
}
