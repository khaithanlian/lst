import { state } from "../core/state.js";
import { $, show, escapeHtml, showToast } from "../core/dom.js";
import { loadBook } from "../data/repository.js";
import { renderChapter, updateReadingProgress } from "./reader.js";

export function initNavigation() {
  $("#book-select").addEventListener("change", e => selectBook(e.target.value));
  $("#chapter-select").addEventListener("change", e => selectChapter(Number(e.target.value)));
  $("#version-select").addEventListener("change", e => {
    if (e.target.value !== "tedim") {
      showToast("This Scripture version has not been added yet.");
      e.target.value = "tedim";
    }
  });
  $("#previous-chapter").addEventListener("click", () => moveChapter(-1));
  $("#next-chapter").addEventListener("click", () => moveChapter(1));
  window.addEventListener("scroll", updateReadingProgress, { passive: true });
  window.addEventListener("resize", updateReadingProgress);
  let sx=0, sy=0;
  const readerContent = $("#reader-content");
  readerContent.addEventListener("touchstart", e => {
    sx=e.changedTouches[0].clientX;
    sy=e.changedTouches[0].clientY;
  }, {passive:true});
  readerContent.addEventListener("touchend", e => {
    const dx=e.changedTouches[0].clientX-sx;
    const dy=e.changedTouches[0].clientY-sy;
    if (Math.abs(dx)>75 && Math.abs(dx)>Math.abs(dy)*1.3) {
      moveChapter(dx<0?1:-1, true);
    }
  }, {passive:true});

  // Desktop keyboard navigation: left/right change chapters; up/down scroll.
  window.addEventListener("keydown", e => {
    if (!window.matchMedia("(min-width: 1025px)").matches) return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (document.querySelector("dialog[open]")) return;

    const target = e.target;
    if (target instanceof HTMLElement &&
        (target.isContentEditable || target.closest("input, textarea, select, [contenteditable='true']"))) return;

    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (!state.currentBookData) return;
      e.preventDefault();
      moveChapter(e.key === "ArrowRight" ? 1 : -1, true);
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      window.scrollBy({
        top: (e.key === "ArrowDown" ? 1 : -1) * Math.max(100, window.innerHeight * 0.72),
        behavior: "smooth"
      });
    }
  });
}
export function populateBookSelect(catalog) {
  const select=$("#book-select"); select.replaceChildren();
  const old=document.createElement("optgroup"), neo=document.createElement("optgroup");
  old.label="Old Testament"; neo.label="New Testament";
  for (const book of catalog.books) {
    const option=document.createElement("option"); option.value=book.id;
    option.textContent=`${String(book.order).padStart(2,"0")} · ${book.display_name}${book.available?"":" — text not added"}`;
    option.disabled=!book.available; (book.order<=39?old:neo).append(option);
  }
  select.append(old,neo);
  populateVersionSelect(catalog);
  populateBookList(catalog);
  updateSelectorIndicators();
}
export async function selectBook(id, chapterNumber=1) {
  const book=state.catalog.books.find(b=>b.id===id); if (!book) return;
  if (!book.available) { showToast(`${book.display_name}: text has not been added`); return; }
  show($("#welcome-state"),false); show($("#chapter-view"),false); show($("#error-state"),false); show($("#loading-state"),true);
  $("#book-select").value=book.id;
  try {
    const data=await loadBook(book);
    state.currentBook=book; state.currentBookData=data;
    const idx=data.chapters.findIndex(c=>c.number===chapterNumber); state.currentChapterIndex=idx>=0?idx:0;
    $("#chapter-select").innerHTML=data.chapters.map(c=>`<option value="${c.number}">${c.number}</option>`).join("");
    updateBookListSelection();
    updateSelectorIndicators();
    renderChapter();
    if (navigator.serviceWorker?.controller) navigator.serviceWorker.controller.postMessage({type:"CACHE_URL",url:book.path});
  } catch (error) {
    show($("#loading-state"),false); show($("#error-state"),true);
    $("#error-state").innerHTML=`<strong>Unable to load this book</strong>${escapeHtml(error.message)}<br><br>Check that the file exists at <code>${escapeHtml(book.path)}</code> and that its filename matches exactly.`;
    console.error("[Laisiangtho] Book load failed:",error);
  }
}
export function selectChapter(number) {
  const i=state.currentBookData?.chapters.findIndex(c=>c.number===number) ?? -1;
  if (i<0) return; state.currentChapterIndex=i; renderChapter(); window.scrollTo({top:0,behavior:"smooth"});
}
export function moveChapter(delta, animate = false) {
  const i=state.currentChapterIndex+delta, chapters=state.currentBookData?.chapters||[];
  if (i<0||i>=chapters.length) return;

  const readerContent = $("#reader-content");
  if (animate && readerContent) {
    readerContent.classList.remove("page-transition-next", "page-transition-previous");
    readerContent.classList.add(delta > 0 ? "page-transition-next" : "page-transition-previous");
    // Restart the short transition when users navigate repeatedly.
    void readerContent.offsetWidth;
  }

  state.currentChapterIndex=i;
  renderChapter();
  window.scrollTo({top:0,behavior:"smooth"});

  if (animate && readerContent) {
    window.setTimeout(() => {
      readerContent.classList.remove("page-transition-next", "page-transition-previous");
    }, 280);
  }
}

function updateSelectorIndicators() {
  const book = $("#book-select"), chapter = $("#chapter-select");
  book.closest(".selector-wrap")?.classList.toggle("has-selection", Boolean(book.value));
  chapter.closest(".selector-wrap")?.classList.toggle("has-selection", Boolean(chapter.value) && !chapter.disabled);
}

function populateVersionSelect(catalog) {
  const select = $("#version-select");
  select.replaceChildren();
  const versions = Array.isArray(catalog.versions) ? catalog.versions : [];
  for (const version of versions) {
    const option = document.createElement("option");
    option.value = version.id;
    option.textContent = version.label || version.name || version.id;
    select.append(option);
  }
  if (!versions.length) {
    const option = document.createElement("option");
    option.value = "tedim";
    option.textContent = "Tedim";
    select.append(option);
  }
  const future = document.createElement("option");
  future.value = "more-versions";
  future.textContent = "More versions can be added";
  future.disabled = true;
  select.append(future);
  select.value = catalog.default_version || versions[0]?.id || "tedim";
}

function populateBookList(catalog) {
  const list = $("#book-list");
  list.replaceChildren();
  for (const book of catalog.books) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "book-nav-item";
    button.textContent = book.display_name;
    button.title = book.available ? book.display_name : `${book.display_name} — text not added`;
    button.disabled = !book.available;
    button.dataset.bookId = book.id;
    button.addEventListener("click", () => selectBook(book.id));
    list.append(button);
  }
  updateBookListSelection();
}

function updateBookListSelection() {
  const currentId = state.currentBook?.id;
  document.querySelectorAll(".book-nav-item").forEach(button => {
    const active = button.dataset.bookId === currentId;
    button.classList.toggle("is-active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}
