import { downloadFile } from "./download.js";
import { bindVaultActions } from "./vault-actions.js";
import { createVaultSession } from "./vault-session.js";

export function createVaultUI() {
  const element = (id) => document.getElementById(id);
  let texts = [];
  let viewMode = "active";
  let activeTags = [];
  let captureTarget = null;
  let modal;
  let opener;
  let notificationTimer;

  try {
    if (localStorage.getItem("tv-dark") === "1") document.documentElement.dataset.theme = "dark";
  } catch {
    // The interface still works when browser storage is unavailable.
  }

  const session = createVaultSession({
    onReset() {
      if (modal) closeModal(modal.id, true);
      actions.reset();
      texts = [];
      activeTags = [];
      captureTarget = null;
      searchInput.value = "";
      sortSelect.selectedIndex = 0;
      renderTagChips();
      tagChipsContainer.replaceChildren();
      setViewMode("active");
      updateTrashCount();
      notificationText.textContent = "";
      notification.className = "notification";
      clearTimeout(notificationTimer);
    },
    onItems(items) {
      const focused = document.activeElement;
      texts = items;
      activeTags = activeTags.filter((tag) => getAllTags().includes(tag));
      updateTrashCount();
      renderTagChips();
      displayTexts();
      if (!focused.isConnected) recoverFocus(focused)?.focus({ preventScroll: true });
    },
    onError(message) {
      showNotification(message, "error");
    },
  });

  const actions = bindVaultActions({
    session, getItems: () => texts, openModal, closeModal, notify: showNotification,
  });

  const actionButtons = {
    "edit-btn": actions.openEdit,
    "replace-btn": actions.openReplace,
    "history-btn": actions.openHistory,
    "copy-btn": actions.copy,
    "delete-btn": actions.trash,
    "restore-btn": actions.restore,
    "perm-delete-btn": actions.remove,
  };

  function recoverFocus(button) {
    if (!button) return null;
    if (button.isConnected) return button;
    const id = button.dataset.id;
    if (id) {
      return [...textBlocksContainer.querySelectorAll("button[data-id]")].find((candidate) =>
        candidate.dataset.id === id && candidate.dataset.tag === button.dataset.tag &&
        [...Object.keys(actionButtons), "tag-pin-btn"].some((name) =>
          candidate.classList.contains(name) && button.classList.contains(name)),
      ) ?? element("add-text-btn");
    }
    if (button.classList.contains("tag-chip")) {
      return [...tagChipsContainer.children].find((candidate) => candidate.textContent === button.textContent)
        ?? element("add-text-btn");
    }
    return element("add-text-btn");
  }

  function openModal(id, focusId) {
    opener = document.activeElement;
    modal = element(id);
    modal.querySelector(".modal-error").textContent = "";
    modal.style.display = "flex";
    element("vault-content").inert = true;
    element("app-root").querySelector("header").inert = true;
    (focusId ? element(focusId) : modal.querySelector(".close-btn")).focus();
  }

  function closeModal(id, force = false) {
    if (!modal || modal.id !== id) return;
    if (modal.dataset.saving === "true" && !force) return;
    delete modal.dataset.saving;
    modal.querySelectorAll("button:disabled, input:disabled, textarea:disabled").forEach((control) => {
      control.disabled = false;
    });
    modal.querySelector(".modal-error").textContent = "";
    modal.style.display = "none";
    element("vault-content").inert = false;
    element("app-root").querySelector("header").inert = false;
    if (!force) recoverFocus(opener)?.focus({ preventScroll: true });
    modal = opener = undefined;
  }

  function showNotification(message, type = "success") {
    notificationText.textContent = message;
    notification.className = "notification show " + type;
    clearTimeout(notificationTimer);
    notificationTimer = setTimeout(() => {
      notification.className = "notification";
      notificationText.textContent = "";
    }, 5500);
  }

  element("add-text-btn").addEventListener("click", () => openModal("add-modal", "nickname"));
  document.querySelectorAll(".modal").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog || event.target.closest(".close-btn, [class*='cancel-']")) {
        closeModal(dialog.id);
      }
    });
  });

  document.addEventListener("keydown", (event) => {
    if (modal) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeModal(modal.id);
      } else if (event.key === "Tab") {
        const controls = [...modal.querySelectorAll("button:enabled, input:enabled, textarea:enabled")];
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

    if (!session.current() || captureTarget || event.defaultPrevented || event.repeat ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    const shortcut = formatShortcut(event);
    if (!shortcut) return;
    const matches = texts.filter((item) => !item.deleted && item.shortcut === shortcut);
    if (!matches.length) return;
    event.preventDefault();
    if (matches.length > 1) {
      showNotification("Several snippets use this shortcut. Give them different keys to copy by shortcut.", "warning");
      return;
    }
    actions.copy(matches[0]);
  });

  document.addEventListener("vault-error", (event) => showNotification(event.detail, "error"));
  element("export-shortcuts-btn").addEventListener("click", () => {
    const assigned = texts.filter((entry) => !entry.deleted && entry.shortcut);
    if (!assigned.length) {
      showNotification("No shortcuts assigned.", "warning");
      return;
    }

    const reference = assigned.map((entry) => entry.shortcut + "  " + entry.nickname).join("\n");
    const modifiers = { Ctrl: "^", Alt: "!", Shift: "+", Meta: "#" };
    const script = assigned.flatMap((entry) => {
      const parts = entry.shortcut.split("+");
      const key = parts.pop();
      if (!parts.length || !parts.every((part) => Object.hasOwn(modifiers, part)) ||
        !/^(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Escape|Enter|Tab|Backspace|Delete)$/u.test(key)) return [];
      const escape = String.fromCharCode(96);
      const clipboard = entry.content.replaceAll(escape, escape + escape)
        .replaceAll('"', escape + '"').replaceAll("\r", escape + "r").replaceAll("\n", escape + "n");
      return [
        parts.map((part) => modifiers[part]).join("") + key + "::",
        '  Clipboard := "' + clipboard + '"',
        "  Send, ^v", "  return", "",
      ];
    });
    const guide = ["Browser shortcuts", reference, "", "AutoHotkey v1 for Windows",
      "Review the script below and copy it into a .ahk file. Snippets in the script are plaintext.",
      "Only supported key combinations are included.", ""];
    downloadFile("TextVault-Shortcuts.txt", [...guide, "#NoEnv", "", ...script].join("\n"), "text/plain");
    showNotification("Shortcut guide downloaded.");
  });

  const textBlocksContainer = document.getElementById("text-blocks");
  const notification = document.getElementById("notification");
  const notificationText = document.getElementById("notification-text");
  const searchInput = document.getElementById("search-text");
  const sortSelect = document.getElementById("sort-select");
  const tagsBar = document.getElementById("tags-bar");
  const tagChipsContainer = document.getElementById("tag-chips");
  const trashCountEl = document.getElementById("trash-count");
  const viewActiveBtn = document.getElementById("view-active-btn");
  const viewTrashBtn = document.getElementById("view-trash-btn");

  function applyDarkLabel() {
    const isDark =
      document.documentElement.getAttribute("data-theme") === "dark";
    document.getElementById("dark-toggle-label").textContent = isDark
      ? "Light Mode"
      : "Dark Mode";
  }
  document
    .getElementById("dark-toggle-btn")
    .addEventListener("click", function () {
      const isDark =
        document.documentElement.getAttribute("data-theme") === "dark";
      if (isDark) document.documentElement.removeAttribute("data-theme");
      else document.documentElement.dataset.theme = "dark";
      try {
        localStorage.setItem("tv-dark", isDark ? "0" : "1");
      } catch {
        // The preference remains set for this page.
      }
      applyDarkLabel();
    });
  applyDarkLabel();

  function setViewMode(mode) {
    viewMode = mode;
    viewActiveBtn.setAttribute("aria-pressed", mode === "active");
    viewTrashBtn.setAttribute("aria-pressed", mode === "trash");
    viewActiveBtn.className =
      "btn " + (mode === "active" ? "btn-primary" : "inactive");
    viewTrashBtn.className =
      "btn " + (mode === "trash" ? "btn-primary" : "inactive");
    document.getElementById("controls-row").style.display =
      mode === "active" ? "" : "none";
    tagsBar.style.display = mode === "active" ? "" : "none";
    renderTagChips();
    displayTexts();
  }
  viewActiveBtn.addEventListener("click", function () {
    setViewMode("active");
  });
  viewTrashBtn.addEventListener("click", function () {
    setViewMode("trash");
  });
  document
    .getElementById("trash-toggle-btn")
    .addEventListener("click", function () {
      setViewMode("trash");
      document.querySelector(".main-content").scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });

  function fuzzyMatch(term, text) {
    if (!term) return true;
    term = term.toLowerCase();
    text = text.toLowerCase();
    if (text.includes(term)) return true;
    let ti = 0;
    for (let i = 0; i < text.length && ti < term.length; i++) {
      if (text[i] === term[ti]) ti++;
    }
    return ti === term.length;
  }

  function updateTrashCount() {
    trashCountEl.textContent = texts.filter(function (t) {
      return t.deleted;
    }).length;
  }

  function getAllTags() {
    const set = new Set();
    texts
      .filter((t) => !t.deleted)
      .forEach((t) => (t.tags || []).forEach((tag) => set.add(tag)));
    return Array.from(set).sort();
  }

  function renderTagChips() {
    const allTags = getAllTags();
    if (allTags.length === 0 || viewMode !== "active") {
      tagsBar.style.display = "none";
      return;
    }
    tagsBar.style.display = "";
    tagChipsContainer.innerHTML = "";
    const allChip = document.createElement("button");
    allChip.type = "button";
    allChip.className =
      "tag-chip all-tags-btn" + (activeTags.length === 0 ? " active" : "");
    allChip.setAttribute("aria-pressed", String(activeTags.length === 0));
    allChip.innerHTML = '<i class="fas fa-layer-group" aria-hidden="true"></i> All texts';
    allChip.addEventListener("click", function () {
      activeTags = [];
      renderTagChips();
      displayTexts();
      recoverFocus(allChip)?.focus({ preventScroll: true });
    });
    tagChipsContainer.appendChild(allChip);
    allTags.forEach((tag) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className =
        "tag-chip" + (activeTags.includes(tag) ? " active" : "");
      chip.setAttribute("aria-pressed", String(activeTags.includes(tag)));
      chip.innerHTML = '<i class="fas fa-tag" aria-hidden="true"></i> ' + escapeHtml(tag);
      chip.addEventListener("click", () => {
        if (activeTags.includes(tag))
          activeTags = activeTags.filter((t) => t !== tag);
        else activeTags.push(tag);
        renderTagChips();
        displayTexts();
        recoverFocus(chip)?.focus({ preventScroll: true });
      });
      tagChipsContainer.appendChild(chip);
    });
  }

  function formatShortcut(e) {
    const parts = [];
    if (e.ctrlKey) parts.push("Ctrl");
    if (e.altKey) parts.push("Alt");
    if (e.shiftKey) parts.push("Shift");
    if (e.metaKey) parts.push("Meta");
    const key = e.key;
    if (!parts.length || ["Control", "Alt", "Shift", "Meta", "Escape", "Tab"].includes(key)) return "";
    parts.push(key.length === 1 ? key.toUpperCase() : key);
    return parts.join("+");
  }

  function bindShortcutInput(inputEl, clearBtn) {
    inputEl.addEventListener("focus", function () {
      captureTarget = inputEl;
      inputEl.placeholder = "Press your shortcut now...";
    });
    inputEl.addEventListener("blur", function () {
      captureTarget = null;
      inputEl.placeholder = "Click & press keys...";
    });
    inputEl.addEventListener("keydown", function (e) {
      if (["Tab", "Escape"].includes(e.key)) return;
      e.preventDefault();
      const s = formatShortcut(e);
      if (s) inputEl.value = s;
    });
    clearBtn.addEventListener("click", function () {
      inputEl.value = "";
    });
  }

  bindShortcutInput(
    document.getElementById("shortcut-input"),
    document.getElementById("clear-shortcut-btn"),
  );
  bindShortcutInput(
    document.getElementById("edit-shortcut-input"),
    document.getElementById("edit-clear-shortcut-btn"),
  );

  function getFilteredSorted() {
    const term = searchInput.value.trim();
    const sortBy = sortSelect.value;
    const withIdx = texts.filter(function (t) {
      const inTrash = viewMode === "trash";
      if (!!t.deleted !== inTrash) return false;
      if (inTrash) return true; // no tag/search filtering in trash view
      const ms =
        fuzzyMatch(term, t.nickname) || fuzzyMatch(term, t.content);
      const mt = activeTags.every(function (tag) {
        return (t.tags || []).includes(tag);
      });
      return ms && mt;
    });

    if (viewMode === "trash") {
      withIdx.sort(function (a, b) {
        return (b.deletedAt || 0) - (a.deletedAt || 0);
      });
      return withIdx;
    }

    withIdx.sort(function (a, b) {
      switch (sortBy) {
        case "newest":
          return b.date - a.date;
        case "oldest":
          return a.date - b.date;
        case "az":
          return a.nickname.localeCompare(b.nickname);
        case "za":
          return b.nickname.localeCompare(a.nickname);
        case "longest":
          return b.content.length - a.content.length;
        case "shortest":
          return a.content.length - b.content.length;
      }
      return 0;
    });
    // A pin only applies within the selected tag(s), never globally.
    if (activeTags.length) {
      withIdx.sort(function (a, b) {
        const score = function (t) {
          return activeTags.filter(function (tag) {
            return (t.pinnedTags || []).includes(tag);
          }).length;
        };
        return score(b) - score(a);
      });
    }
    return withIdx;
  }

  function displayTexts() {
    if (texts.length === 0 && viewMode === "active") {
      textBlocksContainer.innerHTML =
        '<div class="empty-state"><i class="fas fa-inbox" aria-hidden="true"></i><h3>Your Text Vault is Empty</h3><p>Start by adding your first text with the Add Text button.</p></div>';
      return;
    }
    textBlocksContainer.innerHTML = "";
    const items = getFilteredSorted();
    if (viewMode === "trash" && items.length === 0) {
      textBlocksContainer.innerHTML = '<p class="empty-state">Trash is empty.</p>';
      return;
    }
    if (items.length === 0) {
      textBlocksContainer.innerHTML =
        '<div class="empty-state"><i class="fas fa-search" aria-hidden="true"></i><h3>No Matching Texts Found</h3><p>Try a different search term or tag</p></div>';
      return;
    }

    const inTrash = viewMode === "trash";

    items.forEach(function (text) {
      const idx = escapeHtml(text.id);
      let preview = text.content;
      const lines = text.content.split("\n");
      if (lines.length > 3)
        preview = lines.slice(0, 3).join("\n") + "\n...";
      else if (text.content.length > 150)
        preview = text.content.substring(0, 150) + "...";

      const dateStr = new Date((inTrash ? text.deletedAt : text.date) ?? Date.now()).toLocaleDateString(
        "en-IN",
        { day: "numeric", month: "short", year: "numeric" },
      );
      const shortcutTag = text.shortcut
        ? '<span class="block-shortcut-tag"><i class="fas fa-keyboard" aria-hidden="true"></i> ' +
          escapeHtml(text.shortcut) +
          "</span>"
        : "";
      const pinnedFor = (text.pinnedTags || []).filter(function (tag) {
        return (text.tags || []).includes(tag);
      });
      const pinnedTag =
        pinnedFor.length && !inTrash
          ? '<span class="pinned-tag"><i class="fas fa-star" aria-hidden="true"></i> Pinned in ' +
            escapeHtml(pinnedFor.join(", ")) +
            "</span>"
          : "";
      const tagTags = (text.tags || [])
        .map(function (tag) {
          const isPinned = (text.pinnedTags || []).includes(tag);
          return (
            '<span class="block-tag"><i class="fas fa-tag" aria-hidden="true"></i> ' +
            escapeHtml(tag) +
            '<button class="tag-pin-btn' +
            (isPinned ? " pinned" : "") +
            '" data-id="' +
            idx +
            '" data-tag="' +
            escapeHtml(tag) +
            '" title="' +
            (isPinned ? "Unpin from " : "Pin in ") +
            escapeHtml(tag) +
            '"><i class="fas fa-star" aria-hidden="true"></i></button>' +
            "</span>"
          );
        })
        .join("");

      const block = document.createElement("div");
      block.className =
        "text-block" + (pinnedFor.length && !inTrash ? " is-pinned" : "");

      let actionsHtml, footerHtml, dateLine;
      if (inTrash) {
        const daysLeft = Math.max(
          0,
          30 -
            Math.floor(
              (Date.now() - (text.deletedAt || Date.now())) / 86400000,
            ),
        );
        dateLine =
          '<div class="block-date"><i class="fas fa-trash" aria-hidden="true" style="margin-right:3px;"></i>Deleted ' +
          dateStr +
          " — auto-removed in " +
          daysLeft +
          " day" +
          (daysLeft === 1 ? "" : "s") +
          "</div>";
        actionsHtml =
          '<div class="block-actions">' +
          '<button class="action-btn restore-btn" data-id="' +
          idx +
          '" title="Restore"><i class="fas fa-trash-restore" aria-hidden="true"></i></button>' +
          '<button class="action-btn perm-delete-btn" data-id="' +
          idx +
          '" title="Delete Forever"><i class="fas fa-times-circle" aria-hidden="true"></i></button>' +
          "</div>";
        footerHtml = "";
      } else {
        dateLine =
          '<div class="block-date"><i class="fas fa-clock" aria-hidden="true" style="margin-right:3px;"></i>' +
          dateStr +
          "</div>";
        actionsHtml =
          '<div class="block-actions">' +
          '<button class="action-btn history-btn" data-id="' +
          idx +
          '" title="Version History"><i class="fas fa-history" aria-hidden="true"></i></button>' +
          '<button class="action-btn edit-btn"    data-id="' +
          idx +
          '" title="Edit"><i class="fas fa-edit" aria-hidden="true"></i></button>' +
          '<button class="action-btn replace-btn" data-id="' +
          idx +
          '" title="Replace Text"><i class="fas fa-exchange-alt" aria-hidden="true"></i></button>' +
          '<button class="action-btn delete-btn"  data-id="' +
          idx +
          '" title="Move to Trash"><i class="fas fa-trash" aria-hidden="true"></i></button>' +
          "</div>";
        footerHtml =
          '<div class="block-footer"><button class="btn copy-btn" data-id="' +
          idx +
          '"><i class="fas fa-copy" aria-hidden="true"></i> Copy Text</button></div>';
      }

      block.innerHTML =
        '<div class="block-header">' +
        '<div class="block-title-area">' +
        '<div class="block-title">' +
        escapeHtml(text.nickname) +
        "</div>" +
        '<div class="block-meta">' +
        pinnedTag +
        shortcutTag +
        tagTags +
        "</div>" +
        dateLine +
        "</div>" +
        actionsHtml +
        "</div>" +
        '<div class="block-content"><div class="preview">' +
        escapeHtml(preview) +
        "</div></div>" +
        footerHtml;
      textBlocksContainer.appendChild(block);
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  textBlocksContainer.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-id]");
    if (!button) return;
    const entry = texts.find((item) => item.id === button.dataset.id);
    if (!entry) return;
    if (button.classList.contains("tag-pin-btn")) {
      actions.togglePin(entry, button.dataset.tag);
      return;
    }
    const name = Object.keys(actionButtons).find((action) => button.classList.contains(action));
    if (name) actionButtons[name](entry);
  });

  searchInput.addEventListener("input", displayTexts);
  sortSelect.addEventListener("change", displayTexts);
  return { setSession: session.setSession };
}
