/**
 * phrases-list.js — 熟語・表現一覧表（検索・分野フィルタ・日本語隠し・音声＆例文付き）
 *
 * 使い方: EchoPhraseList.mount(container, { units, esc, categoryLabel, onExit, onOpenUnit, onOpenQuiz })
 *         EchoPhraseList.unmount()
 */
(function () {
  const state = {
    category: "ALL",
    query: "",
    sort: "unit", // "unit" | "alpha"
    hideJa: false,
    showExample: true,
    revealedRows: new Set(),
  };

  let ctx = null;

  function filterEntries() {
    const q = (state.query || "").trim().toLowerCase();
    const list = ctx.allEntries.filter((e) => {
      if (state.category !== "ALL" && e.category !== state.category) return false;
      if (!q) return true;
      const hay = [
        e.en,
        e.ja,
        e.unitTitle,
        e.category,
        ctx.categoryLabel(e.category),
        e.example ? e.example.en + " " + e.example.ja : "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
    if (state.sort === "alpha") {
      return list.slice().sort((a, b) => a.en.toLowerCase().localeCompare(b.en.toLowerCase()));
    }
    return list;
  }

  function draw() {
    if (!ctx) return;
    const { esc, categoryLabel } = ctx;
    const Quiz = window.EchoQuiz;
    const all = ctx.allEntries;
    const cats = Array.from(new Set(ctx.units.map((u) => u.category)));

    const catCounts = { ALL: all.length };
    all.forEach((e) => {
      catCounts[e.category] = (catCounts[e.category] || 0) + 1;
    });

    const rows = filterEntries();

    const rowsHtml = rows.length
      ? rows
          .map((e, i) => {
            const rowKey = e.unitId + "::" + e.en;
            const revealed = !state.hideJa || state.revealedRows.has(rowKey);
            const ex = e.example;
            const exampleBlock =
              state.showExample && ex
                ? `
                  <div class="plist-example">
                    <div class="plist-example-en">
                      ${Quiz.highlightPhraseInSentence(ex.en, e.en, esc)}
                      <button class="plist-mini-speak" type="button" data-plist-play-ex="${i}" title="例文を聞く" aria-label="例文を聞く">🔊</button>
                    </div>
                    ${ex.ja && revealed ? `<div class="plist-example-ja">${esc(ex.ja)}</div>` : ""}
                  </div>`
                : "";

            const jaCell = revealed
              ? `<span class="plist-ja-text">${esc(e.ja)}</span>`
              : `<button class="plist-mask-btn" type="button" data-plist-reveal="${esc(rowKey)}">意味を見る</button>`;

            return `
              <tr>
                <td class="plist-col-en" data-label="英語表現">
                  <div class="plist-en-row">
                    <button class="plist-speak-btn" type="button" data-plist-speak="${i}" title="発音を聞く" aria-label="発音を聞く">🔊</button>
                    <strong class="plist-en-text">${esc(e.en)}</strong>
                  </div>
                  ${exampleBlock}
                </td>
                <td class="plist-col-ja" data-label="日本語訳">
                  ${jaCell}
                </td>
                <td class="plist-col-unit" data-label="収録シナリオ">
                  <span class="pill pill-category">${esc(categoryLabel(e.category))}</span>
                  <button class="plist-unit-link" type="button" data-plist-open-unit="${esc(e.unitId)}">
                    ${esc(e.unitTitle)}
                  </button>
                </td>
              </tr>`;
          })
          .join("")
      : `<tr><td colspan="3" class="plist-empty">条件に一致する熟語・表現がありません。</td></tr>`;

    ctx.container.innerHTML = `
      <section class="plist-panel">
        <div class="plist-top-nav">
          <button id="plist-back" class="back-link" type="button">← 教材ライブラリへ戻る</button>
          <button id="plist-to-quiz" class="btn btn-sage btn-sm" type="button">熟語クイズに挑戦 →</button>
        </div>

        <div class="plist-header">
          <span class="eyebrow">PHRASE GLOSSARY</span>
          <h1 class="plist-title">熟語・表現一覧表</h1>
          <p class="plist-lead">
            全シナリオに登場する重要表現を一覧で確認できます。音声再生や「日本語を隠す」モードを使って、隙間時間の復習にも活用できます。
          </p>
        </div>

        <div class="plist-toolbar">
          <input id="plist-search" type="search" class="text-input plist-search-input"
                 placeholder="英語・日本語・例文・シナリオ名で絞り込み…" value="${esc(state.query)}" />
          <div class="plist-toggles">
            <button id="plist-toggle-ja" class="toggle-pill ${state.hideJa ? "active" : ""}" type="button">
              ${state.hideJa ? "日本語を隠す：ON" : "日本語を隠す"}
            </button>
            <button id="plist-toggle-ex" class="toggle-pill ${state.showExample ? "active" : ""}" type="button">
              例文を表示
            </button>
            <button id="plist-toggle-sort" class="toggle-pill" type="button" title="並び順を切替">
              並び順：${state.sort === "alpha" ? "A→Z" : "ユニット順"}
            </button>
          </div>
          <span class="library-result-count">${rows.length} / ${all.length} 件</span>
        </div>

        <div class="filter-bar">
          <button class="filter-chip ${state.category === "ALL" ? "active" : ""}" data-plist-cat="ALL" type="button">
            すべて <span class="chip-count">${catCounts.ALL}</span>
          </button>
          ${cats
            .map(
              (c) => `
            <button class="filter-chip ${state.category === c ? "active" : ""}" data-plist-cat="${esc(c)}" type="button">
              ${esc(categoryLabel(c))} <span class="chip-count">${catCounts[c] || 0}</span>
            </button>`
            )
            .join("")}
        </div>

        <div class="plist-table-wrap">
          <table class="plist-table">
            <thead>
              <tr>
                <th class="plist-th-en">英語表現 / 例文</th>
                <th class="plist-th-ja">日本語訳</th>
                <th class="plist-th-unit">分野・シナリオ</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </div>
      </section>`;

    // Bind events
    ctx.container.querySelector("#plist-back").addEventListener("click", () => ctx.onExit());
    ctx.container.querySelector("#plist-to-quiz").addEventListener("click", () => ctx.onOpenQuiz());

    const searchInput = ctx.container.querySelector("#plist-search");
    searchInput.addEventListener("input", (e) => {
      const pos = e.target.selectionStart;
      state.query = e.target.value;
      draw();
      const next = ctx.container.querySelector("#plist-search");
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    });

    ctx.container.querySelector("#plist-toggle-ja").addEventListener("click", () => {
      state.hideJa = !state.hideJa;
      state.revealedRows.clear();
      draw();
    });

    ctx.container.querySelector("#plist-toggle-ex").addEventListener("click", () => {
      state.showExample = !state.showExample;
      draw();
    });

    ctx.container.querySelector("#plist-toggle-sort").addEventListener("click", () => {
      state.sort = state.sort === "unit" ? "alpha" : "unit";
      draw();
    });

    ctx.container.querySelectorAll("[data-plist-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.category = btn.getAttribute("data-plist-cat");
        draw();
      });
    });

    ctx.container.querySelectorAll("[data-plist-reveal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.revealedRows.add(btn.getAttribute("data-plist-reveal"));
        draw();
      });
    });

    ctx.container.querySelectorAll("[data-plist-speak]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-plist-speak"));
        if (rows[idx]) Quiz.speak(rows[idx].en);
      });
    });

    ctx.container.querySelectorAll("[data-plist-play-ex]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-plist-play-ex"));
        if (rows[idx] && rows[idx].example) Quiz.playExample(rows[idx].example);
      });
    });

    ctx.container.querySelectorAll("[data-plist-open-unit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ctx.onOpenUnit(btn.getAttribute("data-plist-open-unit"));
      });
    });
  }

  function mount(container, options) {
    unmount();
    const Quiz = window.EchoQuiz;
    ctx = {
      container,
      units: options.units,
      esc: options.esc,
      categoryLabel: options.categoryLabel,
      onExit: options.onExit,
      onOpenUnit: options.onOpenUnit,
      onOpenQuiz: options.onOpenQuiz,
      allEntries: Quiz.buildEntries(options.units),
    };
    if (state.category !== "ALL" && !options.units.some((u) => u.category === state.category)) {
      state.category = "ALL";
    }
    draw();
  }

  function unmount() {
    if (window.EchoQuiz) window.EchoQuiz.stopExampleAudio();
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    ctx = null;
  }

  window.EchoPhraseList = { mount, unmount };
})();
