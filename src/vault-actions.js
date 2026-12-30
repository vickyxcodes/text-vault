import { downloadFile } from "./download.js";
import { LIMITS, normalizeSnippet, parseBackup, withHistory } from "./schema.js";

export function bindVaultActions({ session, getItems, openModal, closeModal, notify }) {
  const element = (id) => document.getElementById(id);
  let editing;
  let replacing;
  let viewingHistory;

  function fields(prefix) {
    const id = (name) => element(prefix + name);
    return {
      nickname: id("nickname").value.trim(),
      content: id("content").value,
      shortcut: id("shortcut-input").value.trim(),
      tags: [...new Set(id(prefix ? "tags" : "tags-input").value.split(",").map((tag) => tag.trim()).filter(Boolean))],
    };
  }

  function clearDraft() {
    for (const id of ["nickname", "content", "tags-input", "shortcut-input"]) element(id).value = "";
  }

  function ensureShortcut(shortcut, id) {
    if (!shortcut) return;
    if (getItems().some((entry) => entry.id !== id && !entry.deleted && entry.shortcut === shortcut)) {
      throw new Error("This shortcut already belongs to an active snippet.");
    }
  }

  function modalWrite(modalId, work, success) {
    const modal = element(modalId);
    const status = modal.querySelector(".modal-error");
    const controls = [...modal.querySelectorAll("button, input, textarea")];
    if (modal.dataset.saving === "true") return;
    modal.dataset.saving = "true";
    status.textContent = "";
    controls.forEach((control) => { control.disabled = true; });
    const active = session.current();

    session.write(work, () => {
      if (modalId === "add-modal") clearDraft();
      delete modal.dataset.saving;
      closeModal(modalId);
      notify(success);
    }, (message) => {
      status.textContent = message;
    }).finally(() => {
      if (session.current() !== active) return;
      delete modal.dataset.saving;
      controls.forEach((control) => { control.disabled = false; });
      if (status.textContent && modal.style.display === "flex") {
        modal.querySelector("[data-primary-action]")?.focus();
      }
    });
  }

  function saveText() {
    const values = fields("");
    modalWrite("add-modal", (store) => {
      ensureShortcut(values.shortcut);
      return store.create(normalizeSnippet(values));
    }, "Text saved.");
  }

  function openEdit(entry) {
    editing = entry;
    element("edit-nickname").value = entry.nickname;
    element("edit-content").value = entry.content;
    element("edit-tags").value = entry.tags.join(", ");
    element("edit-shortcut-input").value = entry.shortcut;
    openModal("edit-modal", "edit-nickname");
  }

  function saveEdit() {
    if (!editing) return;
    const entry = editing;
    const values = fields("edit-");
    values.pinnedTags = entry.pinnedTags.filter((tag) => values.tags.includes(tag));
    const changed = values.nickname !== entry.nickname || values.content !== entry.content;
    const changes = changed ? withHistory(entry, values) : values;
    modalWrite("edit-modal", (store) => {
      ensureShortcut(values.shortcut, entry.id);
      return store.change(entry, changes);
    }, "Text updated.");
  }

  function openReplace(entry) {
    replacing = entry;
    element("replace-this").value = "";
    element("with-this").value = "";
    element("replace-preview").textContent = entry.content;
    openModal("replace-modal", "replace-this");
  }

  function executeReplace() {
    if (!replacing) return;
    const entry = replacing;
    const needle = element("replace-this").value;
    const replacement = element("with-this").value;
    modalWrite("replace-modal", (store) => {
      if (!needle || !entry.content.includes(needle)) {
        throw new Error("Enter text that appears in this snippet.");
      }
      const content = entry.content.replaceAll(needle, () => replacement);
      return store.change(entry, withHistory(entry, { content }));
    }, "Text replaced.");
  }

  function change(entry, changes, message) {
    return session.write((store) => store.change(entry, changes), () => notify(message));
  }

  function trash(entry) {
    if (confirm("Move this snippet to Trash? You can restore it within 30 days.")) {
      change(entry, { deleted: true, deletedAt: Date.now() }, "Moved to Trash.");
    }
  }

  function restore(entry) {
    session.write((store) => {
      ensureShortcut(entry.shortcut, entry.id);
      return store.change(entry, { deleted: false, deletedAt: null });
    }, () => notify("Restored from Trash."));
  }

  function remove(entry) {
    if (confirm("Permanently delete this snippet? This cannot be undone.")) {
      session.write((store) => store.remove(entry), () => notify("Permanently deleted."));
    }
  }

  function toggleFavorite(entry) {
    const favorite = !entry.favorite;
    change(entry, { favorite }, favorite ? "Added to favorites." : "Removed from favorites.");
  }

  function togglePin(entry, tag) {
    const pinned = entry.pinnedTags.includes(tag);
    const pinnedTags = pinned ? entry.pinnedTags.filter((item) => item !== tag) : [...entry.pinnedTags, tag];
    change(entry, { pinnedTags }, pinned ? "Tag unpinned." : "Tag pinned.");
  }

  async function copy(entry) {
    const active = session.current();
    try {
      await navigator.clipboard.writeText(entry.content);
      if (session.current() === active) notify("Text copied.");
      return session.current() === active;
    } catch {
      if (session.current() === active) notify("Could not access the clipboard.", "error");
      return false;
    }
  }

  function openHistory(entry) {
    viewingHistory = entry;
    const body = element("history-body");
    body.replaceChildren();
    if (!entry.history.length) {
      body.textContent = "Previous versions appear here after you edit or replace a snippet.";
    }
    entry.history.forEach((version, index) => {
      const item = document.createElement("div");
      item.className = "history-item";
      const date = document.createElement("div");
      date.className = "hist-date";
      date.textContent = new Date(version.date).toLocaleString() + " · " + version.nickname;
      const preview = document.createElement("div");
      preview.className = "hist-preview";
      preview.textContent = version.content;
      const restoreButton = document.createElement("button");
      restoreButton.className = "btn btn-info";
      restoreButton.textContent = "Restore this version";
      restoreButton.dataset.primaryAction = "";
      restoreButton.addEventListener("click", () => restoreVersion(index));
      item.append(date, preview, restoreButton);
      body.append(item);
    });
    openModal("history-modal");
  }

  function restoreVersion(index) {
    if (!viewingHistory || !confirm("Restore this version? The current text will be saved in history.")) return;
    const entry = viewingHistory;
    const { nickname, content } = entry.history[index];
    modalWrite("history-modal", (store) => store.change(entry, withHistory(entry, { nickname, content })),
      "Version restored.");
  }

  function backup() {
    const texts = getItems().map((entry) => normalizeSnippet(entry));
    const date = new Date().toISOString().slice(0, 10);
    downloadFile("TextVault-Backup-" + date + ".json", JSON.stringify({ version: 1, texts }), "application/json");
    notify("Backup downloaded.");
  }

  function importBackup() {
    const active = session.current();
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = ".json,application/json";
    picker.addEventListener("change", async () => {
      const file = picker.files[0];
      if (!file || session.current() !== active) return;
      let entries;
      try {
        if (file.size > LIMITS.importBytes) throw new Error("Backups must be 4 MiB or smaller.");
        entries = parseBackup(JSON.parse(await file.text()));
      } catch (error) {
        if (session.current() === active) notify(
          error instanceof SyntaxError ? "Could not read this JSON backup." : error.message, "error",
        );
        return;
      }
      if (session.current() !== active) return;
      if (entries.length === 0) {
        notify("This backup contains no snippets.", "warning");
        return;
      }
      if (!confirm("Import " + entries.length + " snippets? Your current snippets will be kept.")) return;
      element("restore-btn").disabled = true;
      const assigned = new Set(getItems().filter((entry) => !entry.deleted && entry.shortcut).map((entry) => entry.shortcut));
      let cleared = 0;
      for (const entry of entries) {
        if (!entry.deleted && entry.shortcut) {
          if (assigned.has(entry.shortcut)) {
            entry.shortcut = "";
            cleared += 1;
          } else {
            assigned.add(entry.shortcut);
          }
        }
      }
      await session.write((store) => store.importEntries(entries), () =>
        notify(cleared ? "Backup imported. Duplicate shortcuts were cleared." : "Backup imported."));
      if (session.current() === active) element("restore-btn").disabled = false;
    }, { once: true });
    picker.click();
  }

  element("save-btn").addEventListener("click", saveText);
  element("save-edit-btn").addEventListener("click", saveEdit);
  element("execute-replace-btn").addEventListener("click", executeReplace);
  element("backup-btn").addEventListener("click", backup);
  element("restore-btn").addEventListener("click", importBackup);

  return {
    openEdit, openReplace, openHistory, copy, trash, restore, remove, togglePin, toggleFavorite,
    reset() {
      editing = replacing = viewingHistory = undefined;
      clearDraft();
      element("restore-btn").disabled = false;
      for (const id of ["edit-nickname", "edit-content", "edit-tags", "edit-shortcut-input", "replace-this", "with-this"]) {
        element(id).value = "";
      }
      element("replace-preview").textContent = "";
      element("history-body").replaceChildren();
    },
  };
}
