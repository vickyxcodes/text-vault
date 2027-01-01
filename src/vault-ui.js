import { createTagInput } from "./tag-input.js";
import { exportShortcuts } from "./shortcut-export.js";
import { STARTERS, fillSnippet, placeholders } from "./snippet-tools.js";
import { bindVaultActions } from "./vault-actions.js";
import { createVaultSession } from "./vault-session.js";
import { emptyView, icon, selectEntries, snippetCard, snippetReader } from "./vault-view.js";

const views = {
  active: ["Library", ""],
  favorites: ["Favorites", ""],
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
  const inlineReader = element("inline-reader");
  const mobileReader = element("mobile-reader");
  const readerWide = matchMedia("(min-width: 1100px)");
  const mobileDock = matchMedia("(max-width: 680px)");
  const tagsForm = element("tag-filter-form");
  const more = element("show-more");
  const pageSize = 60;
  const create = element("add-text-btn");
  const fillForm = element("fill-form");
  const notificationHome = element("notification-home");
  const notification = element("notification");
  const notificationText = element("notification-text");
  const viewButtons = { active: element("view-active-btn"), favorites: element("view-favorites-btn"), trash: element("view-trash-btn") };
  let entries = [];
  let chosenTags = [];
  let inheritedTags = [];
  let view = "active";
  let modal;
  let opener;
  let noticeTimer;
  let selectedId;
  let limit = pageSize;
  let fillEntry;
  let values = new Map();

  setTheme(preference("tv-dark") === "1");
  setLayout(preference("tv-layout") === "grid" ? "grid" : "list");

  const session = createVaultSession({
    onReset() {
      if (modal) closeModal(modal.id, true);
      actions.reset();
      inheritedTags = [];
      entries = [];
      selectedId = fillEntry = undefined;
      values.clear();
      element("fill-fields").replaceChildren();
      element("fill-preview").replaceChildren();
      mobileReader.replaceChildren();
      element("preview-title").textContent = "Snippet preview";
      search.value = "";
      sort.selectedIndex = 0;
      setView("active");
      clearNotification();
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

  const tagInputs = {
    add: createTagInput(element("tags-input"), getTags),
    edit: createTagInput(element("edit-tags"), getTags),
  };
  const actions = bindVaultActions({
    session, getItems: () => entries, openModal, closeModal, notify: showNotification, tagInputs,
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

  function clearNotification() {
    clearTimeout(noticeTimer);
    notification.className = "notification";
    notificationText.textContent = "";
    notificationHome.append(notification);
  }

  function showNotification(text, type = "success") {
    clearNotification();
    const surface = modal?.querySelector(".modal-body") ?? (root.hidden ? feedback : notificationHome);
    surface.prepend(notification);
    notification.className = "notification show " + type;
    notificationText.textContent = text;
    keepFocusAboveDock(document.activeElement);
    noticeTimer = setTimeout(clearNotification, 5000);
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

  function setView(next) {
    view = next;
    selectedId = undefined;
    chosenTags = [];
    search.value = "";
    for (const [name, button] of Object.entries(viewButtons)) {
      if (next === name) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    element("view-title").textContent = views[view][0];
    element("view-description").textContent = views[view][1];
    element("view-description").hidden = !views[view][1];
    element("controls-row").hidden = view === "trash";
    refreshResults();
  }

  function clearFilters() {
    search.value = "";
    chosenTags = [];
    refreshResults();
    search.focus();
  }

  function refreshResults() {
    limit = pageSize;
    render();
  }

  function recoverFocus(previous) {
    if (previous?.isConnected && previous.getClientRects().length) return previous;
    if (previous?.dataset.id) {
      const actions = "button[data-id], summary[data-id]";
      const matches = [...root.querySelectorAll(actions), ...mobileReader.querySelectorAll(actions)];
      const isVisible = (candidate) => candidate.getClientRects().length;
      return matches.find((candidate) => isVisible(candidate) &&
        candidate.dataset.id === previous.dataset.id && candidate.dataset.action === previous.dataset.action &&
        candidate.dataset.tag === previous.dataset.tag) ??
        matches.find((candidate) => isVisible(candidate) &&
          candidate.dataset.id === previous.dataset.id && candidate.dataset.action === "preview") ??
        element("view-title");
    }
    if (previous?.classList.contains("tag-chip")) {
      return [...tagBar.children].find((candidate) => candidate.dataset.tag === previous.dataset.tag) ?? search;
    }
    return create;
  }

  function getTags() {
    return [...new Set(entries.filter((entry) => !entry.deleted).flatMap((entry) => entry.tags))]
      .sort((a, b) => a.localeCompare(b));
  }

  function renderTags() {
    const tags = getTags();
    element("tags-bar").hidden = view === "trash" || tags.length === 0;
    const count = element("tag-filter-count");
    count.hidden = !chosenTags.length;
    count.textContent = String(chosenTags.length);
    tagBar.replaceChildren();
    if (element("tags-bar").hidden) return;
    const visibleTags = [...new Set([...chosenTags, ...tags.slice(0, 7)])];
    for (const tag of ["", ...visibleTags]) {
      const button = document.createElement("button");
      const selected = tag ? chosenTags.includes(tag) : !chosenTags.length;
      button.className = "tag-chip";
      button.dataset.tag = tag;
      button.setAttribute("aria-pressed", String(selected));
      if (selected) button.append(icon("check"));
      const label = document.createElement("span");
      label.className = "tag-label";
      label.textContent = tag || "All tags";
      button.append(label);
      if (tag) button.title = tag + " ? Ctrl or Cmd-click to toggle";
      tagBar.append(button);
    }
  }

  function openTagFilters() {
    const choices = element("tag-options");
    choices.replaceChildren();
    for (const tag of getTags()) {
      const label = document.createElement("label");
      label.className = "tag-option";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = tag;
      input.checked = chosenTags.includes(tag);
      label.append(input, document.createTextNode(tag));
      choices.append(label);
    }
    openModal("tags-modal");
  }

  function render() {
    const focused = document.activeElement;
    const active = entries.filter((entry) => !entry.deleted);
    element("active-count").textContent = String(active.length);
    element("favorites-count").textContent = String(active.filter((entry) => entry.favorite).length);
    element("trash-count").textContent = String(entries.length - active.length);
    const query = search.value.trim();
    const hasFilters = view !== "trash" && Boolean(query || chosenTags.length);
    const visible = selectEntries(entries, { view, query, tags: chosenTags, sort: sort.value });
    const selected = visible.find((entry) => entry.id === selectedId);
    if (!selected) selectedId = undefined;
    element("clear-filters").hidden = !hasFilters;
    element("result-count").textContent = visible.length + (visible.length === 1 ? " snippet" : " snippets");
    renderTags();
    results.replaceChildren(...(visible.length ?
      visible.slice(0, limit).map((entry) => snippetCard(entry, entry.id === selectedId)) : [emptyView(view, hasFilters)]));
    more.hidden = visible.length <= limit;
    inlineReader.replaceChildren(snippetReader(selected));
    if (modal?.id === "preview-modal") {
      if (selected) {
        element("preview-title").textContent = selected.nickname;
        mobileReader.replaceChildren(snippetReader(selected, false));
      } else {
        closeModal("preview-modal");
        element("view-title").focus({ preventScroll: true });
      }
    }
    if (focused && !focused.isConnected) recoverFocus(focused)?.focus({ preventScroll: true });
  }

  function openModal(id, focusId) {
    const origin = modal ? opener : document.activeElement;
    clearNotification();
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
    if (id === "add-modal") tagInputs.add.close();
    if (id === "edit-modal") tagInputs.edit.close();
    if (modal.contains(notification)) clearNotification();
    modal.querySelector(".modal-error").textContent = "";
    modal.style.display = "none";
    root.inert = feedback.inert = false;
    if (!force) recoverFocus(opener)?.focus({ preventScroll: true });
    modal = opener = undefined;
  }

  function openPreview(entry) {
    selectedId = entry.id;
    render();
    if (!readerWide.matches || results.dataset.layout === "grid") {
      element("preview-title").textContent = entry.nickname;
      mobileReader.replaceChildren(snippetReader(entry, false));
      openModal("preview-modal");
    }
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

  function hasDraft() {
    const tags = tagInputs.add.read();
    return ["nickname", "content", "shortcut-input"].some((id) => element(id).value.trim()) ||
      tags.length > 0 && (tags.length !== inheritedTags.length || tags.some((tag, index) => tag !== inheritedTags[index]));
  }

  function openNewSnippet() {
    if (!hasDraft()) {
      inheritedTags = [...chosenTags];
      tagInputs.add.set(inheritedTags);
    }
    openModal("add-modal", "nickname");
  }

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
    if (hasDraft() &&
      !confirm("Replace the unsaved snippet with this template?")) return;
    element("nickname").value = starter.name;
    element("content").value = starter.content;
    inheritedTags = [...new Set([...chosenTags, ...starter.tags])];
    tagInputs.add.set(inheritedTags);
    element("shortcut-input").value = "";
    openModal("add-modal", "nickname");
  });

  function handleKeys(event) {
    if (modal) {
      if (event.key === "Escape") {
        event.preventDefault();
        const menu = event.target.closest("details[open]");
        if (menu) {
          menu.open = false;
          menu.querySelector("summary").focus();
        } else {
          closeModal(modal.id);
        }
      } else if (event.key === "Tab") {
        const controls = [...modal.querySelectorAll('button:enabled, input:enabled, textarea:enabled, summary, [tabindex="0"]')]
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
    if (event.key === "Escape") {
      const menu = event.target.closest("details[open]");
      if (menu) {
        menu.open = false;
        menu.querySelector("summary").focus();
        return;
      }
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
      if (event.target.id?.includes("shortcut-input")) return;
      event.preventDefault();
      if (view === "trash") setView("active");
      search.focus();
      search.select();
      return;
    }
    if (event.target.closest("input, textarea, select, [contenteditable]")) return;
    if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && event.key === "n") {
      event.preventDefault();
      openNewSnippet();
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
    button.addEventListener("click", () => setView(name));
  }

  document.addEventListener("pointerdown", (event) => {
    document.querySelectorAll(".card-tools[open]").forEach((menu) => {
      if (!menu.contains(event.target)) menu.open = false;
    });
  });
  function keepFocusAboveDock(target) {
    if (!mobileDock.matches || !target?.closest(".main-content")) return;
    const dockTop = element("workspace-navigation").getBoundingClientRect().top;
    const hiddenSpace = target.getBoundingClientRect().bottom - dockTop;
    if (hiddenSpace >= 0) window.scrollBy(0, hiddenSpace + 8);
  }

  root.addEventListener("focusin", (event) => keepFocusAboveDock(event.target));
  readerWide.addEventListener("change", (event) => {
    if (event.matches && results.dataset.layout !== "grid" && modal?.id === "preview-modal") closeModal("preview-modal");
  });

  tagBar.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-tag]");
    if (!button) return;
    const { tag } = button.dataset;
    if (!tag) chosenTags = [];
    else if (!(event.ctrlKey || event.metaKey)) chosenTags = [tag];
    else chosenTags = chosenTags.includes(tag) ? chosenTags.filter((item) => item !== tag) : [...chosenTags, tag];
    refreshResults();
  });
  element("tag-filter-btn").addEventListener("click", openTagFilters);
  element("clear-tag-options").addEventListener("click", () => {
    tagsForm.querySelectorAll("input[type=checkbox]").forEach((input) => { input.checked = false; });
  });
  tagsForm.addEventListener("submit", (event) => {
    event.preventDefault();
    chosenTags = [...tagsForm.querySelectorAll("input:checked")].map((input) => input.value);
    closeModal("tags-modal");
    refreshResults();
  });

  function actOnSnippet(event) {
    const button = event.target.closest("button");
    if (!button) return;
    const { id, action, tag, command } = button.dataset;
    if (command === "clear") clearFilters();
    if (command === "new") openNewSnippet();
    if (command === "templates") openTemplates();
    if (command === "library") setView("active");
    const entry = entries.find((item) => item.id === id);
    if (!entry || !action) return;
    const menu = button.closest("details");
    if (menu) {
      menu.open = false;
      menu.querySelector("summary").focus();
    }
    cardActions[action]?.(entry, tag);
  }

  for (const panel of [results, inlineReader, mobileReader]) panel.addEventListener("click", actOnSnippet);
  more.addEventListener("click", () => {
    const previous = results.children.length;
    limit += pageSize;
    render();
    results.children[previous]?.querySelector(".block-title")?.focus();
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
  create.addEventListener("click", openNewSnippet);
  element("templates-btn").addEventListener("click", openTemplates);
  element("settings-btn").addEventListener("click", () => openModal("settings-modal"));
  element("loading-signout").addEventListener("click", () => element("logout-btn").click());
  element("clear-filters").addEventListener("click", clearFilters);
  element("export-shortcuts-btn").addEventListener("click", () => exportShortcuts(entries, showNotification));
  search.addEventListener("input", refreshResults);
  sort.addEventListener("change", refreshResults);
  return { setSession: session.setSession };
}
