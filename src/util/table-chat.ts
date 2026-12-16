// The table's recent public chat as plain lines, for a bot that answers in public: what everyone at
// the table has already seen (whispers and blind rolls left out), oldest first.

/**
 * The last `limit` public messages as "- Speaker: text" lines (each cut to 300 characters), those in
 * `mark` flagged "NEW", and the ids of the messages included.
 */
export function recentTableChat(
  limit: number,
  mark: Set<string> = new Set(),
): { lines: string[]; ids: Set<string> } {
  const shown = [...((game as any).messages?.contents ?? [])]
    .filter((m: any) => !(m.whisper ?? []).length && !m.blind)
    .slice(-limit);
  const ids = new Set<string>();
  const lines: string[] = [];
  for (const m of shown) {
    const who = String(m.speaker?.alias || m.author?.name || "?");
    const text = String(m.content ?? "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 300);
    if (!text) continue;
    ids.add(String(m.id));
    lines.push(`- ${mark.has(String(m.id)) ? "NEW " : ""}${who}: ${text}`);
  }
  return { lines, ids };
}
