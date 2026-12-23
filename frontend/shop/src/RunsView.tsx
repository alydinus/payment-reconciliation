import { useState } from "react";
import type { Request, Run, RunList } from "./api";
import { entryRow } from "./AccountView";
import { Feedback, Reference, Table, Timestamp, useSay } from "./components";
import { codeLabel } from "./format";
import { useLang } from "./lang";

/** RunsView shows a discrepancy reason raw when it has no translation, as 001 did. */
const raw = (value?: string) => value ?? "";

function RunDetails({ run }: { run: Run }) {
  const { lang, t } = useLang();
  return (
    <article className={"run run-" + run.status}>
      <h3>{codeLabel(t, run.status) + " · " + run.id}</h3>
      <p className="run-time">{t.runs.startedAt} <Timestamp value={run.startedAt} />{run.finishedAt && <> · {t.runs.finishedAt} <Timestamp value={run.finishedAt} /></>}</p>
      <p className="run-counts">{t.runs.counts(run.scanned, run.recovered.length, run.duplicates)}</p>
      {run.error && <p className="run-error">{codeLabel(t, run.error)}</p>}
      {run.recovered.length > 0 && (
        <Table headings={t.headings.recovered}
          rows={run.recovered.map((item) => {
            const { key, cells } = entryRow(item, t, lang);
            return { key, cells: [...cells, <Reference id={item.paymentId} />] };
          })} />
      )}
      {run.discrepancies.map((issue) => (
        <p key={issue.id} className="run-issue">{[codeLabel(t, issue.reason, raw), issue.shopRef || issue.paymentId, issue.createdAt].filter(Boolean).join(" · ")}</p>
      ))}
    </article>
  );
}

interface Props { history?: RunList; request: Request; refresh: () => Promise<void> }

export function RunsView({ history, request, refresh }: Props) {
  const { t } = useLang();
  const [feedback, setFeedback] = useSay();
  const [starting, setStarting] = useState(false);
  const runs = history?.runs;
  const hidden = history ? history.totalRuns - history.runs.length : 0;

  async function reconcile() {
    setStarting(true);
    try {
      const { ok, data } = await request<{ id: string }>("/api/reconciliations", {});
      setFeedback(ok
        ? (t) => t.runs.started(data.id ?? "")
        : (t) => codeLabel(t, data.error) + (data.id ? " · " + data.id : ""));
      await refresh();
    } catch {
      setFeedback((t) => t.runs.startUnconfirmed);
    } finally {
      setStarting(false);
    }
  }

  return (
    <>
      <div className="office-intro">
        <h1 className="section-title">{t.runs.title}</h1>
        <p>{t.runs.intro}</p>
      </div>
      <section className="panel">
        <h2>{t.runs.rejectedTitle}</h2>
        <Table id="notification-issues" headings={t.headings.notificationIssues}
          rows={history?.notificationIssues.map((item) => ({
            key: item.id,
            cells: [codeLabel(t, item.reason), <Reference id={item.shopRef} />, <Reference id={item.paymentId} />, <Timestamp value={item.createdAt} />],
          }))} />
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>{t.runs.runsTitle}</h2>
          <button id="reconcile" disabled={starting} onClick={reconcile}>{t.runs.start}</button>
        </div>
        <Feedback id="run-feedback" say={feedback} />
        <p id="runs-note">{history && hidden > 0 ? t.runs.note(history.runs.length, history.totalRuns) : ""}</p>
        <div id="runs">{runs && (runs.length ? runs.map((run) => <RunDetails key={run.id} run={run} />) : <p className="empty-note">{t.runs.none}</p>)}</div>
      </section>
    </>
  );
}
