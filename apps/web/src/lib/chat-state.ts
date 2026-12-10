export type StreamState = {
  phase: "idle" | "sending" | "streaming" | "reconnecting" | "failed";
  text: string;
  error: string | null;
};

export type StreamAction =
  | { type: "send" }
  | { type: "delta"; text: string }
  | { type: "reconnect" }
  | { type: "complete" }
  | { type: "fail"; message: string }
  | { type: "reset" };

export const initialStreamState: StreamState = {
  phase: "idle",
  text: "",
  error: null,
};

export function streamReducer(
  state: StreamState,
  action: StreamAction,
): StreamState {
  switch (action.type) {
    case "send":
      return { phase: "sending", text: "", error: null };
    case "delta":
      return {
        phase: "streaming",
        text: state.text + action.text,
        error: null,
      };
    case "reconnect":
      return { ...state, phase: "reconnecting" };
    case "complete":
      return initialStreamState;
    case "fail":
      return { phase: "failed", text: "", error: action.message };
    case "reset":
      return initialStreamState;
  }
}
