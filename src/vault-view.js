import { matchesSnippet, placeholders } from "./snippet-tools.js";

const dates = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });

export function icon(name, regular = false) {
  const item = document.createElement("i");
  item.className = (regular ? "far" : "fas") + " fa-" + name;
  item.setAttribute("aria-hidden", "true");
  return item;
}

function node(tag, className, content) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (content) item.append(content);
  return item;
}

function action(entry, name, label, symbol, options = {}) {
  const { text = "", className = "action-btn icon-button", regular = false } = options;
  const button = node("button", className, icon(symbol, regular));
  button.type = "button";
  button.dataset.id = entry.id;
  button.dataset.action = name;
  button.title = label;
  button.setAttribute("aria-label", label);
  if (text) button.append(document.createTextNode(text));
  return button;
}

const ordering = {
  newest: (a, b) => b.date - a.date,
  recent: (a, b) => (b.updatedAt?.toMillis() ?? b.date) - (a.updatedAt?.toMillis() ?? a.date),
  oldest: (a, b) => a.date - b.date,
  az: (a, b) => a.nickname.localeCompare(b.nickname),
  za: (a, b) => b.nickname.localeCompare(a.nickname),
  longest: (a, b) => b.content.length - a.content.length,
  shortest: (a, b) => a.content.length - b.content.length,
};

export function selectEntries(entries, { view, query, tags, sort }) {
  const filtered = entries.filter((entry) => {
    if (view === "trash") return entry.deleted;
    return !entry.deleted && (view !== "favorites" || entry.favorite) &&
      tags.every((tag) => entry.tags.includes(tag)) && matchesSnippet(entry, query);
  });
  const compare = view === "trash" ? (a, b) => b.deletedAt - a.deletedAt : (ordering[sort] ?? ordering.newest);
  const pinScore = (entry) => tags.filter((tag) => entry.pinnedTags.includes(tag)).length;
  return filtered.sort((a, b) =>
    pinScore(b) - pinScore(a) || compare(a, b) || a.id.localeCompare(b.id),
  );
}

function entryTags(entry) {
  const tags = node("div", "block-meta");
  for (const tag of entry.tags) {
    const pinned = entry.pinnedTags.includes(tag);
    const wrap = node("span", "block-tag", tag);
    if (!entry.deleted) {
      const name = (pinned ? "Unpin from " : "Pin in ") + tag;
      const pin = action(entry, "pin", name, "thumbtack", {
        className: "tag-pin-btn" + (pinned ? " pinned" : ""),
      });
      pin.dataset.tag = tag;
      pin.setAttribute("aria-pressed", String(pinned));
      wrap.append(pin);
    }
    tags.append(wrap);
  }
  if (entry.shortcut && !entry.deleted) tags.append(node("kbd", "block-shortcut-tag", entry.shortcut));
  if (entry.pinnedTags.length && !entry.deleted) {
    tags.append(node("span", "pinned-tag", "Pinned in " + entry.pinnedTags.join(", ")));
  }
  return tags;
}

export function snippetCard(entry) {
  const card = node("article", "text-block");
  const title = node("button", "block-title", entry.nickname);
  title.dataset.action = "preview";
  title.dataset.id = entry.id;
  title.type = "button";

  const header = node("div", "block-header");
  const label = node("div", "block-label", node("span", "block-icon", icon("file-lines")));
  label.append(title);
  header.append(label);
  if (!entry.deleted) {
    const favorite = action(entry, "favorite", entry.favorite ? "Remove from favorites" : "Add to favorites", "star",
      { className: "action-btn icon-button favorite-btn", regular: !entry.favorite });
    favorite.setAttribute("aria-pressed", String(Boolean(entry.favorite)));
    header.append(favorite);
  }

  const text = node("div", "block-content", node("div", "preview", entry.content));
  const footer = node("div", "block-footer");
  const tools = node("div", "block-actions");
  const date = dates.format(new Date((entry.deleted ? entry.deletedAt : entry.date) ?? 0));
  if (entry.deleted) {
    footer.append(node("span", "block-date", "Deleted " + date));
    tools.append(action(entry, "restore", "Restore", "trash-arrow-up"), action(entry, "remove", "Delete Forever", "xmark"));
  } else {
    const fill = placeholders(entry.content).length > 0;
    footer.append(action(entry, "copy", fill ? "Fill and copy" : "Copy Text", "copy", {
      text: fill ? "Fill & copy" : "Copy", className: "btn copy-btn",
    }));
    tools.append(
      action(entry, "edit", "Edit", "pen"),
      action(entry, "replace", "Replace Text", "right-left"),
      action(entry, "history", "Version History", "clock-rotate-left"),
      action(entry, "trash", "Move to Trash", "trash"),
    );
  }
  footer.append(tools);
  card.append(header, text, entryTags(entry), footer);
  return card;
}

export function emptyView(view, hasFilters) {
  const empty = node("div", "empty-state");
  const label = hasFilters ? "No matching snippets" :
    { trash: "Trash is empty.", favorites: "No favorites yet", active: "Start your library" }[view];
  const help = hasFilters ? "Try a different search or clear your filters." : {
    active: "Add something you reuse, or start with a template.",
    favorites: "Star a snippet to keep it close at hand.",
    trash: "Snippets you delete can be restored here for 30 days.",
  }[view];
  const visual = node("span", "block-icon", icon(hasFilters ? "search" : {
    active: "layer-group", favorites: "star", trash: "trash",
  }[view]));
  empty.append(visual, node("h2", "", label), node("p", "", help));
  const options = node("div", "empty-actions");
  const buttons = hasFilters ? [["Clear filters", "clear", "btn"]] :
    view === "active" ? [["Add a snippet", "new", "btn btn-primary"], ["Browse templates", "templates", "btn"]] :
      view === "favorites" ? [["Open library", "library", "btn"]] : [];
  for (const [text, command, style] of buttons) {
    const button = node("button", style, text);
    button.dataset.command = command;
    options.append(button);
  }
  if (buttons.length) empty.append(options);
  return empty;
}
