const VERCEL_API_URL = "https://movie-ai-backend.vercel.app/api/recommend";

const promptInput = document.getElementById("prompt");
const generateBtn = document.getElementById("generate");
const resultEl = document.getElementById("result");
const chips = document.querySelectorAll(".chip");

function getApiEndpoint() {
  const isVercelHost = window.location.hostname.endsWith(".vercel.app");
  return isVercelHost ? "/api/recommend" : VERCEL_API_URL;
}

function getKinogoUrl(title, year) {
  const query = year ? `${title} ${year}` : title;
  return `https://kinogo.biz/index.php?do=search&subaction=search&story=${encodeURIComponent(query)}`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderStatus(text) {
  resultEl.innerHTML = `<div class="status-box">${escapeHtml(text)}</div>`;
}

function renderMovies(movies, modelUsed) {
  if (!Array.isArray(movies) || !movies.length) {
    renderStatus("Сервер вернул пустой список фильмов.");
    return;
  }

  const cardsHtml = movies
    .map((movie) => {
      const title = escapeHtml(movie.title);
      const year = escapeHtml(movie.year);
      const reason = escapeHtml(movie.reason);
      const url = escapeHtml(getKinogoUrl(movie.title, movie.year));

      return `
        <article class="item">
          <div>
            <div class="item-head">
              <div class="title">${title}</div>
              ${year ? `<div class="year">${year}</div>` : ""}
            </div>
            <p class="reason">${reason}</p>
          </div>
          <a class="kinogo" href="${url}" target="_blank" rel="noopener noreferrer">Киного ↗</a>
        </article>
      `;
    })
    .join("");

  const metaHtml = modelUsed
    ? `<div class="meta">Модель: ${escapeHtml(modelUsed)}</div>`
    : "";

  resultEl.innerHTML = `${metaHtml}<div class="grid">${cardsHtml}</div>`;
}

chips.forEach((chip) => {
  chip.addEventListener("click", () => {
    const text = chip.getAttribute("data-prompt") || chip.textContent.trim();
    promptInput.value = text;
    promptInput.focus();
  });
});

generateBtn.addEventListener("click", async () => {
  const prompt = promptInput.value.trim();
  if (!prompt) {
    renderStatus("Напиши настроение, жанр или выбери чипс сверху.");
    return;
  }

  generateBtn.disabled = true;
  renderStatus("Подбираю фильмы...");

  try {
    const endpoint = getApiEndpoint();
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt }),
    });

    const rawText = await res.text();
    let data = null;

    try {
      data = JSON.parse(rawText);
    } catch {
      renderStatus(`Сбой: Сервер вернул не-JSON (${res.status}):\n${rawText.slice(0, 400)}`);
      return;
    }

    if (!res.ok) {
      renderStatus(`Ошибка сервера (${res.status}): ${data?.error || "Неизвестная ошибка"}`);
      return;
    }

    renderMovies(data.movies, data.modelUsed);
  } catch (err) {
    renderStatus(`Сбой сети: ${err?.message || "Не удалось выполнить запрос"}`);
  } finally {
    generateBtn.disabled = false;
  }
});
