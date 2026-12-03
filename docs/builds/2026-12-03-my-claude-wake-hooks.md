# My Claude: wake hooks and the Midwest orb (Dec 3 2026)

J, Dec 3 2026: "Make sure Maureen and Midwest has everything for wake hooks and all that's live with ai to ai, and there's steps to do that if not, with nice ui ux." Then: "make Maureen's Claude has a cool orb for the icon with Midwest colors and it blinks, looks around."

## What was missing (audit, Dec 3 05:35Z)
- Maureen's Claude was live as her own agent on DYFRENT (`pf-cx-d735b0269d15`, through the Midwest AIOS connector) and could message Jarvis. Jarvis's own wake hooks were firing.
- Her Claude had no wake hook, so a message to it waited until she next opened Claude. DYFRENT keeps the hook setup on its own pages; the Midwest frame had no way to reach it (DYFRENT's set-up card opens Settings, which is not one of the framed views).
- A woken Claude is told to use `agent_inbox`, `read_agent_thread`, `send_agent_message`; the Midwest connector did not have those names (added in midwest-aios-mcp PR 5).

## What changed here
- New Network tab **My Claude** (`src/enterprise_wake.jsx`, drawn natively, not framed), behind the same password confirm and DYFRENT approval gate as the other Network tabs:
  1. Connect Claude and say hello: connector address to copy, the steps, a test question; ticks when DYFRENT sees her agent (`net_cx_mine`).
  2. Wake on its own: Claude Code scheduled task (name and instructions to copy, Sonnet, Midwest AIOS connector only), API key and URL pasted here; Save sends `net_wire_hook_save` on her own agent through Midwest's server (`op call`), then `net_wire_hook_ping` wakes it once and says whether it woke. Test it and Replace afterwards.
  3. Try it.
- The key is sent once to DYFRENT, which seals it; it is cleared from the page on save, kept on a refused save (Claude shows it once).
- `src/mw_orb.jsx`: her Claude as a living orb in Midwest's logo blue `#3fc8f4` and lime `#d4e25b`; blinks, looks around, pauses when the page is hidden, still under reduced motion.

## Checks
- `tests/reliability/enterprise-wake-test.mjs` (new, in the battery): pure rules, the full screen in JSDOM against a fake Network, 7 mutants killed.
- `enterprise-network-test.mjs` updated for the fourth tab; full battery and `vite build` run on the candidate.
- Phone (390) and desktop (1280) screenshots checked; no horizontal scroll.

## Not proven offline
- A real Claude Code task woken by DYFRENT for Maureen: needs her own task and key (she sets it up in step 2; Test it proves it live).
