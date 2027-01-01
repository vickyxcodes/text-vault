const parse = (value) => value.split(",").map((tag) => tag.trim()).filter(Boolean);

export function createTagInput(input, getTags) {
  const chips = document.createElement("div");
  chips.className = "editor-tags";
  const field = document.createElement("div");
  field.className = "tag-entry";
  input.before(chips, field);
  field.append(input);

  const choices = document.createElement("div");
  choices.className = "tag-suggestions";
  choices.id = input.id + "-suggestions";
  choices.setAttribute("role", "listbox");
  choices.setAttribute("aria-label", "Existing tags");
  field.append(choices);
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", choices.id);
  input.autocomplete = "off";

  let tags = [];
  let matches = [];
  let active = -1;
  const read = () => [...new Set([...tags, ...parse(input.value)])];

  function drawChips() {
    chips.hidden = !tags.length;
    chips.replaceChildren(...tags.map((tag) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tag-chip";
      button.textContent = tag + " ×";
      button.setAttribute("aria-label", "Remove tag " + tag);
      button.addEventListener("click", () => {
        tags = tags.filter((item) => item !== tag);
        drawChips();
        input.focus();
        suggest();
      });
      return button;
    }));
  }

  function close() {
    matches = [];
    active = -1;
    choices.hidden = true;
    choices.replaceChildren();
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }

  function set(next = []) {
    tags = [...new Set(next)];
    input.value = "";
    drawChips();
    close();
  }

  function segment() {
    const value = input.value;
    const caret = input.selectionStart ?? value.length;
    const start = caret === 0 ? 0 : value.lastIndexOf(",", caret - 1) + 1;
    const separator = value.indexOf(",", caret);
    const end = separator === -1 ? value.length : separator;
    return { before: parse(value.slice(0, start)), query: value.slice(start, end).trim(), after: parse(value.slice(end)) };
  }

  function choose(tag) {
    const { before, after } = segment();
    set([...tags, ...before, tag, ...after]);
    input.focus();
  }

  function suggest() {
    const { before, query, after } = segment();
    const selected = new Set([...tags, ...before, ...after]);
    const search = query.toLocaleLowerCase();
    close();
    matches = getTags().filter((tag) => !selected.has(tag) && tag.toLocaleLowerCase().includes(search)).slice(0, 8);
    if (!matches.length) return;
    choices.replaceChildren(...matches.map((tag, index) => {
      const option = document.createElement("div");
      option.id = choices.id + "-" + index;
      option.textContent = tag;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");
      option.addEventListener("click", () => choose(tag));
      return option;
    }));
    choices.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }

  choices.addEventListener("mousedown", (event) => event.preventDefault());
  for (const event of ["focus", "input", "click"]) input.addEventListener(event, suggest);
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Escape" && !choices.hidden) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (choices.hidden) suggest();
      if (!matches.length) return;
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      active = active < 0 && step < 0 ? matches.length - 1 : (active + step + matches.length) % matches.length;
      for (const [index, option] of Array.from(choices.children).entries()) {
        option.setAttribute("aria-selected", String(index === active));
      }
      const option = choices.children[active];
      input.setAttribute("aria-activedescendant", option.id);
      option.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && (active >= 0 || input.value.trim())) {
      event.preventDefault();
      if (active >= 0) choose(matches[active]);
      else set(read());
    }
  });

  set();
  return { read, set, close };
}
