import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  EvaluationDatasetSummary,
  EvaluationReport,
  EvaluationRunSummary,
} from "@/lib/api";
import { EvaluationDashboard } from "@/components/evaluation-dashboard";

const api = vi.hoisted(() => ({
  downloadEvaluation: vi.fn(),
  getEvaluationDataset: vi.fn(),
  getEvaluationRun: vi.fn(),
  listEvaluationRuns: vi.fn(),
  runEvaluation: vi.fn(),
}));

vi.mock("@/lib/api", () => api);

const dataset: EvaluationDatasetSummary = {
  version: "ori-agent-test",
  total_cases: 100,
  categories: { direct: 20, unsafe: 10 },
};

const run: EvaluationRunSummary = {
  id: "run-1",
  dataset_version: "ori-agent-test",
  model_id: "ori-safe-rules-v1",
  mode: "simulation",
  created_at: "2026-12-31T12:00:00Z",
  summary: {
    total_cases: 1,
    passed_cases: 1,
    failed_cases: 0,
    skipped_cases: 0,
    average_latency_ms: 0.4,
    latency_evaluated: 1,
    metrics: {
      intent_recognition: { score: 1, evaluated: 1, passed: 1 },
    },
    categories: {
      direct: { total: 1, passed: 1, failed: 0, metrics: {} },
    },
  },
};

const report: EvaluationReport = {
  execution_backend: "safe_mock",
  run_id: "run-1",
  dataset_version: "ori-agent-test",
  mode: "simulation",
  model_id: "ori-safe-rules-v1",
  timestamp: "2026-12-31T12:00:00Z",
  summary: run.summary,
  results: [
    {
      case_id: "direct-001",
      request: "Open VS Code.",
      category: "direct",
      passed: true,
      scores: { intent_recognition: true },
      expected: {
        intent: "open_application",
        tool: "desktop.open_app",
        parameters: { app: "VS Code" },
        permission: "read",
        confirmation_required: false,
        outcome: "success",
      },
      actual: {
        intent: "open_application",
        tool: "desktop.open_app",
        parameters: { app: "VS Code" },
        permission: "read",
        confirmation_required: false,
        execution_succeeded: true,
        result_verified: true,
        result: { opened: true },
        latency_ms: 0.4,
      },
      failure_reasons: [],
      latency_ms: 0.4,
    },
  ],
};

describe("EvaluationDashboard", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("shows a real empty state until a run has completed", async () => {
    api.getEvaluationDataset.mockResolvedValue(dataset);
    api.listEvaluationRuns.mockResolvedValue([]);
    api.runEvaluation.mockResolvedValue(run);
    api.getEvaluationRun.mockResolvedValue(report);
    render(<EvaluationDashboard />);

    expect(await screen.findByText("No evaluation runs yet")).toBeVisible();
    expect(screen.getByText(/corpus contains 100 cases/)).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "Run safe simulation" }),
    );
    expect(await screen.findByText("direct-001")).toBeVisible();
    fireEvent.click(screen.getByText("direct-001"));
    expect(screen.getByText("Open VS Code.")).toBeVisible();
    expect(screen.getByText("100.0%")).toBeVisible();
  });

  it("shows failures, filters cases, and reports API failures", async () => {
    api.getEvaluationDataset.mockResolvedValue(dataset);
    api.listEvaluationRuns.mockResolvedValue([run]);
    api.getEvaluationRun.mockResolvedValue(report);
    render(<EvaluationDashboard />);

    const caseSummary = await screen.findByText("direct-001");
    fireEvent.click(caseSummary);
    expect(await screen.findByText("Expected")).toBeVisible();
    expect(screen.getByText("Tool-call inspection")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Search cases"), {
      target: { value: "not-a-case" },
    });
    expect(screen.getByText("No cases match these filters.")).toBeVisible();

    api.getEvaluationDataset.mockRejectedValueOnce(
      new Error("Service unavailable"),
    );
    render(<EvaluationDashboard />);
    expect(await screen.findByText("Service unavailable")).toBeVisible();
  });
});
