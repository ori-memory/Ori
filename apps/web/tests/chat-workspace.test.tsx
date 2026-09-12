import { render, screen, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatWorkspace } from "@/components/chat-workspace";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ChatWorkspace", () => {
  afterEach(() => vi.restoreAllMocks());

  it("creates the first conversation and renders a usable empty state", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            id: "00000000-0000-4000-8000-000000000001",
            title: "New conversation",
            created_at: "2026-08-02T00:00:00Z",
            updated_at: "2026-08-02T00:00:00Z",
          },
          201,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          id: "00000000-0000-4000-8000-000000000001",
          title: "New conversation",
          created_at: "2026-08-02T00:00:00Z",
          updated_at: "2026-08-02T00:00:00Z",
          messages: [],
        }),
      );

    render(<ChatWorkspace />);

    expect(
      await screen.findByText(
        "No messages yet. Start with what is on your mind.",
      ),
    ).toBeVisible();
    expect(screen.getByLabelText("Message ORI")).toBeEnabled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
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
