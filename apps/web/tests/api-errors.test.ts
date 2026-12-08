import { afterEach, describe, expect, it, vi } from "vitest";
import { deleteConversation, listConversations } from "@/lib/api";

afterEach(() => vi.unstubAllGlobals());

describe("API client failures", () => {
  it.each([401, 403, 409, 422, 429, 500, 502, 503, 504])(
    "preserves HTTP %i when a gateway returns HTML",
    async (status) => {
      vi.stubGlobal(
        "fetch",
        async () => new Response("<html>gateway</html>", { status }),
      );
      await expect(listConversations()).rejects.toMatchObject({
        status,
        code: `http_${status}`,
      });
    },
  );

  it("preserves a validation message and API error code", async () => {
    const error = {
      code: "validation_error",
      message: "Invalid",
      details: { errors: [{ msg: "Value error, Enter a title" }] },
    };
    vi.stubGlobal("fetch", async () =>
      Response.json({ error }, { status: 422 }),
    );
    await expect(listConversations()).rejects.toMatchObject({
      status: 422,
      code: "validation_error",
      message: "Enter a title",
    });
  });

  it("distinguishes an empty success body from a successful deletion", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 200 }));
    await expect(listConversations()).rejects.toMatchObject({
      status: 200,
      code: "invalid_response",
    });
    vi.stubGlobal("fetch", async () => new Response(null, { status: 204 }));
    await expect(deleteConversation("conversation")).resolves.toBeUndefined();
  });

  it.each([
    [new TypeError("fetch failed"), "network_error"],
    [new DOMException("expired", "TimeoutError"), "request_timeout"],
  ])("normalizes transport failure", async (error, code) => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(error));
    await expect(listConversations()).rejects.toMatchObject({
      status: 0,
      code,
    });
  });
});
