export const STARTERS = Object.freeze([
  {
    name: "Follow-up email",
    description: "A short nudge after a conversation.",
    icon: "envelope",
    tags: ["email"],
    content: "Hi {{first_name}},\n\nFollowing up on {{topic}}. Is there a time this week that works for a quick check-in?\n\nThanks,\n{{sender}}",
  },
  {
    name: "Meeting notes",
    description: "Capture decisions and their owners.",
    icon: "clipboard-list",
    tags: ["meetings"],
    content: "# {{meeting}}\n\n## Decisions\n- \n\n## Next actions\n- [ ] Action · Owner · Due date",
  },
  {
    name: "Bug report",
    description: "Give someone enough context to reproduce an issue.",
    icon: "bug",
    tags: ["engineering"],
    content: "## Summary\n{{summary}}\n\n## Steps to reproduce\n1. \n\n## Expected\n\n## Actual\n\n## Environment\n{{environment}}",
  },
]);

const TOKEN = /\{\{\s*([a-z][a-z0-9_-]{0,39})\s*\}\}/giu;

export function placeholders(content) {
  return [...new Set(Array.from(content.matchAll(TOKEN), (match) => match[1]))];
}

export function fillSnippet(content, values) {
  return content.replace(TOKEN, (token, name) => values.get(name) ?? token);
}

export function matchesSnippet(entry, query) {
  const terms = query.toLowerCase().trim().split(/\s+/u).filter(Boolean);
  const tags = entry.tags.map((tag) => tag.toLowerCase());
  const text = [entry.nickname, entry.content, entry.shortcut, ...tags].join("\n").toLowerCase();

  return terms.every((term) => {
    if (term.startsWith("#") && term.length > 1) {
      return tags.some((tag) => tag.startsWith(term.slice(1)));
    }
    return text.includes(term);
  });
}
