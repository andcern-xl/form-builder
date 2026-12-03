import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const cfg = window.FORMS_CONFIG || {};
const configured = cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes("YOUR-");
const sb = configured ? createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;
const app = document.getElementById("app");
const topbar = document.getElementById("top");
let session = null;
let builderOk = null;

/* ---------- tiny helpers ---------- */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "html") el.innerHTML = v; // static markup only, never user data
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value") el.value = v;
    else if (k === "checked" || k === "selected" || k === "disabled" || k === "required") el[k] = !!v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
const ICON = {
  copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>',
};
const iconBtn = (name, title, onclick) => h("button", { class: "icon", title, "aria-label": title, html: ICON[name], onclick, type: "button" });
let toastTimer;
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}
const uid = () => Math.random().toString(36).slice(2, 10);
const fmtDate = (s) => new Date(s).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const formUrl = (slug) => `${location.origin}/f/${slug}`;
function render(...nodes) { app.replaceChildren(...nodes); window.scrollTo(0, 0); }

/* ---------- question types ---------- */
const TYPES = [
  ["short", "Short answer"], ["paragraph", "Paragraph"], ["choice", "Multiple choice"],
  ["checkbox", "Checkboxes"], ["dropdown", "Dropdown"], ["scale", "Linear scale"],
  ["email", "Email"], ["number", "Number"], ["date", "Date"], ["time", "Time"],
  ["section", "Title and description"],
];
const HAS_OPTIONS = new Set(["choice", "checkbox", "dropdown"]);
function newQuestion(type = "choice") {
  const q = { id: uid(), type, title: "", description: "", required: false };
  if (HAS_OPTIONS.has(type)) q.options = ["Option 1"];
  if (type === "scale") Object.assign(q, { min: 1, max: 5, minLabel: "", maxLabel: "" });
  return q;
}
function retype(q, type) {
  q.type = type;
  if (HAS_OPTIONS.has(type) && !q.options?.length) q.options = ["Option 1"];
  if (!HAS_OPTIONS.has(type)) { delete q.options; delete q.other; }
  if (type === "dropdown") delete q.other;
  if (type === "scale" && q.min == null) Object.assign(q, { min: 1, max: 5, minLabel: "", maxLabel: "" });
  if (type === "section") q.required = false;
}

/* ---------- routing ---------- */
function go(path) { history.pushState({}, "", path); route(); }
window.addEventListener("popstate", route);
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-link]");
  if (a && !e.metaKey && !e.ctrlKey) { e.preventDefault(); go(a.getAttribute("href")); }
});

function route() {
  if (!configured) return showSetup();
  const p = location.pathname.replace(/\/+$/, "") || "/";
  let m;
  if (p === "/auth/confirm") return confirmSignIn();
  if ((m = p.match(/^\/f\/([\w-]+)$/))) return showFill(m[1]);
  topbar.hidden = false;
  if (!session) return showSignIn();
  if (builderOk === false) return showNotBuilder();
  if ((m = p.match(/^\/edit\/([\w-]+)$/))) return showEditor(m[1]);
  return showDash();
}

function renderWho() {
  const who = document.getElementById("who");
  who.replaceChildren();
  if (session) who.append(
    h("span", { class: "muted small", text: session.user.email }),
    h("button", { class: "btn ghost sm", text: "Sign out", onclick: async () => { await sb.auth.signOut(); go("/"); } }),
  );
}

/* ---------- setup / sign in ---------- */
function showSetup() {
  topbar.hidden = true;
  render(h("div", { class: "hero" }, h("div", { class: "card" },
    h("h1", { text: "Almost there" }),
    h("p", { class: "muted", text: "Add the Supabase URL and anon key to config.js, then reload." }))));
}

function showSignIn() {
  topbar.hidden = true;
  const email = h("input", { type: "email", class: "boxed", placeholder: "you@example.com", required: true, autocomplete: "email" });
  const msg = h("p", { class: "muted small" });
  const btn = h("button", { class: "btn primary", type: "submit", text: "Email me a sign-in link" });
  const form = h("form", { onsubmit: async (e) => {
    e.preventDefault(); btn.disabled = true; msg.textContent = "Sending…";
    localStorage.setItem("forms_next", location.pathname.startsWith("/edit/") ? location.pathname : "/");
    const { error } = await sb.auth.signInWithOtp({
      email: email.value.trim().toLowerCase(),
      options: { emailRedirectTo: location.origin + "/auth/confirm", shouldCreateUser: false },
    });
    btn.disabled = false;
    msg.textContent = error ? (/signups? not allowed|not found|invitation/i.test(error.message) ? "This email can't sign in here." : error.message) : "Check your inbox for the sign-in link.";
  } }, email, h("div", { style: "height:14px" }), btn, msg);
  render(h("div", { class: "hero" }, h("div", { class: "card" },
    h("a", { class: "brand", href: "https://agentcasper.work", style: "margin-bottom:18px" },
      h("span", { html: document.querySelector(".ghost-logo").outerHTML }), "Forms"),
    h("h1", { text: "Sign in" }),
    h("p", { class: "muted", text: "Build forms, share a link, and collect answers in one place." }),
    form)));
}

function showNotBuilder() {
  render(h("div", { class: "narrow pad" }, h("div", { class: "card" },
    h("h2", { text: "You're signed in, but can't build forms yet" }),
    h("p", { class: "muted", text: `${session.user.email} isn't on the builders list. Ask the owner to add it.` }))));
}

/* ---------- dashboard ---------- */
async function showDash() {
  render(h("p", { class: "muted center pad", text: "Loading your forms…" }));
  const { data, error } = await sb.rpc("fb_my_forms");
  if (error) return render(h("p", { class: "center pad", text: error.message }));
  const create = async () => {
    const { data: newId, error } = await sb.rpc("fb_create_form", { p_title: "Untitled form", p_questions: [newQuestion("short")] });
    if (error) return toast(error.message);
    go(`/edit/${newId}`);
  };
  render(h("div", { class: "wrap" },
    h("div", { class: "dash-top" },
      h("div", {}, h("h1", { text: "Your forms" }), h("p", { class: "muted", style: "margin:0", text: `${data.length} form${data.length === 1 ? "" : "s"}` })),
      h("button", { class: "btn primary", text: "+ New form", onclick: create })),
    data.length
      ? h("div", { class: "grid" }, data.map((f) => h("a", { class: "tile", href: `/edit/${f.id}`, "data-link": true },
          h("div", {}, f.is_open ? h("span", { class: "tag live", text: "Accepting responses" }) : h("span", { class: "tag", text: "Draft / closed" })),
          h("b", { text: f.title || "Untitled form" }),
          h("div", { class: "meta" },
            h("span", { text: `${f.response_count} response${f.response_count == 1 ? "" : "s"}` }),
            h("span", { text: new Date(f.updated_at).toLocaleDateString() })))))
      : h("div", { class: "card center", style: "padding:48px" },
          h("h2", { text: "No forms yet" }),
          h("p", { class: "muted", text: "Create your first form and share the link." }),
          h("button", { class: "btn primary", text: "+ New form", onclick: create }))));
}

/* ---------- editor ---------- */
let form = null;
let saveTimer = null;
let savedEl = null;
function setSaved(t) { if (savedEl) savedEl.textContent = t; }
function queueSave() {
  setSaved("Saving…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 600);
}
async function saveNow() {
  clearTimeout(saveTimer);
  if (!form) return;
  const { title, description, questions, settings, is_open } = form;
  const { error } = await sb.rpc("fb_save_form", { p_id: form.id, p_title: title, p_description: description, p_questions: questions, p_settings: settings, p_is_open: is_open });
  setSaved(error ? "Not saved" : "Saved");
  if (error) toast(error.message);
}
window.addEventListener("beforeunload", (e) => { if (saveTimer && savedEl?.textContent === "Saving…") { saveNow(); e.preventDefault(); } });

async function showEditor(id, tab = "questions") {
  render(h("p", { class: "muted center pad", text: "Loading form…" }));
  if (!/^[0-9a-f-]{36}$/i.test(id)) return render(h("p", { class: "center pad", text: "Form not found." }));
  const { data, error } = await sb.rpc("fb_get_form", { p_id: id });
  if (error || !data) return render(h("p", { class: "center pad", text: error?.message || "Form not found." }));
  form = data;
  form.settings ||= {};
  savedEl = h("span", { class: "saved", text: "Saved" });
  const body = h("div", { class: "narrow editor" });
  const tabs = {};
  const publishBtn = h("button", { class: "btn sm" });
  const paintPublish = () => {
    publishBtn.className = form.is_open ? "btn outline sm" : "btn primary sm";
    publishBtn.textContent = form.is_open ? "Published ✓" : "Publish";
    publishBtn.title = form.is_open ? "Accepting responses. Click to stop." : "Start accepting responses";
  };
  publishBtn.onclick = async () => {
    form.is_open = !form.is_open; paintPublish(); await saveNow();
    if (form.is_open) { await navigator.clipboard?.writeText(formUrl(form.slug)).catch(() => {}); toast("Published. Link copied."); }
    else toast("Stopped accepting responses");
  };
  paintPublish();
  const show = (name) => {
    for (const [k, b] of Object.entries(tabs)) b.classList.toggle("on", k === name);
    body.replaceChildren();
    if (name === "questions") paintQuestions(body);
    if (name === "responses") paintResponses(body);
    if (name === "settings") paintSettings(body, paintPublish);
  };
  for (const [k, label] of [["questions", "Questions"], ["responses", "Responses"], ["settings", "Settings"]])
    tabs[k] = h("button", { text: label, onclick: () => show(k) });
  render(
    h("div", { class: "edbar" }, h("div", { class: "wrap" },
      h("a", { class: "icon", href: "/", "data-link": true, title: "All forms", html: ICON.back }),
      savedEl,
      h("div", { class: "tabs" }, Object.values(tabs)),
      iconBtn("eye", "Preview", () => window.open(formUrl(form.slug), "_blank")),
      iconBtn("link", "Copy link", async () => {
        await navigator.clipboard.writeText(formUrl(form.slug));
        toast(form.is_open ? "Link copied" : "Link copied. Publish the form so people can answer.");
      }),
      publishBtn)),
    body);
  show(tab);
}

function paintQuestions(body) {
  const list = h("div");
  const head = h("div", { class: "card head" },
    h("input", { type: "text", class: "qtitle", style: "font-size:28px !important;font-weight:600", value: form.title, placeholder: "Form title",
      oninput: (e) => { form.title = e.target.value; queueSave(); } }),
    h("textarea", { rows: 1, value: form.description, placeholder: "Form description",
      oninput: (e) => { form.description = e.target.value; queueSave(); } }));
  const repaint = () => { list.replaceChildren(...form.questions.map((q, i) => questionCard(q, i, repaint))); };
  repaint();
  const addbar = h("div", { class: "addbar" },
    h("button", { class: "btn outline", text: "+ Add question", onclick: () => { form.questions.push(newQuestion("choice")); repaint(); queueSave(); focusLast(list); } }),
    h("button", { class: "btn ghost", text: "+ Add title & description", onclick: () => { form.questions.push(newQuestion("section")); repaint(); queueSave(); focusLast(list); } }));
  body.append(head, list, addbar);
  enableDrag(list, repaint);
}
function focusLast(list) { list.lastElementChild?.querySelector("input")?.focus(); list.lastElementChild?.scrollIntoView({ behavior: "smooth", block: "center" }); }

function questionCard(q, i, repaint) {
  const qs = form.questions;
  const move = (d) => { const j = i + d; if (j < 0 || j >= qs.length) return; [qs[i], qs[j]] = [qs[j], qs[i]]; repaint(); queueSave(); };
  const typeSel = h("select", { onchange: (e) => { retype(q, e.target.value); repaint(); queueSave(); } },
    TYPES.map(([v, label]) => h("option", { value: v, selected: q.type === v, text: label })));
  const isSection = q.type === "section";
  const card = h("div", { class: "card", "data-i": i },
    h("span", { class: "handle", title: "Drag to reorder", text: "⋮⋮⋮" }),
    h("div", { class: "q-top" },
      h("input", { type: "text", class: "qtitle", value: q.title, placeholder: isSection ? "Section title" : "Question",
        oninput: (e) => { q.title = e.target.value; queueSave(); } }),
      typeSel),
    h("textarea", { rows: 1, class: "small", value: q.description || "", placeholder: "Description (optional)",
      oninput: (e) => { q.description = e.target.value; queueSave(); } }),
    h("div", { style: "margin-top:12px" }, questionBody(q, repaint)),
    h("div", { class: "q-foot" },
      iconBtn("up", "Move up", () => move(-1)),
      iconBtn("down", "Move down", () => move(1)),
      iconBtn("copy", "Duplicate", () => { qs.splice(i + 1, 0, { ...structuredClone(q), id: uid() }); repaint(); queueSave(); }),
      iconBtn("trash", "Delete", () => { qs.splice(i, 1); repaint(); queueSave(); }),
      !isSection && h("span", { class: "sep" }),
      !isSection && h("label", { class: "switch" }, "Required",
        h("input", { type: "checkbox", checked: q.required, onchange: (e) => { q.required = e.target.checked; queueSave(); } }))));
  return card;
}

function questionBody(q, repaint) {
  const line = (t) => h("div", { class: "preview-line", text: t });
  switch (q.type) {
    case "short": return line("Short answer text");
    case "paragraph": return line("Long answer text");
    case "email": return line("name@example.com");
    case "number": return line("Number");
    case "date": return line("Day, month, year");
    case "time": return line("Time");
    case "section": return null;
    case "scale": {
      const nums = (from, to, cur, set) => h("select", { onchange: (e) => { set(+e.target.value); queueSave(); } },
        Array.from({ length: to - from + 1 }, (_, k) => from + k).map((n) => h("option", { value: n, selected: n === cur, text: n })));
      return h("div", { class: "scale-cfg" },
        nums(0, 1, q.min, (v) => (q.min = v)), h("span", { text: "to" }), nums(2, 10, q.max, (v) => (q.max = v)),
        h("span", { class: "muted small", text: `${q.min} label` }), h("span"),
        h("input", { type: "text", value: q.minLabel, placeholder: "Label (optional)", oninput: (e) => { q.minLabel = e.target.value; queueSave(); } }),
        h("span", { class: "muted small", text: `${q.max} label` }), h("span"),
        h("input", { type: "text", value: q.maxLabel, placeholder: "Label (optional)", oninput: (e) => { q.maxLabel = e.target.value; queueSave(); } }));
    }
    default: {
      const wrap = h("div");
      const markClass = q.type === "choice" ? "mark radio" : q.type === "checkbox" ? "mark check" : "mark num";
      const rows = () => {
        wrap.replaceChildren(
          ...q.options.map((opt, k) => h("div", { class: "opt" },
            h("span", { class: markClass, text: q.type === "dropdown" ? `${k + 1}.` : "" }),
            h("input", { type: "text", value: opt, placeholder: `Option ${k + 1}`,
              oninput: (e) => { q.options[k] = e.target.value; queueSave(); },
              onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); q.options.splice(k + 1, 0, ""); rows(); queueSave(); wrap.querySelectorAll(".opt input")[k + 1]?.focus(); } } }),
            q.options.length > 1 && iconBtn("x", "Remove option", () => { q.options.splice(k, 1); rows(); queueSave(); }))),
          q.other && h("div", { class: "opt" }, h("span", { class: markClass }), h("span", { class: "muted", style: "flex:1", text: "Other…" }),
            iconBtn("x", "Remove Other", () => { q.other = false; rows(); queueSave(); })),
          h("div", {},
            h("button", { class: "add-opt", type: "button", text: "Add option", onclick: () => { q.options.push(`Option ${q.options.length + 1}`); rows(); queueSave(); const ins = wrap.querySelectorAll(".opt input"); ins[ins.length - 1]?.select(); } }),
            q.type !== "dropdown" && !q.other && h("span", { class: "muted small" }, " or ",
              h("button", { class: "add-opt", style: "padding-left:0", type: "button", text: "add \"Other\"", onclick: () => { q.other = true; rows(); queueSave(); } }))));
      };
      rows();
      return wrap;
    }
  }
}

function enableDrag(list, repaint) {
  let from = null;
  list.addEventListener("mousedown", (e) => { const c = e.target.closest(".card"); if (c) c.draggable = !!e.target.closest(".handle"); });
  list.addEventListener("dragstart", (e) => { const c = e.target.closest(".card"); from = +c.dataset.i; c.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; });
  list.addEventListener("dragover", (e) => {
    e.preventDefault();
    list.querySelectorAll(".drop-before").forEach((c) => c.classList.remove("drop-before"));
    const c = e.target.closest(".card"); if (c) c.classList.add("drop-before");
  });
  list.addEventListener("drop", (e) => {
    e.preventDefault();
    const c = e.target.closest(".card"); if (!c || from == null) return;
    let to = +c.dataset.i; const [q] = form.questions.splice(from, 1);
    if (from < to) to -= 1;
    form.questions.splice(to, 0, q); from = null; repaint(); queueSave();
  });
  list.addEventListener("dragend", () => { from = null; list.querySelectorAll(".card").forEach((c) => { c.classList.remove("dragging", "drop-before"); c.draggable = false; }); });
}

function paintSettings(body, paintPublish) {
  const s = form.settings;
  const sw = (label, checked, on) => h("label", { class: "switch" }, h("input", { type: "checkbox", checked, onchange: (e) => on(e.target.checked) }), label);
  body.append(
    h("div", { class: "card" },
      h("h2", { text: "Responses" }),
      h("div", { style: "display:grid;gap:14px;margin-top:14px" },
        sw("Accepting responses", form.is_open, async (v) => { form.is_open = v; paintPublish(); await saveNow(); }),
        sw("Limit to one response per browser", !!s.once, (v) => { s.once = v; queueSave(); }))),
    h("div", { class: "card" },
      h("h2", { text: "Confirmation message" }),
      h("p", { class: "muted small", text: "Shown after someone submits." }),
      h("textarea", { class: "boxed", rows: 3, value: s.confirmation || "", placeholder: "Your response has been recorded.",
        oninput: (e) => { s.confirmation = e.target.value; queueSave(); } })),
    h("div", { class: "card" },
      h("h2", { text: "Share" }),
      h("div", { class: "row", style: "margin-top:10px" },
        h("input", { type: "text", class: "boxed", readonly: true, value: formUrl(form.slug), style: "flex:1;min-width:220px", onclick: (e) => e.target.select() }),
        h("button", { class: "btn outline sm", text: "Copy", onclick: async () => { await navigator.clipboard.writeText(formUrl(form.slug)); toast("Link copied"); } }))),
    h("div", { class: "card" },
      h("h2", { text: "Delete form" }),
      h("p", { class: "muted small", text: "Deletes the form and all of its responses. This can't be undone." }),
      h("button", { class: "btn outline sm danger", style: "border-color:var(--red)", text: "Delete this form", onclick: async () => {
        if (!confirm(`Delete "${form.title}" and all its responses?`)) return;
        const { error } = await sb.rpc("fb_delete_form", { p_id: form.id });
        if (error) return toast(error.message);
        form = null; toast("Form deleted"); go("/");
      } })));
}

/* ---------- responses ---------- */
function answerText(v) {
  if (v == null) return "";
  return Array.isArray(v) ? v.join("; ") : String(v);
}
async function paintResponses(body) {
  body.append(h("p", { class: "muted center pad", text: "Loading responses…" }));
  const { data, error } = await sb.rpc("fb_responses", { p_form_id: form.id });
  body.replaceChildren();
  if (error) return body.append(h("p", { class: "center", text: error.message }));
  const qs = form.questions.filter((q) => q.type !== "section");
  const known = new Set(qs.map((q) => q.id));
  const extra = [...new Set(data.flatMap((r) => Object.keys(r.answers)).filter((k) => !known.has(k)))];
  const cols = [...qs.map((q) => ({ id: q.id, title: q.title || "Untitled question" })), ...extra.map((k) => ({ id: k, title: `(deleted question ${k})` }))];

  const exportCsv = () => {
    const esc = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const lines = [["Timestamp", ...cols.map((c) => c.title)].map(esc).join(",")];
    for (const r of [...data].reverse()) lines.push([new Date(r.created_at).toISOString(), ...cols.map((c) => answerText(r.answers[c.id]))].map(esc).join(","));
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `${(form.title || "form").replace(/[^\w-]+/g, "_")}_responses.csv` });
    a.click(); URL.revokeObjectURL(a.href);
  };
  const view = h("div");
  const modeBtns = {};
  const setMode = (m) => {
    for (const [k, b] of Object.entries(modeBtns)) b.className = k === m ? "btn primary sm" : "btn ghost sm";
    view.replaceChildren(m === "summary" ? summary(qs, data) : table(cols, data, () => paintResponsesAgain(body)));
  };
  modeBtns.summary = h("button", { text: "Summary", onclick: () => setMode("summary") });
  modeBtns.table = h("button", { text: "Individual", onclick: () => setMode("table") });
  body.append(
    h("div", { class: "card" }, h("div", { class: "row" },
      h("div", {}, h("div", { class: "stat", text: data.length }), h("div", { class: "muted small", text: data.length === 1 ? "response" : "responses" })),
      h("span", { class: "spacer" }),
      h("span", { class: form.is_open ? "tag live" : "tag", text: form.is_open ? "Accepting responses" : "Not accepting responses" }),
      h("button", { class: "btn outline sm", text: "Download CSV", disabled: !data.length, onclick: exportCsv }))),
    data.length ? h("div", { class: "row", style: "margin:4px 0 14px" }, modeBtns.summary, modeBtns.table) : h("div", { class: "card center muted", text: "No responses yet. Publish the form and share the link." }),
    view);
  if (data.length) setMode("summary");
}
function paintResponsesAgain(body) { body.replaceChildren(); paintResponses(body); }

function summary(qs, data) {
  return h("div", {}, qs.map((q) => {
    const vals = data.map((r) => r.answers[q.id]).filter((v) => v != null && v !== "" && !(Array.isArray(v) && !v.length));
    let inner;
    if (HAS_OPTIONS.has(q.type) || q.type === "scale") {
      const counts = new Map();
      const keys = q.type === "scale" ? Array.from({ length: q.max - q.min + 1 }, (_, k) => String(q.min + k)) : [...(q.options || [])];
      keys.forEach((k) => counts.set(k, 0));
      for (const v of vals) for (const x of [].concat(v)) counts.set(String(x), (counts.get(String(x)) || 0) + 1);
      const max = Math.max(1, ...counts.values());
      inner = h("div", { class: "bars" }, [...counts].map(([k, n]) => h("div", { class: "bar" },
        h("span", { text: k }), h("div", { class: "track" }, h("div", { class: "fill", style: `width:${(n / max) * 100}%` })), h("span", { class: "n", text: n }))));
    } else {
      inner = h("div", { style: "display:grid;gap:6px;margin-top:10px" },
        vals.slice(0, 8).map((v) => h("div", { style: "background:var(--cloud);border-radius:10px;padding:8px 12px;white-space:pre-wrap", text: answerText(v) })),
        vals.length > 8 && h("div", { class: "muted small", text: `and ${vals.length - 8} more. See Individual or the CSV.` }));
    }
    return h("div", { class: "card" }, h("b", { text: q.title || "Untitled question" }),
      h("div", { class: "muted small", text: `${vals.length} response${vals.length === 1 ? "" : "s"}` }), inner);
  }));
}

function table(cols, data, reload) {
  return h("div", { class: "table-wrap" }, h("table", {},
    h("thead", {}, h("tr", {}, h("th", { text: "Submitted" }), cols.map((c) => h("th", { text: c.title })), h("th"))),
    h("tbody", {}, data.map((r) => h("tr", {},
      h("td", { text: fmtDate(r.created_at), style: "white-space:nowrap" }),
      cols.map((c) => h("td", { text: answerText(r.answers[c.id]) })),
      h("td", {}, iconBtn("trash", "Delete response", async () => {
        if (!confirm("Delete this response?")) return;
        const { error } = await sb.rpc("fb_delete_response", { p_id: r.id });
        if (error) return toast(error.message);
        toast("Response deleted"); reload();
      })))))));
}

/* ---------- public form ---------- */
async function showFill(slug) {
  topbar.hidden = true;
  document.body.style.background = "var(--sky-tint)";
  render(h("p", { class: "muted center pad", text: "Loading…" }));
  const { data: f } = await sb.rpc("fb_public_form", { p_slug: slug });
  const page = (...kids) => render(h("div", { class: "narrow fill-page" }, ...kids,
    h("div", { class: "foot" }, h("a", { href: "https://agentcasper.work", text: "Made with Forms by Agent Casper" }))));
  if (!f) return page(h("div", { class: "card head" }, h("h1", { text: "Form not available" }), h("p", { class: "muted", text: "This form doesn't exist or isn't accepting responses." })));
  document.title = f.title || "Form";
  const isOwner = !!f.is_owner;
  const s = f.settings || {};
  const header = h("div", { class: "card head" }, h("h1", { text: f.title || "Untitled form" }),
    f.description && h("p", { class: "muted", style: "white-space:pre-wrap;margin:6px 0 0", text: f.description }),
    f.questions.some((q) => q.required) && h("p", { class: "small", style: "color:var(--red);margin:14px 0 0", text: "* Required" }));
  if (!f.is_open && !isOwner) return page(header, h("div", { class: "card", text: "This form is not accepting responses right now." }));
  if (s.once && !isOwner && localStorage.getItem(`answered:${f.id}`)) return page(header, h("div", { class: "card", text: "You've already responded to this form. Thank you." }));

  const getters = [];
  const cards = f.questions.map((q) => {
    if (q.type === "section") return h("div", { class: "card section-card" }, h("h2", { text: q.title }), q.description && h("p", { class: "muted", style: "white-space:pre-wrap;margin:0", text: q.description }));
    const name = `q_${q.id}`;
    let input, get;
    switch (q.type) {
      case "paragraph": input = h("textarea", { rows: 3, name, placeholder: "Your answer" }); get = () => input.value.trim(); break;
      case "email": input = h("input", { type: "email", name, placeholder: "Your email", autocomplete: "email" }); get = () => input.value.trim(); break;
      case "number": input = h("input", { type: "number", name, step: "any", placeholder: "Your answer" }); get = () => (input.value === "" ? "" : Number(input.value)); break;
      case "date": input = h("input", { type: "date", name, style: "max-width:220px" }); get = () => input.value; break;
      case "time": input = h("input", { type: "time", name, style: "max-width:160px" }); get = () => input.value; break;
      case "dropdown":
        input = h("select", { name, style: "max-width:320px" }, h("option", { value: "", text: "Choose" }), q.options.map((o) => h("option", { value: o, text: o })));
        get = () => input.value; break;
      case "scale": {
        const nums = Array.from({ length: q.max - q.min + 1 }, (_, k) => q.min + k);
        input = h("div", { class: "scale" }, q.minLabel && h("span", { class: "end", text: q.minLabel }),
          nums.map((n) => h("label", {}, h("span", { text: n }), h("input", { type: "radio", name, value: n }))),
          q.maxLabel && h("span", { class: "end", text: q.maxLabel }));
        get = () => { const c = input.querySelector("input:checked"); return c ? Number(c.value) : ""; }; break;
      }
      case "choice": case "checkbox": {
        const t = q.type === "choice" ? "radio" : "checkbox";
        const otherText = h("input", { type: "text", class: "other-in", placeholder: "Other", oninput: () => { otherBox.checked = !!otherText.value; } });
        const otherBox = h("input", { type: t, name, value: "__other" });
        input = h("div", {}, q.options.map((o) => h("label", { class: "choice" }, h("input", { type: t, name, value: o }), h("span", { text: o }))),
          q.other && h("label", { class: "choice" }, otherBox, otherText));
        const picked = () => [...input.querySelectorAll("input:checked")].map((c) => (c.value === "__other" ? otherText.value.trim() : c.value)).filter(Boolean);
        get = () => (t === "radio" ? picked()[0] || "" : picked()); break;
      }
      default: input = h("input", { type: "text", name, placeholder: "Your answer" }); get = () => input.value.trim();
    }
    const err = h("div", { class: "err" });
    const card = h("div", { class: "card fq" },
      h("label", { class: "title" }, q.title || "Untitled question", q.required && h("span", { class: "req", text: "*" })),
      q.description && h("p", { class: "desc", text: q.description }), input, err);
    const clear = () => card.classList.remove("bad");
    card.addEventListener("input", clear); card.addEventListener("change", clear);
    getters.push({ q, get, card, err });
    return card;
  });

  const submit = h("button", { class: "btn primary", type: "submit", text: "Submit", disabled: !f.is_open });
  const formEl = h("form", { novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    const answers = {}; let firstBad = null;
    for (const g of getters) {
      const v = g.get(); let msg = "";
      const empty = v === "" || v == null || (Array.isArray(v) && !v.length);
      if (g.q.required && empty) msg = "This is a required question";
      else if (!empty && g.q.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) msg = "Enter a valid email";
      else if (!empty && g.q.type === "number" && !Number.isFinite(v)) msg = "Enter a number";
      g.card.classList.toggle("bad", !!msg); g.err.textContent = msg;
      if (msg && !firstBad) firstBad = g.card;
      if (!empty) answers[g.q.id] = v;
    }
    if (firstBad) return firstBad.scrollIntoView({ behavior: "smooth", block: "center" });
    submit.disabled = true; submit.textContent = "Sending…";
    const { error } = await sb.rpc("fb_submit", { p_form_id: f.id, p_answers: answers });
    if (error) { submit.disabled = false; submit.textContent = "Submit"; return toast(error.message.replace(/^.*?: /, "") || "Couldn't submit. Try again."); }
    if (s.once) localStorage.setItem(`answered:${f.id}`, "1");
    page(h("div", { class: "card head" }, h("h1", { text: f.title }),
      h("p", { style: "white-space:pre-wrap", text: s.confirmation || "Your response has been recorded." }),
      !s.once && h("a", { href: location.pathname, class: "small", text: "Submit another response" })));
  } },
    cards,
    h("div", { class: "fill-actions" }, submit,
      h("button", { class: "btn ghost sm", type: "button", text: "Clear form", onclick: () => { formEl.reset(); getters.forEach((g) => g.card.classList.remove("bad")); } })));
  page(
    !f.is_open && isOwner && h("div", { class: "card", style: "background:#fff8e6" }, h("b", { text: "Preview. " }), "This form isn't published, so the Submit button is off."),
    header, formEl);
}

/* ---------- sign-in link landing ---------- */
// The project's email links are {{ .RedirectTo }}?token_hash=...&type=..., so we verify the token here.
async function confirmSignIn() {
  topbar.hidden = true;
  render(h("p", { class: "muted center pad", text: "Signing you in…" }));
  const q = new URLSearchParams(location.search);
  const token_hash = q.get("token_hash"), type = q.get("type") || "magiclink";
  if (token_hash) {
    const { data, error } = await sb.auth.verifyOtp({ token_hash, type });
    if (error) {
      return render(h("div", { class: "hero" }, h("div", { class: "card" },
        h("h1", { text: "Link expired" }),
        h("p", { class: "muted", text: "That sign-in link has expired or was already used. Ask for a new one." }),
        h("a", { class: "btn primary", href: "/", text: "Back to sign in" }))));
    }
    session = data.session;
    builderOk = (await sb.rpc("fb_is_builder")).data === true;
  }
  const next = localStorage.getItem("forms_next") || "/";
  localStorage.removeItem("forms_next");
  history.replaceState({}, "", next.startsWith("/") ? next : "/");
  renderWho(); route();
}

/* ---------- boot ---------- */
async function boot() {
  if (configured) {
    session = (await sb.auth.getSession()).data.session;
    if (session) builderOk = (await sb.rpc("fb_is_builder")).data === true;
    sb.auth.onAuthStateChange(async (_e, s) => {
      const changed = (s?.user.id || null) !== (session?.user.id || null);
      session = s;
      if (changed && location.pathname !== "/auth/confirm") { builderOk = s ? (await sb.rpc("fb_is_builder")).data === true : null; renderWho(); route(); }
    });
  }
  renderWho();
  route();
}
boot();
