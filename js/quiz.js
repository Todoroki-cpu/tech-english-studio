/**
 * quiz.js — 熟語クイズ（英語を見て、2択から正しい日本語を選ぶ／中断するまで連続出題）
 *
 * 使い方: EchoQuiz.mount(container, { units, esc, categoryLabel, onExit, onOpenUnit })
 *         EchoQuiz.unmount()  // 画面を離れる時（キーボードイベントを解除）
 */
(function () {
  const PHRASES = window.PHRASES || {};

  const state = {
    phase: "setup", // setup | playing | result
    scope: { type: "all", value: "" },
    queue: [],
    pool: [],
    current: null, // { entry, options: [{ja, correct}], selectedIdx: null }
    answered: 0,
    correct: 0,
    streak: 0,
    bestStreak: 0,
    missed: new Map(), // key -> { entry, count }
  };

  let ctx = null;
  let keyHandler = null;

  /* ---------------------------------------------------------------- pool */
  function stripPunct(s) {
    return String(s || "").trim().replace(/[.,;:!?]+$/g, "").trim();
  }

  // 熟語データが無いユニット（追加教材）は、重要文のチャンクから代用する
  function fallbackPhrases(unit) {
    const out = [];
    (unit.keySentences || []).forEach((ks) => {
      (ks.chunks || []).forEach((c) => {
        const en = stripPunct(c.en);
        const ja = String(c.ja || "").trim();
        if (en && ja && en.split(/\s+/).length >= 2) out.push([en, ja]);
      });
    });
    return out;
  }

  function buildEntries(units) {
    const entries = [];
    const seen = new Set();
    units.forEach((u) => {
      const list = PHRASES[u.id] && PHRASES[u.id].length ? PHRASES[u.id] : fallbackPhrases(u);
      list.forEach(([en, ja]) => {
        const key = en + "||" + ja;
        if (seen.has(key)) return;
        seen.add(key);
        entries.push({ en, ja, unitId: u.id, unitTitle: u.title, category: u.category });
      });
    });
    return entries;
  }

  function scopedEntries(all) {
    const { type, value } = state.scope;
    if (type === "category") return all.filter((e) => e.category === value);
    if (type === "unit") return all.filter((e) => e.unitId === value);
    return all;
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* ------------------------------------------------------------ question */
  function pickDistractor(entry, allEntries) {
    const others = allEntries.filter((e) => e.ja !== entry.ja);
    // 同じ分野の語を優先すると紛らわしくなり、学習効果が上がる
    const sameCat = others.filter((e) => e.category === entry.category && e.unitId !== entry.unitId);
    const pool = sameCat.length >= 3 ? sameCat : others;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function nextQuestion() {
    if (!state.queue.length) {
      state.queue = shuffle(state.pool);
      // 周回時に直前と同じ問題が連続しないようにする
      if (state.current && state.queue.length > 1 && state.queue[0] === state.current.entry) {
        state.queue.push(state.queue.shift());
      }
    }
    const entry = state.queue.shift();
    const wrong = pickDistractor(entry, ctx.allEntries);
    const options = shuffle([
      { ja: entry.ja, correct: true },
      { ja: wrong.ja, correct: false },
    ]);
    state.current = { entry, options, selectedIdx: null };
  }

  function startQuiz() {
    state.pool = scopedEntries(ctx.allEntries);
    if (state.pool.length < 1 || ctx.allEntries.length < 2) return;
    state.queue = shuffle(state.pool);
    state.answered = 0;
    state.correct = 0;
    state.streak = 0;
    state.bestStreak = 0;
    state.missed = new Map();
    state.phase = "playing";
    nextQuestion();
    draw();
  }

  function answer(idx) {
    const cur = state.current;
    if (!cur || cur.selectedIdx !== null) return;
    cur.selectedIdx = idx;
    const ok = cur.options[idx].correct;
    state.answered += 1;
    if (ok) {
      state.correct += 1;
      state.streak += 1;
      state.bestStreak = Math.max(state.bestStreak, state.streak);
    } else {
      state.streak = 0;
      const key = cur.entry.en + "||" + cur.entry.ja;
      const prev = state.missed.get(key);
      state.missed.set(key, { entry: cur.entry, count: (prev ? prev.count : 0) + 1 });
    }
    draw();
  }

  function goNext() {
    if (!state.current || state.current.selectedIdx === null) return;
    nextQuestion();
    draw();
  }

  function finish() {
    state.phase = "result";
    draw();
  }

  function speak(text) {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text).replace(/~/g, " ").replace(/\(.*?\)/g, ""));
    u.lang = "en-US";
    u.rate = 0.9;
    window.speechSynthesis.speak(u);
  }

  /* -------------------------------------------------------------- render */
  function scopeLabel() {
    const { type, value } = state.scope;
    if (type === "category") return ctx.categoryLabel(value);
    if (type === "unit") {
      const u = ctx.units.find((x) => x.id === value);
      return u ? u.title : "ユニット";
    }
    return "すべてのユニット";
  }

  function drawSetup() {
    const { esc } = ctx;
    const all = ctx.allEntries;
    const cats = Array.from(new Set(ctx.units.map((u) => u.category)));
    const countFor = (fn) => all.filter(fn).length;
    const sel = state.scope;

    const chip = (type, value, label, count) => `
      <button class="filter-chip ${sel.type === type && sel.value === value ? "active" : ""}"
              data-quiz-scope-type="${esc(type)}" data-quiz-scope-value="${esc(value)}">
        ${esc(label)} <span class="chip-count">${count}</span>
      </button>`;

    const unitOptions = ctx.units
      .map((u) => {
        const n = countFor((e) => e.unitId === u.id);
        return `<option value="${esc(u.id)}" ${sel.type === "unit" && sel.value === u.id ? "selected" : ""}>${esc(u.title)}（${n}問）</option>`;
      })
      .join("");

    const poolSize = scopedEntries(all).length;
    const canStart = poolSize >= 1 && all.length >= 2;

    ctx.container.innerHTML = `
      <section class="quiz-panel">
        <span class="eyebrow">PHRASE QUIZ</span>
        <h1 class="quiz-title">熟語クイズ</h1>
        <p class="quiz-lead">
          英語の熟語・表現を見て、2択から正しい日本語を選びます。
          「中断」を押すまで連続で出題され、最後に結果と間違えた表現を振り返れます。
        </p>

        <h2 class="quiz-sub">出題範囲</h2>
        <div class="filter-bar">
          ${chip("all", "", "すべて", all.length)}
          ${cats.map((c) => chip("category", c, ctx.categoryLabel(c), countFor((e) => e.category === c))).join("")}
        </div>
        <div class="quiz-unit-row">
          <label for="quiz-unit-select" class="quiz-unit-label">ユニットを指定</label>
          <select id="quiz-unit-select" class="select-input">
            <option value="">（指定しない）</option>
            ${unitOptions}
          </select>
        </div>

        <div class="quiz-start-row">
          <span class="quiz-pool-count">出題範囲：${esc(scopeLabel())} ／ ${poolSize} 問</span>
          <button id="quiz-start" class="btn btn-primary" ${canStart ? "" : "disabled"}>クイズを始める</button>
        </div>
      </section>`;

    ctx.container.querySelectorAll("[data-quiz-scope-type]").forEach((b) => {
      b.addEventListener("click", () => {
        state.scope = {
          type: b.getAttribute("data-quiz-scope-type"),
          value: b.getAttribute("data-quiz-scope-value"),
        };
        draw();
      });
    });
    ctx.container.querySelector("#quiz-unit-select").addEventListener("change", (e) => {
      const v = e.target.value;
      state.scope = v ? { type: "unit", value: v } : { type: "all", value: "" };
      draw();
    });
    ctx.container.querySelector("#quiz-start").addEventListener("click", startQuiz);
  }

  function drawPlaying() {
    const { esc } = ctx;
    const cur = state.current;
    const answered = cur.selectedIdx !== null;
    const isOk = answered && cur.options[cur.selectedIdx].correct;
    const rate = state.answered ? Math.round((state.correct / state.answered) * 100) : 0;

    const optionsHtml = cur.options
      .map((o, i) => {
        let cls = "quiz-option";
        if (answered) {
          if (o.correct) cls += " is-correct";
          else if (i === cur.selectedIdx) cls += " is-wrong";
          else cls += " is-dim";
        }
        return `
          <button class="${cls}" data-quiz-option="${i}" ${answered ? "disabled" : ""}>
            <span class="quiz-option-key">${i + 1}</span>
            <span class="quiz-option-text">${esc(o.ja)}</span>
          </button>`;
      })
      .join("");

    const feedback = answered
      ? `
        <div class="quiz-feedback ${isOk ? "ok" : "ng"}">
          <strong>${isOk ? "正解！" : "不正解"}</strong>
          <span>${esc(cur.entry.en)} ＝ ${esc(cur.entry.ja)}</span>
        </div>
        <div class="quiz-next-row">
          <button class="btn btn-ghost btn-sm" data-quiz-open-unit="${esc(cur.entry.unitId)}">この表現が出るシナリオを見る</button>
          <button id="quiz-next" class="btn btn-primary">次の問題へ <span class="quiz-kbd">Enter</span></button>
        </div>`
      : `<p class="quiz-hint">キーボードの <span class="quiz-kbd">1</span> / <span class="quiz-kbd">2</span> でも回答できます。</p>`;

    ctx.container.innerHTML = `
      <section class="quiz-panel">
        <div class="quiz-topline">
          <div class="quiz-scoreboard">
            <div class="quiz-score"><span>正解</span><strong>${state.correct}</strong><em>/ ${state.answered}</em></div>
            <div class="quiz-score"><span>正答率</span><strong>${rate}%</strong></div>
            <div class="quiz-score ${state.streak >= 3 ? "hot" : ""}"><span>連続正解</span><strong>${state.streak}</strong></div>
          </div>
          <button id="quiz-stop" class="btn btn-outline btn-sm">中断して結果を見る</button>
        </div>

        <div class="quiz-card">
          <div class="quiz-card-meta">
            <span class="pill pill-category">${esc(ctx.categoryLabel(cur.entry.category))}</span>
            <span class="quiz-card-unit">${esc(cur.entry.unitTitle)}</span>
          </div>
          <div class="quiz-prompt-label">この英語の意味は？</div>
          <div class="quiz-prompt">
            <span id="quiz-phrase">${esc(cur.entry.en)}</span>
            <button id="quiz-speak" class="quiz-speak" aria-label="発音を聞く" title="発音を聞く">🔊</button>
          </div>
        </div>

        <div class="quiz-options">${optionsHtml}</div>
        ${feedback}
      </section>`;

    ctx.container.querySelectorAll("[data-quiz-option]").forEach((b) => {
      b.addEventListener("click", () => answer(Number(b.getAttribute("data-quiz-option"))));
    });
    ctx.container.querySelector("#quiz-stop").addEventListener("click", finish);
    ctx.container.querySelector("#quiz-speak").addEventListener("click", () => speak(cur.entry.en));
    ctx.container.querySelector("#quiz-next")?.addEventListener("click", goNext);
    ctx.container.querySelector("[data-quiz-open-unit]")?.addEventListener("click", (e) => {
      ctx.onOpenUnit(e.currentTarget.getAttribute("data-quiz-open-unit"));
    });
  }

  function drawResult() {
    const { esc } = ctx;
    const rate = state.answered ? Math.round((state.correct / state.answered) * 100) : 0;
    const missed = Array.from(state.missed.values()).sort((a, b) => b.count - a.count);

    ctx.container.innerHTML = `
      <section class="quiz-panel">
        <span class="eyebrow">RESULT</span>
        <h1 class="quiz-title">クイズ結果</h1>
        <p class="quiz-lead">範囲：${esc(scopeLabel())}</p>

        <div class="stats-grid">
          <div class="stat-card"><div class="stat-label">回答数</div><div class="stat-value">${state.answered}</div></div>
          <div class="stat-card"><div class="stat-label">正解数</div><div class="stat-value sage">${state.correct}</div></div>
          <div class="stat-card"><div class="stat-label">正答率</div><div class="stat-value ${rate >= 80 ? "sage" : "accent"}">${rate}%</div></div>
          <div class="stat-card"><div class="stat-label">最高連続正解</div><div class="stat-value">${state.bestStreak}</div></div>
        </div>

        <h2 class="quiz-sub">間違えた表現（${missed.length}）</h2>
        ${
          missed.length
            ? `<ul class="quiz-missed">${missed
                .map(
                  (m) => `
              <li>
                <div><strong>${esc(m.entry.en)}</strong><span>${esc(m.entry.ja)}</span></div>
                <button class="btn btn-ghost btn-sm" data-quiz-open-unit="${esc(m.entry.unitId)}">シナリオへ</button>
              </li>`
                )
                .join("")}</ul>`
            : `<p class="muted-text">${state.answered ? "間違いはありませんでした。素晴らしい！" : "まだ回答がありません。"}</p>`
        }

        <div class="quiz-result-actions">
          <button id="quiz-again" class="btn btn-primary">同じ範囲でもう一度</button>
          <button id="quiz-change" class="btn btn-outline">範囲を変える</button>
          <button id="quiz-exit" class="btn btn-ghost">教材一覧へ戻る</button>
        </div>
      </section>`;

    ctx.container.querySelector("#quiz-again").addEventListener("click", startQuiz);
    ctx.container.querySelector("#quiz-change").addEventListener("click", () => {
      state.phase = "setup";
      draw();
    });
    ctx.container.querySelector("#quiz-exit").addEventListener("click", () => ctx.onExit());
    ctx.container.querySelectorAll("[data-quiz-open-unit]").forEach((b) => {
      b.addEventListener("click", () => ctx.onOpenUnit(b.getAttribute("data-quiz-open-unit")));
    });
  }

  function draw() {
    if (!ctx) return;
    if (state.phase === "setup") drawSetup();
    else if (state.phase === "playing") drawPlaying();
    else drawResult();
  }

  /* --------------------------------------------------------------- mount */
  function onKey(e) {
    if (state.phase !== "playing" || !state.current) return;
    if (document.querySelector(".modal-backdrop:not(.hidden)")) return;
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const answered = state.current.selectedIdx !== null;
    if (!answered && (e.key === "1" || e.key === "2")) {
      answer(Number(e.key) - 1);
    } else if (answered && (e.key === "Enter" || e.key === " " || e.key === "ArrowRight")) {
      e.preventDefault();
      goNext();
    }
  }

  function mount(container, options) {
    unmount();
    ctx = {
      container,
      units: options.units,
      esc: options.esc,
      categoryLabel: options.categoryLabel,
      onExit: options.onExit,
      onOpenUnit: options.onOpenUnit,
      allEntries: buildEntries(options.units),
    };
    // 選択中の範囲が現在の教材に存在しなければリセット
    if (state.scope.type === "unit" && !options.units.some((u) => u.id === state.scope.value)) {
      state.scope = { type: "all", value: "" };
    }
    if (state.scope.type === "category" && !options.units.some((u) => u.category === state.scope.value)) {
      state.scope = { type: "all", value: "" };
    }
    state.phase = "setup";
    keyHandler = onKey;
    document.addEventListener("keydown", keyHandler);
    draw();
  }

  function unmount() {
    if (keyHandler) document.removeEventListener("keydown", keyHandler);
    keyHandler = null;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    ctx = null;
  }

  window.EchoQuiz = { mount, unmount };
})();
