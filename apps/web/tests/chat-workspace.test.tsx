import { render, screen } from "@testing-library/react";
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
});
