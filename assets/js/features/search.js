import { state } from "../core/state.js";
import { $, show } from "../core/dom.js";
import { loadBook } from "../data/repository.js";
import { selectBook } from "./navigation.js";

const PAGE_SIZE = 50;
let allMatches = [];
let currentPage = 1;
let currentQuery = "";
let searchSequence = 0;
const bookDataCache = new Map();

export function initSearch() {
  $("#search-toggle").addEventListener("click", () => {
    show($("#search-panel"), true);
    $("#search-input").focus();
  });
  $("#search-close").addEventListener("click", () => show($("#search-panel"), false));
  $("#search-input").addEventListener("input", search);
}

async function getBookData(book) {
  if (!bookDataCache.has(book.id)) {
    const request = loadBook(book).catch(error => {
      bookDataCache.delete(book.id);
      throw error;
    });
    bookDataCache.set(book.id, request);
  }
  return bookDataCache.get(book.id);
}

async function search() {
  currentQuery = $("#search-input").value.trim();
  const q = currentQuery.toLocaleLowerCase();
  const sequence = ++searchSequence;
  allMatches = [];
  currentPage = 1;
  state.searchQuery = "";

  if (q.length < 2) {
    $("#search-results").replaceChildren();
    $("#search-pagination").hidden = true;
    $("#search-hint").textContent = "Enter at least two characters. Searches all available Scripture books.";
    return;
  }

  const availableBooks = (state.catalog?.books || []).filter(book => book.available && book.path);
  if (!availableBooks.length) {
    $("#search-results").replaceChildren();
    $("#search-pagination").hidden = true;
    $("#search-hint").textContent = "No Scripture books are currently available to search.";
    return;
  }

  $("#search-results").replaceChildren();
  $("#search-pagination").hidden = true;
  $("#search-hint").textContent = `Searching all ${availableBooks.length} available Scripture books…`;

  const loaded = await Promise.all(availableBooks.map(async book => {
    try {
      return { book, data: await getBookData(book), error: null };
    } catch (error) {
      return { book, data: null, error };
    }
  }));

  // Ignore older searches if the user has already typed a newer query.
  if (sequence !== searchSequence) return;

  let skippedBooks = 0;
  for (const result of loaded) {
    if (!result.data) {
      skippedBooks++;
      continue;
    }
    for (const chapter of result.data.chapters) {
      for (const verse of chapter.verses) {
        if (verse.text.toLocaleLowerCase().includes(q)) {
          allMatches.push({
            bookId: result.book.id,
            bookName: result.book.display_name || result.book.canonical_name,
            chapter: chapter.number,
            verse: verse.number,
            text: verse.text
          });
        }
      }
    }
  }

  const skippedNote = skippedBooks ? ` ${skippedBooks} book(s) could not be loaded.` : "";
  $("#search-hint").textContent = `${allMatches.length} result(s) across available Scriptures. Showing up to 50 per page.${skippedNote}`;
  renderPage();
}

function appendHighlightedText(container, text, query) {
  const lower = text.toLocaleLowerCase();
  const needle = query.toLocaleLowerCase();
  let from = 0;
  while (true) {
    const index = lower.indexOf(needle, from);
    if (index < 0) {
      container.append(document.createTextNode(text.slice(from)));
      break;
    }
    container.append(document.createTextNode(text.slice(from, index)));
    const mark = document.createElement("mark");
    mark.textContent = text.slice(index, index + query.length);
    container.append(mark);
    from = index + query.length;
  }
}

function renderPage() {
  const out = $("#search-results");
  const pagination = $("#search-pagination");
  out.replaceChildren();

  if (!allMatches.length) {
    out.innerHTML = '<p class="empty-note">No matching verses found in the available Scriptures.</p>';
    pagination.hidden = true;
    return;
  }

  const pageCount = Math.ceil(allMatches.length / PAGE_SIZE);
  const start = (currentPage - 1) * PAGE_SIZE;
  const pageItems = allMatches.slice(start, start + PAGE_SIZE);

  for (const match of pageItems) {
    const button = document.createElement("button");
    button.className = "search-result";
    const reference = document.createElement("strong");
    reference.textContent = `${match.bookName} ${match.chapter}:${match.verse}`;
    const verseText = document.createElement("span");
    appendHighlightedText(verseText, match.text, currentQuery);
    button.append(reference, verseText);
    button.addEventListener("click", async () => {
      state.searchQuery = currentQuery;
      await selectBook(match.bookId, match.chapter);
      if (state.currentBook?.id === match.bookId) {
        const target = document.querySelector(
          `[data-reference="${match.bookId}:${match.chapter}:${match.verse}"]`
        );
        target?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      show($("#search-panel"), false);
    });
    out.append(button);
  }

  pagination.hidden = pageCount <= 1;
  if (pageCount > 1) {
    pagination.replaceChildren();
    const previous = document.createElement("button");
    previous.type = "button";
    previous.textContent = "Previous";
    previous.disabled = currentPage === 1;
    previous.addEventListener("click", () => { currentPage--; renderPage(); });

    const label = document.createElement("span");
    label.textContent = `Page ${currentPage} of ${pageCount} · ${start + 1}–${Math.min(start + PAGE_SIZE, allMatches.length)} of ${allMatches.length}`;

    const next = document.createElement("button");
    next.type = "button";
    next.textContent = "Next";
    next.disabled = currentPage === pageCount;
    next.addEventListener("click", () => { currentPage++; renderPage(); });

    pagination.append(previous, label, next);
  }
}
