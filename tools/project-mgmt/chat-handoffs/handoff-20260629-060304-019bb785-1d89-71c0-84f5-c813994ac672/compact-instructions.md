# Compact Instructions

Use this when a VS Code Codex chat is too large for remote compaction.

1. Start a fresh Codex chat in this repository.
2. Ask Codex to read `HANDOFF.md` first.
3. If more history is needed, feed the chunk files one at a time and ask for a running summary. Do not paste every chunk at once.
4. After the last chunk, ask Codex to merge the running summary into `HANDOFF.md`.

Suggested prompt:

```text
Read HANDOFF.md and tail.md. Then ask me which chunk you should inspect next. Maintain a concise running summary with goals, decisions, changed files, commands run, blockers, and next actions.
```

Chunk files:

- chunks/chat-chunk-001.md
- chunks/chat-chunk-002.md
- chunks/chat-chunk-003.md
- chunks/chat-chunk-004.md
- chunks/chat-chunk-005.md
- chunks/chat-chunk-006.md
- chunks/chat-chunk-007.md
- chunks/chat-chunk-008.md
- chunks/chat-chunk-009.md
- chunks/chat-chunk-010.md
- chunks/chat-chunk-011.md
- chunks/chat-chunk-012.md
- chunks/chat-chunk-013.md
- chunks/chat-chunk-014.md
- chunks/chat-chunk-015.md
- chunks/chat-chunk-016.md
- chunks/chat-chunk-017.md
