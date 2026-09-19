import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatWorkspace } from "@/components/chat-workspace";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ChatWorkspace", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("creates the first conversation and renders a usable empty state", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/v1/documents")) {
        return jsonResponse([]);
      }
      if (url.includes("/v1/reminders")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/v1/conversations") && method === "GET") {
        return jsonResponse([]);
      }
      if (url.endsWith("/v1/conversations") && method === "POST") {
        return jsonResponse(
          {
            id: "00000000-0000-4000-8000-000000000001",
            title: "New conversation",
            created_at: "2026-08-02T00:00:00Z",
            updated_at: "2026-08-02T00:00:00Z",
          },
          201,
        );
      }
      if (url.includes("/v1/conversations/00000000-0000-4000-8000-000000000001")) {
        return jsonResponse({
          id: "00000000-0000-4000-8000-000000000001",
          title: "New conversation",
          created_at: "2026-08-02T00:00:00Z",
          updated_at: "2026-08-02T00:00:00Z",
          messages: [],
        });
      }
      return jsonResponse({}, 404);
    });

    render(<ChatWorkspace />);

    expect(
      await screen.findByText(
        "No messages yet. Start with what is on your mind.",
      ),
    ).toBeVisible();
    expect(screen.getByLabelText("Message ORI")).toBeEnabled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("displays due reminder badge and alert banner when triggered reminders exist", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/documents")) return jsonResponse([]);
      if (url.includes("/v1/reminders")) {
        return jsonResponse([
          {
            id: "00000000-0000-4000-8000-000000000099",
            title: "Doctor appointment",
            status: "triggered",
            remind_at: "2026-09-19T10:00:00Z",
            triggered_at: "2026-09-19T10:00:00Z",
            dismissed_at: null,
            created_at: "2026-09-19T09:00:00Z",
            updated_at: "2026-09-19T10:00:00Z",
          },
        ]);
      }
      if (url.endsWith("/v1/conversations")) {
        return jsonResponse([
          {
            id: "00000000-0000-4000-8000-000000000001",
            title: "Test conversation",
            created_at: "2026-08-02T00:00:00Z",
            updated_at: "2026-08-02T00:00:00Z",
          },
        ]);
      }
      if (url.includes("/v1/conversations/00000000-0000-4000-8000-000000000001")) {
        return jsonResponse({
          id: "00000000-0000-4000-8000-000000000001",
          title: "Test conversation",
          created_at: "2026-08-02T00:00:00Z",
          updated_at: "2026-08-02T00:00:00Z",
          messages: [],
        });
      }
      return jsonResponse({}, 404);
    });

    render(<ChatWorkspace />);

    // 1. Verify nav tab has badge
    const badge = await screen.findByTestId("nav-reminders-due-badge");
    expect(badge).toHaveTextContent("1");

    // 2. Verify banner is rendered
    const banner = await screen.findByTestId("reminder-due-banner");
    expect(banner).toBeVisible();
    expect(banner).toHaveTextContent("Doctor appointment");

    // 3. Click View Reminders button and verify tab switches
    const viewBtn = screen.getByTestId("view-due-reminder-btn");
    fireEvent.click(viewBtn);

    expect(screen.getByTestId("nav-tab-reminders")).toHaveAttribute("aria-selected", "true");
  });

  it("renders citation badge and fetches actual chunk text instead of slicing assistant content", async () => {
    const docId = "00000000-0000-4000-8000-000000000010";
    const chunkId = "00000000-0000-4000-8000-000000000020";

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/documents")) {
        return jsonResponse([
          {
            id: docId,
            filename: "architecture_spec.txt",
            status: "ready",
            error_code: null,
            error_message: null,
            created_at: "2026-08-02T00:00:00Z",
            updated_at: "2026-08-02T00:00:00Z",
          },
        ]);
      }
      if (url.endsWith("/v1/conversations")) {
        return jsonResponse([
          {
            id: "00000000-0000-4000-8000-000000000001",
            title: "RAG Conversation",
            created_at: "2026-08-02T00:00:00Z",
            updated_at: "2026-08-02T00:00:00Z",
          },
        ]);
      }
      if (url.includes("/v1/conversations/")) {
        return jsonResponse({
          id: "00000000-0000-4000-8000-000000000001",
          title: "RAG Conversation",
          created_at: "2026-08-02T00:00:00Z",
          updated_at: "2026-08-02T00:00:00Z",
          messages: [
            {
              id: "00000000-0000-4000-8000-000000000030",
              role: "assistant",
              content: "ORI answer sentence that should not be sliced.",
              citations: [
                {
                  source_id: docId,
                  document_id: docId,
                  chunk_id: chunkId,
                  start: 0,
                  end: 10,
                },
              ],
            },
          ],
        });
      }
      if (url.includes(`/v1/documents/${docId}/chunks/${chunkId}`)) {
        return jsonResponse({
          id: chunkId,
          document_id: docId,
          text: "Actual raw document chunk content from the stored passage.",
          ordinal: 0,
        });
      }
      return jsonResponse({}, 404);
    });

    render(<ChatWorkspace />);

    // 1. Verify citation badge renders with document name
    const citationBadge = await screen.findByRole("button", {
      name: /📄 architecture_spec\.txt/i,
    });
    expect(citationBadge).toBeVisible();

    // 2. Click citation badge
    fireEvent.click(citationBadge);

    // 3. Verify chunk lookup API was called
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(`/v1/documents/${docId}/chunks/${chunkId}`),
      expect.anything(),
    );

    // 4. Verify actual chunk text is displayed in modal, NOT sliced assistant text
    expect(
      await screen.findByText(
        /"Actual raw document chunk content from the stored passage\."/i,
      ),
    ).toBeVisible();
    expect(
      screen.queryByText(/"ORI answer"/i),
    ).toBeNull();
  });

  it("handles missing or deleted source gracefully with 'Source unavailable'", async () => {
    const docId = "00000000-0000-4000-8000-000000000010";
    const chunkId = "00000000-0000-4000-8000-000000000020";

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/documents")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/v1/conversations")) {
        return jsonResponse([
          {
            id: "00000000-0000-4000-8000-000000000001",
            title: "Conversation",
            created_at: "2026-08-02T00:00:00Z",
            updated_at: "2026-08-02T00:00:00Z",
          },
        ]);
      }
      if (url.includes("/v1/conversations/")) {
        return jsonResponse({
          id: "00000000-0000-4000-8000-000000000001",
          title: "Conversation",
          created_at: "2026-08-02T00:00:00Z",
          updated_at: "2026-08-02T00:00:00Z",
          messages: [
            {
              id: "00000000-0000-4000-8000-000000000030",
              role: "assistant",
              content: "Answer with deleted chunk citation.",
              citations: [
                {
                  source_id: docId,
                  document_id: docId,
                  chunk_id: chunkId,
                },
              ],
            },
          ],
        });
      }
      if (url.includes(`/v1/documents/${docId}/chunks/${chunkId}`)) {
        return jsonResponse({ error: { code: "chunk_not_found", message: "Not found" } }, 404);
      }
      return jsonResponse({}, 404);
    });

    render(<ChatWorkspace />);

    const citationBadge = await screen.findByRole("button", {
      name: /📄 Source Document/i,
    });
    fireEvent.click(citationBadge);

    expect(await screen.findByText(/"Source unavailable"/i)).toBeVisible();
  });
});
