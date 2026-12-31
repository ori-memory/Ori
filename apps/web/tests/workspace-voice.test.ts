import { afterEach, expect, it, vi } from "vitest";
import { voiceApi } from "@/lib/voice/api";
import { translateCommand } from "@/lib/voice/locale";
import {
  describeWorkspaceCapability,
  parseWorkspaceCommand,
} from "@/lib/voice/workspace-capabilities";
import {
  buildWorkspacePlan,
  executeWorkspacePlan,
} from "@/lib/voice/workspace-plan";

afterEach(() => vi.restoreAllMocks());

it("translates mixed-language commands before validating their local capability", () => {
  const translation = translateCommand("Second task complete cheyyi");
  expect(translation?.language).toBe("te-IN");
  expect(parseWorkspaceCommand(translation?.text ?? "")).toMatchObject({
    id: "record",
    number: 2,
    action: "complete",
    collection: "task",
  });
  expect(describeWorkspaceCapability("conversation.attach").status).toBe(
    "BROWSER_RESTRICTED",
  );
  expect(describeWorkspaceCapability("session.identity").status).toBe(
    "SECURITY_RESTRICTED",
  );
});

it("keeps inline note text opaque to the multi-step planner", () => {
  expect(
    buildWorkspacePlan(
      "Create a note with content keep this, then create a task called unintended",
      new Date(2030, 1, 1),
    ),
  ).toBeUndefined();
});

it("repairs the reported Telugu task question only in speech and leaves record content literal", () => {
  const expected = { text: "show my pending tasks", language: "te-IN" };
  expect(translateCommand("Na pending tasks enti")).toEqual(expected);
  expect(translateCommand("na pending tasks entry", true)).toEqual({
    ...expected,
    correction: "na pending tasks enti",
  });
  expect(translateCommand("naa open tasks entry?", true)).toEqual({
    ...expected,
    correction: "naa open tasks enti",
  });
  expect(translateCommand("na pending tasks entry")).toBeUndefined();
  expect(
    translateCommand("Create a note called Na pending tasks entry", true),
  ).toBeUndefined();
});

it("resumes a stopped plan using the same receipt and skips completed writes", async () => {
  const plan = buildWorkspacePlan(
    "Create a task called Read papers, then create a goal called Finish the review, then open goals",
    new Date(2030, 1, 1),
  );
  if (!plan || "error" in plan) throw new Error("Expected a valid plan");
  const preview = vi
    .spyOn(voiceApi, "preview")
    .mockResolvedValueOnce({
      id: "task-receipt",
      title: "Read papers",
      kind: "task",
      expires_at: "",
    })
    .mockResolvedValueOnce({
      id: "goal-receipt",
      title: "Finish the review",
      kind: "goal",
      expires_at: "",
    });
  const confirm = vi
    .spyOn(voiceApi, "confirm")
    .mockResolvedValueOnce({
      id: "task-receipt",
      kind: "task",
      record_id: "task",
    })
    .mockRejectedValueOnce(new Error("Network interrupted"))
    .mockResolvedValueOnce({
      id: "goal-receipt",
      kind: "goal",
      record_id: "goal",
    });
  const navigate = vi.fn();
  const refresh = vi.fn();
  const signal = new AbortController().signal;
  const partial = await executeWorkspacePlan(plan, navigate, refresh, signal);
  expect(partial).toMatchObject({
    finished: false,
    result: expect.stringContaining("1 of 3 steps completed"),
  });
  expect(navigate).not.toHaveBeenCalled();

  expect(
    (await executeWorkspacePlan(plan, navigate, refresh, signal)).finished,
  ).toBe(true);
  expect(preview).toHaveBeenCalledTimes(2);
  expect(confirm.mock.calls.map(([id]) => id)).toEqual([
    "task-receipt",
    "goal-receipt",
    "goal-receipt",
  ]);
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(navigate).toHaveBeenCalledExactlyOnceWith("goals");
});
