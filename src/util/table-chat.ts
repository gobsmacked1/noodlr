// The table's recent public chat as plain lines, for a bot that answers in public: what everyone at
// the table has already seen (whispers and blind rolls left out), oldest first.

/**
 * Up to `limit` public messages before the first of `beforeIds` (or the newest ones), as
 * "- Speaker: text" lines, each cut to 300 characters.
 */
export function recentTableChat(limit: number, beforeIds: Set<string> = new Set()): string[] {
  const all = [...((game as any).messages?.contents ?? [])];
  const first = beforeIds.size ? all.findIndex((m: any) => beforeIds.has(String(m.id))) : -1;
  return (first < 0 ? all : all.slice(0, first))
    .filter((m: any) => !(m.whisper ?? []).length && !m.blind)
    .slice(-limit)
    .map((m: any) => {
      const who = String(m.speaker?.alias || m.author?.name || "?");
      const text = String(m.content ?? "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 300);
      return text ? `- ${who}: ${text}` : "";
    })
    .filter(Boolean);
}
