import { describe, expect, it } from "vitest";
import { initialStreamState, streamReducer } from "@/lib/chat-state";

describe("streamReducer", () => {
  it("assembles provider-independent deltas", () => {
    const sending = streamReducer(initialStreamState, { type: "send" });
    const first = streamReducer(sending, { type: "delta", text: "ORI " });
    const second = streamReducer(first, { type: "delta", text: "received" });

    expect(second).toEqual({
      phase: "streaming",
      text: "ORI received",
      error: null,
    });
    expect(streamReducer(second, { type: "complete" })).toEqual(
      initialStreamState,
    );
  });

  it("exposes a terminal failure without inventing a response", () => {
    expect(
      streamReducer(initialStreamState, {
        type: "fail",
        message: "The turn failed.",
      }),
    ).toEqual({ phase: "failed", text: "", error: "The turn failed." });
  });
});
