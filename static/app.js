// Small enhancements on top of plain forms: everything works without this file.
document.documentElement.classList.add("js");

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

async function post(url, body) {
  const res = await fetch(url, {
    method: "POST", body, credentials: "same-origin",
    headers: { "X-Requested-With": "fetch" },
  });
  if (res.status === 401) { location.reload(); throw new Error("signed out"); }
  return res;
}

// Swap [data-live] regions (artist list, detail header) with fresh copies from the server.
async function refreshLive() {
  const res = await fetch(location.href, { credentials: "same-origin" });
  if (!res.ok) return;
  const doc = new DOMParser().parseFromString(await res.text(), "text/html");
  for (const el of $$("[data-live][id]")) {
    const fresh = doc.getElementById(el.id);
    if (!fresh) continue;
    const scroll = el.scrollTop;
    el.replaceWith(fresh);
    fresh.scrollTop = scroll;
  }
  initFilter();
}

// ---------- live search on the artist list
function initFilter() {
  const input = $("[data-filter]");
  if (!input || input.dataset.bound) return;
  input.dataset.bound = "1";
  const fold = (s) => s.normalize("NFKC").toLowerCase();
  const apply = () => {
    const q = fold(input.value.trim());
    let any = false;
    for (const group of $$("[data-group]")) {
      let shown = 0;
      for (const row of $$(".row", group)) {
        const hit = !q || row.dataset.search.includes(q);
        row.hidden = !hit;
        if (hit) shown++;
      }
      group.hidden = shown === 0;
      const count = $("[data-count]", group);
      if (count) count.textContent = shown;
      if (shown) any = true;
    }
    const empty = $("[data-empty]");
    if (empty) empty.hidden = any;
  };
  input.addEventListener("input", apply);
  input.form.addEventListener("submit", (e) => { e.preventDefault(); apply(); input.blur(); });
  if (input.value) apply();
}
initFilter();

document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
    const input = $("[data-filter]");
    if (input && input.offsetParent) { e.preventDefault(); input.focus(); }
  }
});

// ---------- paste box: live preview of what each line becomes
const pasteForm = $("[data-paste]");
if (pasteForm) {
  const area = $("textarea", pasteForm);
  const target = $("[data-preview]", pasteForm);
  let seq = 0;

  const currentPicks = () => {
    const picks = {};
    for (const el of $$("[data-pick]", target)) {
      const checked = el.tagName === "SELECT" ? el.value : $("input:checked", el)?.value;
      if (checked) picks[el.dataset.pick] = checked;
    }
    return picks;
  };

  const refresh = async () => {
    const mine = ++seq;
    const picks = currentPicks();
    const body = new FormData();
    body.set("paste", area.value);
    const res = await post(area.dataset.previewUrl, body);
    if (mine !== seq || !res.ok) return;
    target.innerHTML = await res.text();
    for (const el of $$("[data-pick]", target)) {
      const want = picks[el.dataset.pick];
      if (!want) continue;
      if (el.tagName === "SELECT") el.value = want;
      else { const r = $(`input[value="${want}"]`, el); if (r) r.checked = true; }
    }
    $$(".error", pasteForm).forEach((e) => e.remove());
  };

  area.addEventListener("input", debounce(refresh, 250));
  area.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); pasteForm.requestSubmit(); }
  });
  target.addEventListener("click", (e) => {
    if (!e.target.closest("[data-clear]")) return;
    area.value = "";
    refresh();
    area.focus();
  });
}

// ---------- artist details: save on change
const autosave = $("[data-autosave]");
if (autosave) {
  const status = $("[data-save-status]");
  let timer, pending = Promise.resolve();
  const show = (text, isError = false) => {
    clearTimeout(timer);
    status.textContent = text;
    status.classList.toggle("is-error", isError);
    status.style.opacity = 1;
    if (!isError && text === "Saved") timer = setTimeout(() => { status.style.opacity = 0; }, 1800);
  };
  const save = (refresh) => {
    pending = pending.then(async () => {
      if (!autosave.reportValidity()) return;
      show("Saving…");
      try {
        const res = await post(autosave.action, new FormData(autosave));
        const data = await res.json();
        if (!data.ok) return show(data.error || "Couldn't save", true);
        show("Saved");
        if (refresh) refreshLive();
      } catch (err) {
        show("Couldn't save. Check your connection.", true);
      }
    });
  };
  autosave.addEventListener("change", (e) => save(e.target.name !== "notes"));
  $("textarea[name=notes]", autosave)?.addEventListener("input", debounce(() => save(false), 900));
  autosave.addEventListener("submit", (e) => { e.preventDefault(); save(true); });
}

// ---------- confirm before deleting
const dialog = $("#confirm");
document.addEventListener("submit", (e) => {
  const form = e.target;
  if (!form.dataset || !form.dataset.confirm || !dialog || form.dataset.confirmed) return;
  e.preventDefault();
  $("[data-confirm-text]", dialog).textContent = form.dataset.confirm;
  $("[data-confirm-ok]", dialog).textContent = form.dataset.confirmOk || "Delete";
  dialog.returnValue = "";
  dialog.showModal();
  dialog.addEventListener("close", () => {
    if (dialog.returnValue === "ok") { form.dataset.confirmed = "1"; form.submit(); }
  }, { once: true });
});

// ---------- source menus: one open at a time, close on outside click / Escape
document.addEventListener("click", (e) => {
  for (const m of $$("[data-menu][open]")) if (!m.contains(e.target)) m.open = false;
});
document.addEventListener("toggle", (e) => {
  if (e.target.matches?.("[data-menu]") && e.target.open) {
    for (const m of $$("[data-menu][open]")) if (m !== e.target) m.open = false;
    $("input", e.target)?.focus();
  }
}, true);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") for (const m of $$("[data-menu][open]")) { m.open = false; $("summary", m).focus(); }
});

// ---------- toast
const toast = $("[data-toast]");
if (toast) setTimeout(() => toast.classList.add("gone"), 3200);

// ---------- trip: add / remove stays
const trip = $("[data-trip]");
if (trip) {
  const rows = $("[data-trip-rows]", trip);
  const tpl = $("[data-trip-template]", trip);
  $("[data-trip-add]", trip).addEventListener("click", () => {
    const last = $$("[data-trip-row]", rows).pop();
    const row = tpl.content.firstElementChild.cloneNode(true);
    const prevEnd = last && $("input[name=end]", last).value;
    if (prevEnd) $("input[name=start]", row).value = prevEnd;   // next stay starts where the last one ends
    rows.append(row);
    $("input[name=city]", row).focus();
  });
  rows.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-trip-remove]");
    if (btn && $$("[data-trip-row]", rows).length > 1) btn.closest("[data-trip-row]").remove();
  });
}

// ---------- trip map: tap a city on a night to sleep there; shows re-mark live; Save writes the stays into the form
const tmap = $("[data-tripmap]");
if (tmap && trip) {
  const days = $$("tr[data-day]", tmap);
  const saved = new Map(days.map((r) => [r.dataset.day, r.dataset.night]));
  const labels = {};
  for (const b of $$("[data-pick]", tmap)) labels[b.closest("td").dataset.lane] = b.dataset.label;
  const bar = $("[data-tm-draft]", tmap);

  // zoom (wheel, pinch, buttons) and pan (drag): native scrolling underneath, so the headers stay sticky
  const view = $(".tm-scroll", tmap);
  const table = $(".tm", view);
  let z = 1;
  const minZoom = () => Math.min(1, view.clientWidth / (view.scrollWidth / z), view.clientHeight / (view.scrollHeight / z));
  const zoomTo = (nz, cx = view.clientWidth / 2, cy = view.clientHeight / 2) => {
    nz = Math.max(minZoom(), Math.min(2.5, nz));
    const px = (view.scrollLeft + cx) / z, py = (view.scrollTop + cy) / z;   // the point under the cursor stays put
    z = nz;
    table.style.zoom = z;
    view.scrollLeft = px * z - cx;
    view.scrollTop = py * z - cy;
  };
  const local = (x, y) => { const r = view.getBoundingClientRect(); return [x - r.left, y - r.top]; };
  view.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (e.shiftKey) { view.scrollLeft += e.deltaY || e.deltaX; return; }
    zoomTo(z * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), ...local(e.clientX, e.clientY));
  }, { passive: false });
  const zoomBox = $("[data-tm-zoom]", tmap);
  zoomBox.hidden = false;
  zoomBox.addEventListener("click", (e) => {
    const how = e.target.closest("[data-zoom]")?.dataset.zoom;
    if (how === "in") zoomTo(z * 1.25);
    else if (how === "out") zoomTo(z / 1.25);
    else if (how === "fit") { zoomTo(0); view.scrollLeft = 0; view.scrollTop = 0; }
  });

  const pointers = new Map();
  let start = null, pinch = null, dragged = false;
  const begin = () => {
    const [p] = pointers.values();
    start = p && { x: p.x, y: p.y, left: view.scrollLeft, top: view.scrollTop };
  };
  view.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (!pointers.size) dragged = false;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinch = null;
    begin();
  });
  view.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2) {
      const [a, b] = pointers.values();
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (!pinch) pinch = { d, z };
      dragged = true;
      zoomTo(pinch.z * d / pinch.d, ...local((a.x + b.x) / 2, (a.y + b.y) / 2));
      return;
    }
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!dragged && Math.hypot(dx, dy) < 6) return;             // still a tap
    if (!dragged) { dragged = true; view.setPointerCapture(e.pointerId); view.classList.add("tm-grabbing"); }
    view.scrollLeft = start.left - dx;
    view.scrollTop = start.top - dy;
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    pinch = null;
    begin();                                                    // a finger left of a pinch carries on panning
    if (!pointers.size) view.classList.remove("tm-grabbing");
  };
  view.addEventListener("pointerup", end);
  view.addEventListener("pointercancel", end);
  view.addEventListener("click", (e) => {                       // a drag isn't a tap: don't move a night or open a show
    if (dragged) { e.preventDefault(); e.stopPropagation(); dragged = false; }
  }, true);
  view.addEventListener("dragstart", (e) => e.preventDefault());

  const paint = (row) => {
    const night = row.dataset.night;
    if (!night) return;                                   // the day you fly home: nothing to re-mark
    for (const td of $$("td[data-lane]", row)) {
      td.classList.toggle("tm-stay", td.dataset.lane === night);
      for (const chip of $$(".tm-chip", td)) {
        const fits = chip.dataset.areas.split(" ").includes(night);
        chip.classList.toggle("fit-fits", fits);
        chip.classList.toggle("fit-detour", !fits);
      }
    }
  };
  const update = () => {
    const moved = days.filter((r) => r.dataset.night !== saved.get(r.dataset.day)).length;
    bar.hidden = !moved;
    $("[data-tm-draft-text]", bar).textContent = `${moved} night${moved === 1 ? "" : "s"} moved · not saved`;
  };

  tmap.addEventListener("click", (e) => {
    const pick = e.target.closest("[data-pick]");
    if (!pick) return;
    const row = pick.closest("tr");
    row.dataset.night = pick.closest("td").dataset.lane;
    paint(row);
    update();
  });
  $("[data-tm-reset]", bar).addEventListener("click", () => {
    for (const r of days) { r.dataset.night = saved.get(r.dataset.day); paint(r); }
    update();
  });
  $("[data-tm-save]", bar).addEventListener("click", () => {
    // consecutive nights in one city make one stay; it ends the morning after its last night
    const stays = [];
    days.forEach((r, i) => {
      const night = r.dataset.night;
      if (!night) return;
      const last = stays[stays.length - 1];
      if (last && last.key === night && last.end === r.dataset.day) last.end = days[i + 1].dataset.day;
      else stays.push({ key: night, start: r.dataset.day, end: days[i + 1].dataset.day });
    });
    const rows = $("[data-trip-rows]", trip);
    const tpl = $("[data-trip-template]", trip);
    rows.replaceChildren(...stays.map((s) => {
      const row = tpl.content.firstElementChild.cloneNode(true);
      $("input[name=start]", row).value = s.start;
      $("input[name=end]", row).value = s.end;
      $("input[name=city]", row).value = labels[s.key] || s.key;
      return row;
    }));
    trip.requestSubmit();
  });
}

// ---------- Discord alert settings: live preview of the settings in the form (not saved until Save)
const alertForm = $("[data-alert-form]");
if (alertForm) {
  const refresh = debounce(async () => {
    try {
      const res = await post("/scans/alerts/preview", new FormData(alertForm));
      if (!res.ok) return;
      const box = $("[data-alert-preview]", alertForm);
      const doc = new DOMParser().parseFromString(await res.text(), "text/html");
      const fresh = doc.querySelector("[data-alert-preview]");
      if (box && fresh) box.replaceWith(fresh);
    } catch (err) { /* offline for a moment: the preview just stays */ }
  }, 150);
  alertForm.addEventListener("change", refresh);
}

// ---------- while a scan runs: show progress, reload when it's done
if ($(".live-dot") && !$("[data-progress]")) {
  const summary = $("[data-scan-summary]");
  const poll = async () => {
    try {
      const res = await fetch("/scan/status", { credentials: "same-origin" });
      if (!res.ok) return;
      const data = await res.json();
      if (!data.running) { location.reload(); return; }
      if (summary) summary.textContent = data.summary;
    } catch (err) { /* offline for a moment: try again */ }
    setTimeout(poll, 4000);
  };
  setTimeout(poll, 3000);
}
