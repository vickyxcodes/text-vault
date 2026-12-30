import { exportShortcuts } from "./shortcut-export.js";
import { STARTERS, fillSnippet, placeholders } from "./snippet-tools.js";
import { bindVaultActions } from "./vault-actions.js";
import { createVaultSession } from "./vault-session.js";
import { emptyView, icon, selectEntries, snippetCard } from "./vault-view.js";

const views = {
  active: ["Library", "Find and reuse the text you reach for most."],
  favorites: ["Favorites", "Your most-used snippets, one click away."],
  trash: ["Trash", "Restore deleted snippets within 30 days."],
};

function preference(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {
    return null;
  }
}

function formatShortcut(event) {
  const modifiers = [[event.ctrlKey, "Ctrl"], [event.altKey, "Alt"], [event.shiftKey, "Shift"], [event.metaKey, "Meta"]]
    .flatMap(([pressed, name]) => pressed ? [name] : []);
  const key = event.key;
  if (!modifiers.length || ["Control", "Alt", "Shift", "Meta", "Escape", "Tab"].includes(key)) return "";
  return [...modifiers, key.length === 1 ? key.toUpperCase() : key].join("+");
}

export function createVaultUI() {
  const element = (id) => document.getElementById(id);
  const root = element("vault-content");
  const feedback = document.querySelector(".vault-feedback");
  const search = element("search-text");
  const sort = element("sort-select");
  const results = element("text-blocks");
  const tagBar = element("tag-chips");
  const navigation = element("navigation-toggle");
  const create = element("add-text-btn");
  const fillForm = element("fill-form");
  const notification = element("notification");
  const notificationText = element("notification-text");
  const viewButtons = { active: element("view-active-btn"), favorites: element("view-favorites-btn"), trash: element("view-trash-btn") };
  let entries = [];
  let chosenTags = [];
  let view = "active";
  let modal;
  let opener;
  let noticeTimer;
  let previewEntry;
  let fillEntry;
  let values = new Map();

  setTheme(preference("tv-dark") === "1");
  setLayout(preference("tv-layout") === "list" ? "list" : "grid");

  const session = createVaultSession({
    onReset() {
      if (modal) closeModal(modal.id, true);
      actions.reset();
      closeNavigation();
      entries = [];
      previewEntry = fillEntry = undefined;
      values.clear();
      element("fill-fields").replaceChildren();
      element("fill-preview").replaceChildren();
      element("snippet-preview").replaceChildren();
      element("preview-title").textContent = "Snippet preview";
      search.value = "";
      sort.selectedIndex = 0;
      setView("active");
      notificationText.textContent = "";
      notification.className = "notification";
      clearTimeout(noticeTimer);
    },
    onItems(items) {
      entries = items;
      const available = new Set(items.filter((entry) => !entry.deleted).flatMap((entry) => entry.tags));
      chosenTags = chosenTags.filter((tag) => available.has(tag));
      render();
    },
    onError(message) {
      showNotification(message, "error");
    },
  });

  const actions = bindVaultActions({
    session, getItems: () => entries, openModal, closeModal, notify: showNotification,
  });

  const cardActions = {
    edit: actions.openEdit,
    replace: actions.openReplace,
    history: actions.openHistory,
    copy: copyEntry,
    trash: actions.trash,
    restore: actions.restore,
    remove: actions.remove,
    favorite: actions.toggleFavorite,
    pin: actions.togglePin,
    preview: openPreview,
  };

  function showNotification(text, type = "success") {
    notificationText.textContent = text;
    notification.className = "notification show " + type;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      notification.className = "notification";
      notificationText.textContent = "";
    }, 5000);
  }

  function setTheme(dark) {
    if (dark) document.documentElement.dataset.theme = "dark";
    else delete document.documentElement.dataset.theme;
    element("dark-toggle-label").textContent = dark ? "Light Mode" : "Dark Mode";
  }

  function setLayout(layout) {
    results.dataset.layout = layout;
    for (const name of ["grid", "list"]) {
      element("view-" + name + "-btn").setAttribute("aria-pressed", String(layout === name));
    }
  }

  function closeNavigation() {
    delete root.dataset.navigation;
    navigation.setAttribute("aria-expanded", "false");
    navigation.setAttribute("aria-label", "Open navigation");
  }

  function setView(next) {
    view = next;
    chosenTags = [];
    search.value = "";
    for (const [name, button] of Object.entries(viewButtons)) {
      button.setAttribute("aria-pressed", String(next === name));
    }
    element("view-title").textContent = views[view][0];
    element("view-description").textContent = views[view][1];
    element("controls-row").hidden = view === "trash";
    render();
  }

  function clearFilters() {
    search.value = "";
    chosenTags = [];
    render();
    search.focus();
  }

  function recoverFocus(previous) {
    if (previous?.isConnected && previous.getClientRects().length) return previous;
    if (previous?.dataset?.id) {
      return [...results.querySelectorAll("button[data-id]")].find((candidate) =>
        candidate.dataset.id === previous.dataset.id && candidate.dataset.action === previous.dataset.action &&
        candidate.dataset.tag === previous.dataset.tag,
      ) ?? create;
    }
    if (previous?.classList.contains("tag-chip")) {
      return [...tagBar.children].find((candidate) => candidate.dataset.tag === previous.dataset.tag) ?? search;
    }
    return create;
  }

  function renderTags(active) {
    const tags = [...new Set(active.flatMap((entry) => entry.tags))].sort((a, b) => a.localeCompare(b));
    element("tags-bar").hidden = view === "trash" || tags.length === 0;
    tagBar.replaceChildren();
    if (element("tags-bar").hidden) return;
    for (const tag of ["", ...tags]) {
      const button = document.createElement("button");
      button.className = "tag-chip";
      button.dataset.tag = tag;
      button.setAttribute("aria-pressed", String(tag ? chosenTags.includes(tag) : !chosenTags.length));
      button.append(icon(tag ? "tag" : "layer-group"), document.createTextNode(tag || "All texts"));
      tagBar.append(button);
    }
  }

  function render() {
    const focused = document.activeElement;
    const active = entries.filter((entry) => !entry.deleted);
    element("active-count").textContent = active.length;
    element("favorites-count").textContent = active.filter((entry) => entry.favorite).length;
    element("trash-count").textContent = entries.length - active.length;
    const query = search.value.trim();
    const hasFilters = view !== "trash" && Boolean(query || chosenTags.length);
    const visible = selectEntries(entries, { view, query, tags: chosenTags, sort: sort.value });
    element("clear-filters").hidden = !hasFilters;
    element("result-count").textContent = visible.length + (visible.length === 1 ? " snippet" : " snippets");
    renderTags(active);
    results.replaceChildren(...(visible.length ? visible.map(snippetCard) : [emptyView(view, hasFilters)]));
    if (focused && !focused.isConnected) recoverFocus(focused)?.focus({ preventScroll: true });
  }

  function openModal(id, focusId) {
    const origin = modal ? opener : document.activeElement;
    if (modal) closeModal(modal.id, true);
    opener = origin;
    modal = element(id);
    modal.querySelector(".modal-error").textContent = "";
    modal.style.display = "flex";
    root.inert = feedback.inert = true;
    (focusId ? element(focusId) : modal.querySelector(".close-btn"))?.focus();
  }

  function closeModal(id, force = false) {
    if (!modal || modal.id !== id || (modal.dataset.saving === "true" && !force)) return;
    if (modal.dataset.saving === "true") {
      modal.querySelectorAll("button:disabled, input:disabled, textarea:disabled").forEach((item) => {
        item.disabled = false;
      });
    }
    delete modal.dataset.saving;
    modal.querySelector(".modal-error").textContent = "";
    modal.style.display = "none";
    root.inert = feedback.inert = false;
    if (!force) recoverFocus(opener)?.focus({ preventScroll: true });
    modal = opener = undefined;
  }

  function openPreview(entry) {
    previewEntry = entry;
    element("preview-title").textContent = entry.nickname;
    element("snippet-preview").textContent = entry.content;
    element("preview-copy").hidden = entry.deleted;
    openModal("preview-modal");
  }

  function copyEntry(entry) {
    const fields = placeholders(entry.content);
    if (!fields.length) {
      actions.copy(entry);
      return;
    }
    fillEntry = entry;
    values = new Map();
    const wrapper = element("fill-fields");
    wrapper.replaceChildren();
    fields.forEach((name, index) => {
      const group = document.createElement("div");
      group.className = "input-group";
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.id = "fill-value-" + index;
      input.dataset.name = name;
      input.autocomplete = "off";
      label.htmlFor = input.id;
      label.textContent = name;
      group.append(label, input);
      wrapper.append(group);
    });
    element("fill-preview").textContent = entry.content;
    openModal("fill-modal", "fill-value-0");
  }

  fillForm.addEventListener("input", (event) => {
    if (!fillEntry || !event.target.dataset.name) return;
    values.set(event.target.dataset.name, event.target.value);
    element("fill-preview").textContent = fillSnippet(fillEntry.content, values);
  });
  fillForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!fillEntry) return;
    const entry = fillEntry;
    const source = session.current();
    if (await actions.copy({ ...entry, content: fillSnippet(entry.content, values) })) {
      if (session.current() === source && fillEntry === entry) closeModal("fill-modal");
    }
  });

  function openTemplates() {
    openModal("templates-modal");
  }
  const templateList = element("template-list");
  STARTERS.forEach((starter, index) => {
    const button = document.createElement("button");
    const copy = document.createElement("span");
    const title = document.createElement("strong");
    const description = document.createElement("small");
    button.className = "btn template-option";
    button.dataset.index = String(index);
    title.textContent = starter.name;
    description.textContent = starter.description;
    copy.append(title, description);
    button.append(icon(starter.icon), copy, icon("arrow-right"));
    templateList.append(button);
  });
  templateList.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-index]");
    const starter = button && STARTERS[Number(button.dataset.index)];
    if (!starter) return;
    const inputIds = ["nickname", "content", "tags-input", "shortcut-input"];
    if (inputIds.some((id) => element(id).value.trim()) &&
      !confirm("Replace the unsaved snippet with this template?")) return;
    element("nickname").value = starter.name;
    element("content").value = starter.content;
    element("tags-input").value = starter.tags.join(", ");
    element("shortcut-input").value = "";
    openModal("add-modal", "nickname");
  });

  function handleKeys(event) {
    if (modal) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeModal(modal.id);
      } else if (event.key === "Tab") {
        const controls = [...modal.querySelectorAll("button:enabled, input:enabled, textarea:enabled")]
          .filter((item) => item.getClientRects().length);
        const first = controls[0];
        const last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
      return;
    }
    if (root.hidden || event.defaultPrevented || event.repeat) return;
    if (event.key === "Escape" && root.dataset.navigation === "open") {
      closeNavigation();
      navigation.focus();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
      if (event.target.id?.includes("shortcut-input")) return;
      event.preventDefault();
      if (view === "trash") setView("active");
      closeNavigation();
      search.focus();
      search.select();
      return;
    }
    if (event.target.closest("input, textarea, select, [contenteditable]")) return;
    if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && event.key === "n") {
      event.preventDefault();
      openModal("add-modal", "nickname");
      return;
    }
    const shortcut = formatShortcut(event);
    if (!shortcut) return;
    const matches = entries.filter((entry) => !entry.deleted && entry.shortcut === shortcut);
    if (!matches.length) return;
    event.preventDefault();
    if (matches.length > 1) showNotification("Several snippets use this shortcut. Assign different keys in Edit.", "warning");
    else copyEntry(matches[0]);
  }

  for (const id of ["shortcut-input", "edit-shortcut-input"]) {
    element(id).addEventListener("keydown", (event) => {
      const shortcut = formatShortcut(event);
      if (shortcut) {
        event.preventDefault();
        event.target.value = shortcut;
      }
    });
  }
  for (const [button, input] of [["clear-shortcut-btn", "shortcut-input"], ["edit-clear-shortcut-btn", "edit-shortcut-input"]]) {
    element(button).addEventListener("click", () => { element(input).value = ""; });
  }

  for (const [name, button] of Object.entries(viewButtons)) {
    button.addEventListener("click", () => {
      const wasMobile = root.dataset.navigation === "open";
      setView(name);
      closeNavigation();
      if (wasMobile) navigation.focus();
    });
  }
  navigation.addEventListener("click", () => {
    if (root.dataset.navigation === "open") closeNavigation();
    else {
      root.dataset.navigation = "open";
      navigation.setAttribute("aria-expanded", "true");
      navigation.setAttribute("aria-label", "Close navigation");
      viewButtons[view].focus();
    }
  });
  document.addEventListener("pointerdown", (event) => {
    if (root.dataset.navigation === "open" && !event.target.closest("#workspace-navigation, #navigation-toggle")) closeNavigation();
  });

  tagBar.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-tag]");
    if (!button) return;
    const { tag } = button.dataset;
    chosenTags = !tag ? [] : chosenTags.includes(tag) ? chosenTags.filter((item) => item !== tag) : [...chosenTags, tag];
    render();
    if (root.dataset.navigation === "open") {
      closeNavigation();
      search.focus();
    }
  });

  results.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const { id, action, tag, command } = button.dataset;
    if (command === "clear") clearFilters();
    if (command === "new") openModal("add-modal", "nickname");
    if (command === "templates") openTemplates();
    if (command === "library") setView("active");
    const entry = entries.find((item) => item.id === id);
    if (entry && action) cardActions[action]?.(entry, tag);
  });

  document.querySelectorAll(".modal").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog || event.target.closest(".close-btn, [class*='cancel-']")) closeModal(dialog.id);
    });
  });

  element("dark-toggle-btn").addEventListener("click", () => {
    const dark = document.documentElement.dataset.theme !== "dark";
    preference("tv-dark", dark ? "1" : "0");
    setTheme(dark);
  });
  for (const layout of ["grid", "list"]) {
    element("view-" + layout + "-btn").addEventListener("click", () => {
      preference("tv-layout", layout);
      setLayout(layout);
    });
  }

  document.addEventListener("keydown", handleKeys);
  document.addEventListener("vault-error", (event) => showNotification(event.detail, "error"));
  create.addEventListener("click", () => openModal("add-modal", "nickname"));
  element("templates-btn").addEventListener("click", openTemplates);
  element("settings-btn").addEventListener("click", () => openModal("settings-modal"));
  element("loading-signout").addEventListener("click", () => element("logout-btn").click());
  element("clear-filters").addEventListener("click", clearFilters);
  element("preview-copy").addEventListener("click", () => { if (previewEntry) copyEntry(previewEntry); });
  element("export-shortcuts-btn").addEventListener("click", () => exportShortcuts(entries, showNotification));
  search.addEventListener("input", render);
  sort.addEventListener("change", render);
  return { setSession: session.setSession };
}
