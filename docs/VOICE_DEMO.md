# Ori Voice demo and interview notes

## Three-minute demo

1. **0:00–0:30.** Open Ori Voice from the workspace. Show the language and playback controls. Explain that the app can route text even if microphone access fails.
2. **0:30–1:15.** Say **Show my open tasks**, then **Open notes**. Show that these use workspace APIs. Try **Repeat that** and **Stop speaking**. Point to session activity.
3. **1:15–2:00.** Say or type **Create a task to prepare for my interview**, then **Tomorrow at 6 PM**. Read the preview. Say **Actually make it 8 PM**, then **Confirm**. Ask **What tasks do I have pending?**, then **Tell me about the second one** if at least two records are visible. Try **Repeat that** to replay its spoken summary.
4. **2:00–2:40.** Type **Kal subah 9 baje meeting ka reminder lagao**, inspect the date, and cancel the preview. Try **Ee week goals enti?** and **Show my goal progress** for direct workspace reads.
5. **2:40–3:00.** Switch to full screen and back, type a message, and end the session. If a free-plan provider is configured, ask a concise reasoning question and show how the assistant falls back when that provider is unavailable.

## Example commands

| Controls | Workspace and actions |
| --- | --- |
| Stop speaking | Open conversations |
| Repeat that | Open tasks |
| Go back | Open notes |
| Open settings | Open goals |
| Clear conversation | Open reminders |
| Close assistant | Open documents |
| Stop listening | Show my open tasks |
| Show available commands | List my active goals |
| Speak in Hindi | Show my upcoming reminders |
| Speak in Telugu | List my ready documents |
| Speak faster | Create a task called Review slides |
| Confirm action | Create a goal called Finish paper |
| Cancel action | Create a note called Review with content Update the draft |
| Mute microphone | Remind me to call the studio tomorrow at 6 pm |

## Interview questions

- **Why route deterministically first?** Local controls and structured workspace queries are faster, cheaper, and have an auditable outcome.
- **How can a user safely retry a confirmation?** The typed preview is owned by the user's identity, and its row is locked until the write and receipt commit together. A repeat returns that receipt.
- **How are prompt suggestions separated from write authority?** Provider output is text. A separate typed request and explicit backend confirmation create a record.
- **What happens when the microphone or provider is unavailable?** The user can type, navigate, read, and confirm work without remote AI. Browser playback depends on a working voice implementation.
- **How do you measure latency honestly?** Measure parser, request, capture, rendering and playback separately. Do not infer live provider latency from an offline fixture.
