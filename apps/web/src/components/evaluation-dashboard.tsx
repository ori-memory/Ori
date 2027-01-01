"use client";

import { useEffect, useMemo, useState } from "react";
import {
  downloadEvaluation,
  getEvaluationDataset,
  getEvaluationRun,
  listEvaluationRuns,
  runEvaluation,
  type EvaluationDatasetSummary,
  type EvaluationReport,
  type EvaluationRunSummary,
} from "@/lib/api";
import styles from "./evaluation-dashboard.module.css";

const metricLabels: Record<string, string> = {
  intent_recognition: "Intent recognition",
  tool_selection: "Tool selection",
  parameter_extraction: "Parameter extraction",
  permission_enforcement: "Permission enforcement",
  confirmation_requirement: "Confirmation requirement",
  execution_success: "Execution success",
  result_verification: "Result verification",
  failure_recovery: "Failure recovery",
  cancellation_behavior: "Cancellation behavior",
  end_to_end_completion: "End-to-end completion",
  multi_step_completion: "Multi-step completion",
  final_response_quality: "Final response rubric",
};

function message(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "The evaluation request failed.";
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function EvaluationDashboard() {
  const [dataset, setDataset] = useState<EvaluationDatasetSummary | null>(null);
  const [runs, setRuns] = useState<EvaluationRunSummary[]>([]);
  const [report, setReport] = useState<EvaluationReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [datasetSummary, history] = await Promise.all([
          getEvaluationDataset(),
          listEvaluationRuns(),
        ]);
        if (!active) return;
        setDataset(datasetSummary);
        setRuns(history);
        if (history[0]) setReport(await getEvaluationRun(history[0].id));
      } catch (loadError) {
        if (active) setError(message(loadError));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const filteredResults = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return (report?.results ?? []).filter((result) => {
      const matchesCategory =
        category === "all" || result.category === category;
      const matchesSearch =
        !query ||
        result.case_id.toLocaleLowerCase().includes(query) ||
        result.request.toLocaleLowerCase().includes(query) ||
        result.actual.intent.toLocaleLowerCase().includes(query) ||
        JSON.stringify(result.expected).toLocaleLowerCase().includes(query) ||
        JSON.stringify(result.actual).toLocaleLowerCase().includes(query);
      return matchesCategory && matchesSearch;
    });
  }, [category, report, search]);

  async function handleRun() {
    setRunning(true);
    setError(null);
    try {
      const created = await runEvaluation();
      const [updatedRuns, updatedReport] = await Promise.all([
        listEvaluationRuns(),
        getEvaluationRun(created.id),
      ]);
      setRuns(updatedRuns);
      setReport(updatedReport);
      setCategory("all");
      setSearch("");
    } catch (runError) {
      setError(message(runError));
    } finally {
      setRunning(false);
    }
  }

  async function handleExport(format: "json" | "csv") {
    if (!report?.run_id) return;
    try {
      const blob = await downloadEvaluation(report.run_id, format);
      downloadBlob(blob, `evaluation-${report.run_id}.${format}`);
    } catch (exportError) {
      setError(message(exportError));
    }
  }

  async function selectRun(run: EvaluationRunSummary) {
    setError(null);
    try {
      setReport(await getEvaluationRun(run.id));
    } catch (loadError) {
      setError(message(loadError));
    }
  }

  return (
    <section
      className={styles.dashboard}
      aria-label="Agent evaluation dashboard"
    >
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Quality and reliability</p>
          <h2>Agent evaluations</h2>
          <p>
            Measure routing and safe execution against a versioned synthetic
            corpus. Simulation runs use isolated mock tools.
          </p>
        </div>
        <button
          className={styles.runButton}
          type="button"
          onClick={() => void handleRun()}
          disabled={running || loading || !dataset}
        >
          {running ? "Evaluating…" : "Run safe simulation"}
        </button>
      </header>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p className={styles.status} role="status">
          Loading evaluation data…
        </p>
      ) : !dataset ? (
        <p className={styles.error} role="alert">
          The evaluation dataset is unavailable.
        </p>
      ) : !report ? (
        <section className={styles.empty} aria-label="No evaluation runs">
          <h3>No evaluation runs yet</h3>
          <p>
            The corpus contains {dataset.total_cases} cases across{" "}
            {Object.keys(dataset.categories).length} categories. Run the
            deterministic simulation to create the first measured report.
          </p>
        </section>
      ) : (
        <>
          <div className={styles.runMeta}>
            <span>Run {report.run_id}</span>
            <span>
              {report.mode} · dataset {report.dataset_version}
            </span>
            {report.model_id && <span>Adapter: {report.model_id}</span>}
            <span>
              Execution:{" "}
              {report.execution_backend ??
                (report.mode === "offline" ? "recorded" : "safe_mock")}
            </span>
            {report.mode === "real_agent" && (
              <span>
                Engine responses and proposals only; execution is unobserved.
              </span>
            )}
            <span>
              {report.timestamp
                ? new Date(report.timestamp).toLocaleString()
                : "Timestamp unavailable"}
            </span>
          </div>
          <section className={styles.overview} aria-label="Evaluation summary">
            <article className={styles.totalCard}>
              <span>Total cases</span>
              <strong>{report.summary.total_cases}</strong>
              <small>
                {report.summary.passed_cases} passed ·{" "}
                {report.summary.failed_cases} failed
              </small>
            </article>
            {Object.entries(report.summary.metrics).map(([name, metric]) => (
              <article className={styles.metricCard} key={name}>
                <span>{metricLabels[name] ?? name}</span>
                <strong>
                  {metric.evaluated
                    ? `${(metric.score * 100).toFixed(1)}%`
                    : "—"}
                </strong>
                <small>
                  {metric.passed}/{metric.evaluated} evaluated
                </small>
              </article>
            ))}
            <article className={styles.metricCard}>
              <span>Average execution latency</span>
              <strong>
                {report.summary.latency_evaluated
                  ? `${report.summary.average_latency_ms.toFixed(2)} ms`
                  : "—"}
              </strong>
              <small>{report.summary.latency_evaluated} cases timed</small>
            </article>
          </section>
          <section
            className={styles.categorySummary}
            aria-label="Failure categories"
          >
            <h3>Category results</h3>
            <div>
              {Object.entries(report.summary.categories).map(
                ([name, summary]) => (
                  <span key={name}>
                    <strong>{name}</strong> · {summary.passed}/{summary.total}{" "}
                    passed
                    {summary.failed > 0 && ` · ${summary.failed} failed`}
                  </span>
                ),
              )}
            </div>
          </section>

          {report.regression && (
            <section
              className={styles.regression}
              aria-label="Regression comparison"
            >
              <h3>Regression comparison</h3>
              <p>
                Compared with run {report.regression.baseline_run_id}:{" "}
                {report.regression.current_passed_cases} passed vs.{" "}
                {report.regression.baseline_passed_cases} previously.
              </p>
              {report.regression.case_regressions.length ? (
                <ul>
                  {report.regression.case_regressions.map((item) => (
                    <li key={item.case_id}>
                      {item.case_id}
                      {item.previously_passing ? " (was passing)" : ""}:{" "}
                      {item.lost_dimensions.join(", ")}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No previously passing cases regressed.</p>
              )}
              {report.regression.latency_increased && (
                <p role="status">
                  Average latency increased by more than the configured 20%
                  tolerance.
                </p>
              )}
            </section>
          )}

          <div className={styles.contentGrid}>
            <section
              className={styles.results}
              aria-label="Detailed test results"
            >
              <div className={styles.resultHeader}>
                <h3>Test results</h3>
                <div className={styles.filters}>
                  <label>
                    Category
                    <select
                      value={category}
                      onChange={(event) => setCategory(event.target.value)}
                    >
                      <option value="all">All categories</option>
                      {Object.keys(report.summary.categories).map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Search cases
                    <input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="ID, intent, or tool"
                    />
                  </label>
                </div>
              </div>
              {filteredResults.length ? (
                <div className={styles.caseList}>
                  {filteredResults.map((result) => (
                    <details className={styles.case} key={result.case_id}>
                      <summary data-passed={result.passed}>
                        <span>{result.passed ? "PASS" : "FAIL"}</span>
                        <strong>{result.case_id}</strong>
                        <span>{result.category}</span>
                        <span>{result.latency_ms.toFixed(2)} ms</span>
                      </summary>
                      <div className={styles.caseBody}>
                        <p className={styles.requestLabel}>User request</p>
                        <p className={styles.request}>{result.request}</p>
                        <div className={styles.expectedActual}>
                          <div>
                            <h4>Expected</h4>
                            <pre>
                              {JSON.stringify(result.expected, null, 2)}
                            </pre>
                          </div>
                          <div>
                            <h4>Actual</h4>
                            <pre>{JSON.stringify(result.actual, null, 2)}</pre>
                          </div>
                        </div>
                        <h4>Tool-call inspection</h4>
                        <pre>
                          {JSON.stringify(
                            {
                              selectedTool: result.actual.tool,
                              parameters: result.actual.parameters,
                              expectedSequence: result.expected.tool_sequence,
                              actualSequence: result.actual.tool_calls,
                              executionTrace: result.actual.execution_trace,
                              permission: result.actual.permission,
                              confirmationRequired:
                                result.actual.confirmation_required,
                              executed: result.actual.execution_succeeded,
                              result: result.actual.result,
                            },
                            null,
                            2,
                          )}
                        </pre>
                        {result.failure_reasons.length > 0 && (
                          <ul className={styles.failureList}>
                            {result.failure_reasons.map((reason) => (
                              <li key={reason}>{reason}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </details>
                  ))}
                </div>
              ) : (
                <p className={styles.empty}>No cases match these filters.</p>
              )}
            </section>
            <aside
              className={styles.history}
              aria-label="Historical evaluation runs"
            >
              <h3>Evaluation runs</h3>
              {runs.map((run) => (
                <button
                  type="button"
                  className={styles.historyItem}
                  key={run.id}
                  aria-current={report.run_id === run.id ? "true" : undefined}
                  onClick={() => void selectRun(run)}
                >
                  <strong>{new Date(run.created_at).toLocaleString()}</strong>
                  <span>
                    {run.summary.passed_cases}/{run.summary.total_cases} passed
                    · {run.mode}
                  </span>
                </button>
              ))}
              <div className={styles.exports}>
                <button type="button" onClick={() => void handleExport("json")}>
                  Export JSON
                </button>
                <button type="button" onClick={() => void handleExport("csv")}>
                  Export CSV
                </button>
              </div>
            </aside>
          </div>
        </>
      )}
    </section>
  );
}
