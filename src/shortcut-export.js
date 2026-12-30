import { downloadFile } from "./download.js";

export function exportShortcuts(entries, notify) {
  const assigned = entries.filter((entry) => !entry.deleted && entry.shortcut);
  if (!assigned.length) {
    notify("No shortcuts assigned.", "warning");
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
  notify("Shortcut guide downloaded.");
}
