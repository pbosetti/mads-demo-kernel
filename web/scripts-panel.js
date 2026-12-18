// The "Lua scripts" panel: lists the dashboard's script folders, edits a
// script in CodeMirror and saves it into the guest, where mads-dashboard
// reloads it about a second later.
//
// Access attributes: the installed examples belong to root (0644 in a 0755
// folder, from the MADS package), while the dashboard and the shells run as
// "user". A file the user cannot write is saved through sudo, overwriting it
// in place, so that its owner and mode stay as they were; the panel shows
// both, and checks them again after every save. New files in root's folder
// are created by root (0644), like the installed ones.

const FOLDERS = [
  { id: "installed", title: "Installed examples", dir: "/usr/local/share/mads-dashboard/scripts",
    note: "from the MADS package; root's files, saved with sudo" },
  { id: "siglua", title: "siglua examples", dir: "/home/user/siglua-examples",
    note: "from the siglua repository; the user's own files" },
  { id: "demos", title: "Signal-set demos", dir: "/home/user/siglua-demos",
    note: "the scripts of the signal sets (web/demo/siglua-demos); the user's own files" },
];

const NEW_SCRIPT = (name) => `-- ${name}: a new dashboard script. Run it from the dashboard: right-click a
-- field in Sources, then Run script.
accepts = "number"

function process(x, t)
  return { value = x }
end
`;

// one line per file: path, owner:group, octal mode, w if "user" can write it
const LIST = `for d in "$@"; do
  [ -d "$d" ] || continue
  printf 'D\\t%s\\t%s\\t%s\\t%s\\n' "$d" "$(stat -c %U:%G "$d")" "$(stat -c %a "$d")" "$([ -w "$d" ] && echo w || echo r)"
  for f in "$d"/*.lua; do
    [ -f "$f" ] || continue
    printf 'F\\t%s\\t%s\\t%s\\t%s\\n' "$f" "$(stat -c %U:%G "$f")" "$(stat -c %a "$f")" "$([ -w "$f" ] && echo w || echo r)"
  done
done`;

const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  for (const k of kids) e.append(k);
  return e;
};

export async function startScriptsPanel(vm, { root = document.getElementById("scripts") } = {}) {
  const list = root.querySelector("#script-list");
  const pathEl = root.querySelector("#script-path");
  const attrsEl = root.querySelector("#script-attrs");
  const statusEl = root.querySelector("#script-status");
  const btn = (id) => root.querySelector(`#script-${id}`);

  const say = (msg, state = "") => { statusEl.textContent = msg; statusEl.dataset.state = state; };
  const sh = async (script, args = [], opts = {}) => {
    const r = await vm.exec(opts.sudo ? "sudo" : "sh", [...(opts.sudo ? ["sh"] : []), "-c", script, "sh", ...args],
      { timeout: 20000, ...(opts.input !== undefined ? { input: opts.input } : {}) });
    if (r.exitCode !== 0) throw new Error((r.stderr || r.stdout || `exit ${r.exitCode}`).trim());
    return r.stdout;
  };

  const cm = CodeMirror(root.querySelector("#script-editor"), {
    mode: "lua", theme: "mads", lineNumbers: true, indentUnit: 2, tabSize: 2,
    matchBrackets: true, autoCloseBrackets: true, readOnly: "nocursor",
    value: "-- choose a script on the left",
    extraKeys: { "Ctrl-S": () => save(), "Cmd-S": () => save() },
  });

  let files = new Map();   // path -> {path, folder, owner, mode, writable}
  let dirs = new Map();    // dir -> {owner, mode, writable}
  let current = null;      // the open file
  let saved = "";          // its content as last loaded or saved
  const dirty = () => current && cm.getValue() !== saved;

  async function refresh() {
    const out = await sh(LIST, FOLDERS.map((f) => f.dir));
    files = new Map(); dirs = new Map();
    for (const line of out.split("\n").filter(Boolean)) {
      const [kind, path, owner, mode, w] = line.split("\t");
      if (kind === "D") dirs.set(path, { owner, mode, writable: w === "w" });
      else files.set(path, { path, owner, mode, writable: w === "w",
        folder: FOLDERS.find((f) => path.startsWith(f.dir + "/")) });
    }
    render();
  }

  function render() {
    list.replaceChildren();
    for (const f of FOLDERS) {
      const d = dirs.get(f.dir);
      const group = el("section", { className: "script-folder" },
        el("h3", {}, f.title,
          el("button", { className: "link", textContent: "+ New", title: `New script in ${f.dir}`,
            disabled: !d, onclick: () => create(f) })),
        el("p", { className: "folder-path", title: f.note },
          f.dir, d ? ` (${d.owner} ${d.mode})` : " (not there yet)"));
      const ul = el("ul");
      for (const file of [...files.values()].filter((x) => x.folder === f)) {
        const name = file.path.slice(f.dir.length + 1);
        const li = el("li", {},
          el("button", {
            className: "file" + (current?.path === file.path ? " current" : ""),
            onclick: () => open(file.path),
            title: `${file.path}\n${file.owner}, mode ${file.mode}${file.writable ? "" : " (saved with sudo)"}`,
          }, el("span", { className: "name", textContent: name + (current?.path === file.path && dirty() ? " •" : "") }),
            el("span", { className: "attrs", textContent: `${file.owner} ${file.mode}${file.writable ? "" : " 🔒"}` })));
        ul.append(li);
      }
      group.append(ul);
      list.append(group);
    }
  }

  function showAttrs(file) {
    pathEl.textContent = file ? file.path : "";
    attrsEl.textContent = file
      ? `${file.owner}, mode ${file.mode}` + (file.writable ? ", writable by user" : ", root's: saved with sudo")
      : "";
    attrsEl.dataset.ro = file && !file.writable ? "1" : "";
  }

  function updateButtons() {
    btn("save").disabled = !current || !dirty();
    btn("revert").disabled = !current || !dirty();
    btn("download").disabled = !current;
  }

  async function open(path) {
    if (dirty() && !confirm(`Discard the changes to ${current.path}?`)) return;
    const file = files.get(path);
    if (!file) return;
    try {
      const text = await sh('cat "$1"', [path]);
      current = file; saved = text;
      cm.setOption("readOnly", false);
      cm.setValue(text); cm.clearHistory(); cm.focus();
      showAttrs(file); say("");
    } catch (e) { say(`Cannot read ${path}: ${e.message}`, "err"); }
    render(); updateButtons();
  }

  async function save() {
    if (!current || !dirty()) return;
    const file = current, text = cm.getValue();
    const before = `${file.owner} ${file.mode}`;
    say("Saving…");
    try {
      // cat > file truncates and rewrites it in place: owner and mode stay
      await sh('cat > "$1"', [file.path], { input: text, sudo: !file.writable });
      saved = text;
      await refresh();
      current = files.get(file.path) ?? file;
      const after = `${current.owner} ${current.mode}`;
      showAttrs(current);
      if (after !== before) say(`Saved, but the attributes changed: ${before} → ${after}.`, "err");
      else say(`Saved ${text.length} bytes${file.writable ? "" : " with sudo"}, ${after} kept. ` +
        "The dashboard reloads it in about a second and restarts its runs.", "ok");
    } catch (e) { say(`Not saved: ${e.message}`, "err"); }
    render(); updateButtons();
  }

  async function create(folder) {
    let name = prompt(`New script in ${folder.dir} (a file name, .lua added if missing):`, "my_script.lua");
    if (!name) return;
    name = name.trim();
    if (!name.endsWith(".lua")) name += ".lua";
    if (!/^[A-Za-z0-9_.-]+\.lua$/.test(name)) { say("Use letters, digits, _ . - in the name.", "err"); return; }
    const path = `${folder.dir}/${name}`;
    if (files.has(path)) { say(`${path} exists already.`, "err"); return; }
    const d = dirs.get(folder.dir);
    say(`Creating ${path}…`);
    try {
      // root's folder: created by root, mode 0644 like the installed scripts
      await sh('umask 022; cat > "$1"', [path], { input: NEW_SCRIPT(name.replace(/\.lua$/, "")), sudo: !d?.writable });
      await refresh();
      await open(path);
      say(`Created ${path} (${files.get(path)?.owner} ${files.get(path)?.mode}).`, "ok");
    } catch (e) { say(`Not created: ${e.message}`, "err"); }
  }

  function download() {
    if (!current) return;
    const a = el("a", {
      href: URL.createObjectURL(new Blob([cm.getValue()], { type: "text/x-lua" })),
      download: current.path.split("/").pop(),
    });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  cm.on("change", () => { updateButtons(); if (current) render(); });
  btn("save").onclick = save;
  btn("revert").onclick = () => { if (current) { cm.setValue(saved); say("Reverted to the saved file."); updateButtons(); render(); } };
  btn("download").onclick = download;
  btn("refresh").onclick = () => refresh().catch((e) => say(e.message, "err"));
  addEventListener("beforeunload", (e) => { if (dirty()) e.preventDefault(); });

  // the siglua folder is made by start-dashboard.sh: wait for it
  for (let i = 0; i < 120; i++) {
    await refresh();
    if (FOLDERS.every((f) => dirs.has(f.dir))) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  root.classList.add("ready");
  updateButtons();
  return { refresh, open, save, editor: cm };
}
