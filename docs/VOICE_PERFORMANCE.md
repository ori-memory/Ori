# Ori Voice performance

The workspace lazy-loads the panel. The browser downloads no models. Cloud fallback records on explicit request and uses a bounded 16 kHz PCM buffer. Experimental barge-in samples a short analyzer frame locally and releases its microphone before recognition. The panel bounds display history, provider history, input size, playback length, and continuous turns.

The routing evaluation measures deterministic parser latency with `performance.now()` and classifies routes that avoid an LLM. Those synthetic measurements exclude rendering, ASR, server round trips, Groq and TTS. In-panel session activity reports completed routing, direct operations, and AI attempts. It does not estimate billable provider requests, because the provider may retry a failed connection.

The original English corpus stayed at 73/73 routes, 55/55 selected tools or controls, and 68 nonempty requests that avoided reasoning. The historical mean/P95 were 0.55/3.68 ms. The fresh archived baseline measured 0.033/0.094 ms, and the follow-up measured 0.031/0.091 ms. Test ordering and warm-up were uncontrolled for cross-run comparisons. The 120-prompt multilingual corpus measured 0.117 ms mean, 0.044 ms median and 0.448 ms P95, with 114 routes avoiding reasoning. These fixtures overlap in intent and describe authored sample behavior.

## Chromium benchmark

Windows 11 host with eight logical CPUs and 15.8 GiB RAM, headless Chromium 151.0.7922.34, production web build, loopback API and native PostgreSQL. CPU throttling affects the browser and the slow-network profile uses 400 ms latency with 50/30 KB/s download/upload. Browser timings cover the Playwright click through the first visible usable result, including automation and rendering.

| Profile | Panel mean / median / P95 (ms) | Workspace response mean / median / P95 (ms) |
| --- | --- | --- |
| Normal, five warm opens and reads | 113.18 / 108.57 / 138.54 | 116.57 / 107.82 / 157.21 |
| 4× CPU, five warm opens and reads | 270.82 / 263.17 / 330.31 | 263.25 / 276.21 / 305.53 |
| 6× CPU, five warm opens and reads | 636.05 / 677.91 / 961.10 | 1,274.89 / 1,326.87 / 2,116.36 |
| Slow network, five warm opens and reads | 947.67 / 958.74 / 971.68 | 584.21 / 598.07 / 621.98 |
| 30 consecutive workspace turns | — | 127.18 / 122.21 / 194.56 |

Cold panel startup was 1,282.82 ms once. The offline failure appeared after 187.73 ms, and a new request succeeded after 95.45 ms once network access was restored. The transcript remained at 30 lines. JavaScript heap after forced collection moved from 4,080,444 to 4,911,188 bytes, an increase of 830,744 bytes. Chromium reported 2,464.84 ms of cumulative main-thread task time for the 30-turn interval and 201,897 bytes of observed Next JavaScript transfer for the page. These are short-run measurements. They cannot establish long-session stability, peak audio memory, or physical 4 GB device behavior.

The minified lazy panel chunk containing `Type a voice message` grew from 32,712 to 48,441 bytes, or from 11,738 to 17,004 bytes with Node gzip. This measures that chunk alone. To repeat, locate it with `rg -l --fixed-strings 'Type a voice message' apps/web/.next/static/chunks` after an enabled production build, then measure file and gzip sizes.

## Development speech fixture

Chromium ran five synthetic recognition and playback turns. The fixture schedules a recognition result after 25 ms, scripts the SSE body, and schedules the synthesis start callback after 15 ms. The resulting values include browser scheduling and app processing. They do not measure an acoustic signal or a live model.

| Stage | Mean / median / P95 (ms) |
| --- | --- |
| Simulated speech end to transcript | 26.8 / 27 / 28 |
| Intent routing | 4 / 1 / 17 |
| App response processing | 45.6 / 39 / 75 |
| Scripted first AI delta | 40.8 / 38 / 57 |
| Simulated playback startup | 22.8 / 21 / 28 |
| Total through simulated playback completion | 111.6 / 108 / 148 |

The test observed six hands-free turns before capture stopped. One manual interruption took 109 ms from the automation's clock sample to the synthesis cancellation callback. That single observation includes automation overhead.

The server caps external requests at 4 per user per minute, 30 per user per day, 8 per process per minute and 90 per process per day, separately for transcription and reasoning. A 429 applies the provider's retry delay without an automatic replay. JSON calls allow two connection attempts in the 15-second total bound. SSE replies use one connection and never replay partial output. Three upstream availability failures open a temporary circuit.

Physical microphone timing, speech recognition accuracy, first live token, audible playback quality, and auto-interruption reliability still require actual-device and authorized-provider testing. The 6× simulation cannot establish physical device support.

## Stabilization measurements

The production Chromium replay used the same five-sample profiles and 30-turn sustained workload on loopback. These runs are host samples. Their differences include scheduling and background load.

| Profile | Panel mean / median / P95 (ms) | Workspace response mean / median / P95 (ms) |
| --- | --- | --- |
| Normal | 66.63 / 67.71 / 73.96 | 104.43 / 103.31 / 112.43 |
| 4× CPU | 358.23 / 317.64 / 468.15 | 486.58 / 332.41 / 1,007.09 |
| 6× CPU | 760.99 / 726.79 / 1,051.50 | 847.18 / 822.99 / 1,155.90 |
| Slow network | 920.54 / 916.62 / 956.86 | 732.46 / 535.30 / 1,080.91 |
| 30 consecutive normal workspace turns | — | 102.65 / 103.59 / 122.99 |

The cold panel opened in 654.90 ms. The offline failure appeared after 114.16 ms and recovery took 130.96 ms after reconnecting. The log stayed at 30 lines and post-collection JavaScript heap increased by 914,144 bytes. The latest 120-case text evaluation measured 0.050 ms mean and 0.131 ms P95 for parser routing.

Development diagnostics record the speech-end and transcript callbacks, routing completion, client request start and settled time for each operation, first visible AI delta, playback start callback and playback completion. Client spans include auth-header preparation, transport and response parsing. The synthesis callback approximates browser startup. First audible output requires physical measurement.

The development fixture recorded five turns with injected recognition and synthesis callbacks and a scripted streamed reply. Its 53.6-second run also verified the six-turn hands-free cap and observed 60.3 ms from an automation clock sample to the synthetic manual cancellation callback.

| Simulated stage | Mean / median / P95 (ms) |
| --- | --- |
| Speech end to transcript | 31.6 / 30 / 36 |
| Intent routing | 4 / 0 / 18 |
| Scripted backend span | 29.4 / 30 / 35 |
| First scripted AI delta | 28.8 / 29 / 35 |
| Synthesis startup callback | 30.6 / 20 / 70 |
| Speech end to playback completion | 111 / 101 / 162 |

The fixture rounds individual diagnostic timings to milliseconds. A zero median for routing is below that display precision.

## Live provider and browser follow-up

| Measured stage | Observation |
| --- | --- |
| Final live interview retest | 1,159 ms to first visible delta, 1,264 ms to completion, 30,488 received SSE bytes |
| Native browser live chat | 653 ms to first visible delta, 809 ms from request start to settlement |
| Native browser with fake microphone and live Groq STT | 876 ms from recording stop to transcript, 6 ms routing, 99 ms authorized workspace read, 1,039 ms from recording stop to simulated playback completion |
| Scripted utterance playback | 17.2 ms mean startup callback, 19 ms P95, five samples |
| Scripted manual interruption | 41.6 ms from the automation timing sample to the synthetic cancellation callback |
| Thirty consecutive Chromium workspace turns | 80.22 ms mean, 76.94 ms median, 103.87 ms P95 |
| 6× CPU workspace response | 296.87 ms mean, 344.37 ms median, 366.54 ms P95 |

The latest text routing fixture averaged 0.020 ms with a 0.050 ms P95. The 30-turn Chromium run retained 30 transcript lines and showed 959,260 bytes of post-collection heap growth. It does not meet a literal zero-growth target. Longer-session memory stability and physical first audible output remain open. Provider first-visible-delta timings exclude hidden internal tokens. A synthetic playback callback supplies no audible latency measurement.
