// The table's recent public chat as plain lines, for a bot that answers in public: what everyone at
// the table has already seen (whispers and blind rolls left out), oldest first.

/**
 * A player's latest check results (newest last), as "- Skill: outcome" lines: on a busy table they
 * scroll out of the recent chat within minutes, and a follow-up question needs them. An outcome
 * whispered to that player alone (a blind or private roll) is marked "(told to them privately)", or
 * left out with `publicOnly`.
 */
export function recentCheckResults(
  userId: string,
  limit = 3,
  opts: { publicOnly?: boolean } = {},
): string[] {
  return [...((game as any).messages?.contents ?? [])]
    .filter((m: any) => {
      const f = m.flags?.noodlr?.playerBot;
      if (!f?.check || f.askUserId !== userId || !m.author?.isGM) return false;
      return !opts.publicOnly || !(m.whisper ?? []).length;
    })
    .slice(-limit)
    .map((m: any) => {
      const f = m.flags.noodlr.playerBot;
      const outcome = String(f.answer ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 260);
      const told = (m.whisper ?? []).length ? " (told to them privately)" : "";
      return `- ${f.check}${told}: ${outcome}`;
    });
}

/** Whether any of a player's latest check outcomes was told to them alone (a blind or private roll). */
export function hasPrivateCheckResult(userId: string, limit = 3): boolean {
  return [...((game as any).messages?.contents ?? [])]
    .filter((m: any) => {
      const f = m.flags?.noodlr?.playerBot;
      return f?.check && f.askUserId === userId && m.author?.isGM;
    })
    .slice(-limit)
    .some((m: any) => (m.whisper ?? []).length > 0);
}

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
