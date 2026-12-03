// Reorder the children of `list` by dragging their `.handle`. Pointer events, so mouse, touch and pen
// all work the same way. The page scrolls when the pointer nears the top or bottom edge.
// onMove(from, to): `to` is the index in the list after `from` has been taken out (splice-ready).
export function enableDrag(list, onMove) {
  list.addEventListener("pointerdown", (e) => {
    const handle = e.target.closest(".handle");
    if (!handle || !list.contains(handle) || e.button > 0) return;
    const card = handle.closest(".card");
    const items = [...list.children];
    const from = items.indexOf(card);
    if (from < 0) return;
    e.preventDefault();
    try { handle.setPointerCapture(e.pointerId); } catch { /* listeners below still work without capture */ }

    const startY = e.clientY, startScroll = window.scrollY;
    let lastY = e.clientY, to = from, raf = 0;
    const others = items.filter((c) => c !== card);
    card.classList.add("dragging");
    document.body.classList.add("is-dragging");

    const clearMarks = () => others.forEach((c) => c.classList.remove("drop-before", "drop-after"));
    const mark = () => {
      clearMarks();
      let n = 0;
      for (const c of others) { const r = c.getBoundingClientRect(); if (lastY > r.top + r.height / 2) n++; }
      to = n;
      if (n === from) { /* back in its own place: no line */ }
      else if (n < others.length) others[n].classList.add("drop-before");
      else others[others.length - 1]?.classList.add("drop-after");
      card.style.transform = `translateY(${lastY - startY + window.scrollY - startScroll}px)`;
    };
    const tick = () => {
      const edge = 80;
      if (lastY < edge) window.scrollBy(0, -Math.ceil((edge - lastY) / 6));
      else if (lastY > window.innerHeight - edge) window.scrollBy(0, Math.ceil((lastY - (window.innerHeight - edge)) / 6));
      mark();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    const move = (ev) => { lastY = ev.clientY; };
    const end = (ev) => {
      cancelAnimationFrame(raf);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      clearMarks();
      card.style.transform = "";
      card.classList.remove("dragging");
      document.body.classList.remove("is-dragging");
      if (ev.type === "pointerup" && to !== from) onMove(from, to);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  });
}
