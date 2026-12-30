# Ori Voice performance

The workspace lazy-loads the panel. The browser downloads no models. The fallback samples only an explicitly requested recording, stops the microphone after each utterance, and uses a bounded 16 kHz PCM buffer. A real signal meter appears only when the fallback supplies an audio level. The panel bounds display history, provider history, input size, playback length, and continuous turns.

The routing evaluation measures deterministic parser latency with `performance.now()` and classifies routes that avoid an LLM. Those synthetic measurements exclude rendering, ASR, server round trips, Groq and TTS. In-panel session activity reports completed routing, direct operations, and AI attempts. It does not estimate billable provider requests, because the provider may retry a failed connection.

The recorded native run classified 73/73 authored requests and chose 55/55 expected tools or controls. It rejected all five unsupported action examples. There were 28 local/navigation cases, 18 direct reads, nine confirmation previews and four reasoning candidates. The harness counted 68 nonempty requests that avoided reasoning. Parser mean was 0.55 ms and nearest-rank P95 was 3.68 ms, measured under Vitest. These figures are specific to the fixture and host.

The server caps external requests at 4 per user per minute, 30 per user per day, 8 per process per minute and 90 per process per day, separately for transcription and reasoning. A 429 applies the provider's retry delay without an automatic replay. JSON calls allow two connection attempts in the 15-second total bound. SSE replies use one connection and never replay partial output. Three upstream availability failures open a temporary circuit.

Physical microphone latency, first live token and spoken-response timing, 4 GB device performance, and sustained browser memory across 30 physical turns require actual-device and authorized-provider testing. Browser simulation and routing benchmarks cannot establish these targets.
