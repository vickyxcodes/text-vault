export const LIMITS = Object.freeze({
  nickname: 160,
  content: 12000,
  shortcut: 64,
  tags: 12,
  tag: 48,
  history: 15,
  importEntries: 400,
  importBytes: 4 * 1024 * 1024,
});

export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const encoder = new TextEncoder();

function text(value, maximum, label, optional = false) {
  if (typeof value !== "string" || (!optional && !value.trim())) {
    throw new Error(label + " is required.");
  }
  if (encoder.encode(value).length > maximum) {
    throw new Error(label + " must be at most " + maximum + " UTF-8 bytes.");
  }
  return value;
}

function record(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Expected an entry object.");
  }
  return value;
}

function timestamp(value, label) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 253402300799999) {
    throw new Error(label + " has an invalid date.");
  }
  return value;
}

function list(value, label, maximum) {
  if (!Array.isArray(value) || value.length > maximum) {
    throw new Error(label + " must be a list with at most " + maximum + " items.");
  }
  return value;
}

export function normalizeSnippet(value, fallbackDate = Date.now()) {
  const entry = record(value);
  const date = timestamp(entry.date ?? fallbackDate, "Snippet");
  const tags = [...new Set(list(entry.tags ?? [], "Tags", LIMITS.tags)
    .map((tag) => text(tag, LIMITS.tag, "Tag")))];
  const pinnedTags = [...new Set(list(
    entry.pinnedTags ?? (entry.pinned === true ? tags : []), "Pinned tags", LIMITS.tags,
  ))].filter((tag) => tags.includes(tag));
  const favorite = entry.favorite ?? false;
  if (typeof favorite !== "boolean") throw new Error("Invalid favorite state.");
  const deleted = entry.deleted ?? false;
  if (typeof deleted !== "boolean") throw new Error("Invalid trash state.");
  const history = list(entry.history ?? [], "History", LIMITS.history).map((value) => {
    const version = record(value);
    return {
      nickname: text(version.nickname, LIMITS.nickname, "Version title"),
      content: text(version.content, LIMITS.content, "Version text"),
      date: timestamp(version.date ?? date, "Version"),
    };
  });

  return {
    schemaVersion: 1,
    nickname: text(entry.nickname, LIMITS.nickname, "Title"),
    content: text(entry.content, LIMITS.content, "Text"),
    shortcut: text(entry.shortcut ?? "", LIMITS.shortcut, "Shortcut", true),
    tags,
    pinnedTags,
    favorite,
    date,
    deleted,
    deletedAt: deleted ? timestamp(entry.deletedAt ?? fallbackDate, "Trash entry") : null,
    history,
  };
}

export function withHistory(entry, changes, now = Date.now()) {
  const history = [{ nickname: entry.nickname, content: entry.content, date: now }, ...entry.history];
  return { ...changes, history: history.slice(0, LIMITS.history) };
}

export function parseBackup(value) {
  const entries = Array.isArray(value) ? value : value?.texts;
  return list(entries, "Backup entries", LIMITS.importEntries).map((entry, index) => {
    try {
      return normalizeSnippet(entry);
    } catch (error) {
      throw new Error("Entry " + (index + 1) + ": " + error.message);
    }
  });
}
