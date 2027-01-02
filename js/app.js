/**
 * app.js — EchoTech Main Application Controller & View Renderers
 */
(function () {
  const Storage = window.EchoStorage;
  const Audio = window.EchoAudioEngine;
  const Importer = window.EchoImporter;
  const Quiz = window.EchoQuiz;
  const PhraseList = window.EchoPhraseList;

  const STEP_META = [
    { idx: 0, short: "長文", label: "STEP 0", title: "1分長文インプット（文脈をつかむ）" },
    { idx: 1, short: "スラッシュ", label: "STEP 1", title: "スラッシュ音読（意味のかたまりでつかむ）" },
    { idx: 2, short: "モノマネ", label: "STEP 2", title: "モノマネ音読（強弱とリズムを重ねる）" },
    { idx: 3, short: "思い出す", label: "STEP 3", title: "思い出し音読（脳の引き出しトレーニング）" },
    { idx: 4, short: "仕上げ", label: "STEP 4", title: "長文仕上げ（1分通しで重要2文を統合）" },
  ];

  const CATEGORY_LABELS = {
    ALL: "すべて",
    Electrical: "電気 (Electrical)",
    Mechanical: "機械 (Mechanical)",
    Software: "ソフト (Software)",
    Procurement: "購買 (Procurement)",
    Aerospace: "エアロスペース (Aerospace)",
    Quality: "品質 (Quality)",
    "Daily Office": "日常オフィス (Office)",
    "Sprint & Delivery": "スプリント・開発",
    "Incident & SRE": "障害対応・SRE",
    "Product & Scope": "プロダクト調整",
    Architecture: "アーキテクチャ",
    "Global Sync": "海外拠点連携",
    Dialogue: "二人会話 (Dialogue)",
    "Rental Car": "レンタカー (Rental Car)",
    "Camera Sensor": "カメラセンサ (Camera)",
    LiDAR: "LiDAR",
    "Computer Vision": "コンピュータビジョン (CV)",
    "2-Min Long": "2分長文 (2-Min)",
    "Numbers & Data": "数字・数値表現 (Numbers)",
  };

  function formatCategoryLabel(cat) {
    return CATEGORY_LABELS[cat] || cat;
  }

  function unitLengthLabel(unit) {
    return unit && (unit.category === "2-Min Long" || (unit.durationSec || 0) >= 80) ? "2分" : "1分";
  }

  // 二人会話ユニット用：話者バッジ（A / B）
  function speakerBadge(unit, s) {
    if (!unit.dialogue || !s.speaker) return "";
    const sp = (unit.speakers && unit.speakers[s.speaker]) || {};
    const cls = s.speaker === "B" ? "speaker-b" : "speaker-a";
    return `<span class="speaker-badge ${cls}" title="${esc(sp.role || "")}">${esc(sp.name || s.speaker)}</span>`;
  }

  let appState = Storage.load();

  const ui = {
    view: "home", // "home" | "training"
    selectedCategory: "ALL",
    searchQuery: "",
    unitId: null,
    step: 0,
    activeSentenceId: null,

    // Step 0 toggles
    showPassageJa: true,
    hidePassageEn: false,

    // Step 1 state
    revealedSlashChunks: new Set(),

    // Step 3 state
    recallMode: "cloze", // "cloze" | "keyword"
    revealedClozeChunks: new Set(),
    revealedKeywordAnswers: new Set(),
    shownRecallHints: new Set(),

    // Step 4 state
    finishMode: "cloze", // "normal" | "cloze" | "keyword"
    finishShowJa: false,
    finishRevealedCloze: new Set(),
    finishRevealedKeywords: new Set(),

    // Session timer
    timerRunning: false,
    sessionSeconds: 0,
    timerInterval: null,
  };

  // DOM References
  const mainEl = document.getElementById("main-view");
  const audioDock = document.getElementById("audio-dock");
  const dockPlayBtn = document.getElementById("dock-play-btn");
  const dockPlayIcon = document.getElementById("dock-play-icon");
  const dockRewindBtn = document.getElementById("dock-rewind-btn");
  const dockTrackLabel = document.getElementById("dock-track-label");
  const dockCurrentTime = document.getElementById("dock-current-time");
  const dockDuration = document.getElementById("dock-duration");
  const dockSeek = document.getElementById("dock-seek");
  const dockSpeedBtn = document.getElementById("dock-speed-btn");
  const dockLoopBtn = document.getElementById("dock-loop-btn");
  const dockRepBtn = document.getElementById("dock-rep-btn");

  const btnHome = document.getElementById("btn-home");
  const btnTimer = document.getElementById("btn-timer");
  const timerDot = document.getElementById("timer-dot");
  const timerDisplay = document.getElementById("timer-display");
  const btnOpenImporter = document.getElementById("btn-open-importer");
  const btnQuiz = document.getElementById("btn-quiz");
  const btnPhrases = document.getElementById("btn-phrases");

  const importerModal = document.getElementById("importer-modal");
  const btnCloseImporter = document.getElementById("btn-close-importer");
  const btnCancelImporter = document.getElementById("btn-cancel-importer");
  const importerTopic = document.getElementById("importer-topic");
  const importerLevel = document.getElementById("importer-level");
  const btnCopyPrompt = document.getElementById("btn-copy-prompt");
  const btnTogglePromptPreview = document.getElementById("btn-toggle-prompt-preview");
  const promptPreview = document.getElementById("prompt-preview");
  const importerJsonInput = document.getElementById("importer-json-input");
  const importerError = document.getElementById("importer-error");
  const btnSaveCustomUnit = document.getElementById("btn-save-custom-unit");

  const backupFileInput = document.getElementById("backup-file-input");
  const toastEl = document.getElementById("toast");
  let toastTimer = null;

  /* ========================================================================
     Utilities
     ======================================================================== */
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${String(rem).padStart(2, "0")}`;
  }

  function formatTimerMMSS(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2800);
  }

  function getCurrentUnit() {
    const all = Storage.getAllUnits(appState);
    return all.find((u) => u.id === ui.unitId) || null;
  }

  function normToken(w) {
    return String(w || "")
      .toLowerCase()
      .replace(/[^a-z0-9']/g, "");
  }

  function isStressedWord(word, stressList) {
    const nw = normToken(word);
    if (!nw || !Array.isArray(stressList)) return false;
    return stressList.some((st) => {
      const nst = normToken(st);
      return nst && (nw === nst || nw.startsWith(nst) || nst.startsWith(nw));
    });
  }

  /* ========================================================================
     Timer
     ======================================================================== */
  function startTimer() {
    if (ui.timerRunning) return;
    ui.timerRunning = true;
    timerDot.classList.add("running");
    ui.timerInterval = setInterval(() => {
      ui.sessionSeconds += 1;
      timerDisplay.textContent = formatTimerMMSS(ui.sessionSeconds);
      if (ui.sessionSeconds % 15 === 0) {
        appState.totalStudySeconds = (appState.totalStudySeconds || 0) + 15;
        Storage.save(appState);
      }
    }, 1000);
  }

  function toggleTimer() {
    if (ui.timerRunning) {
      ui.timerRunning = false;
      timerDot.classList.remove("running");
      clearInterval(ui.timerInterval);
    } else {
      startTimer();
    }
  }

  /* ========================================================================
     Audio Integration
     ======================================================================== */
  function buildFullTrack(unit) {
    return {
      id: `${unit.id}-full`,
      label: `${unitLengthLabel(unit)}長文：${unit.title}`,
      url: unit.audioUrl || null,
      sentences: unit.passage,
      durationSec: unit.durationSec || 50,
    };
  }

  function buildKeyTrack(unit, keyIdx) {
    const ks = unit.keySentences[keyIdx];
    return {
      id: `${unit.id}-key-${keyIdx}`,
      label: `KEY SENTENCE 0${keyIdx + 1}`,
      url: ks.audioUrl || null,
      text: ks.en,
      durationSec: ks.durationSec || 5,
    };
  }

  function syncDockUI(status) {
    dockPlayIcon.textContent = status.isPlaying ? "❚❚" : "▶";
    dockSpeedBtn.textContent = `${status.playbackRate}x`;
    dockLoopBtn.textContent = status.loop ? "ループ ON" : "ループ OFF";
    dockLoopBtn.classList.toggle("active", status.loop);
    if (status.track) {
      const modeTag = status.mode === "tts" ? " [TTS]" : "";
      dockTrackLabel.textContent = `${status.track.label}${modeTag}`;
    }
    // Sync inline speed/loop buttons if rendered on Step 2
    document.querySelectorAll("[data-speed-pill]").forEach((btn) => {
      const rate = Number(btn.getAttribute("data-speed-pill"));
      btn.classList.toggle("active", Math.abs(rate - status.playbackRate) < 0.01);
    });
    const inlineLoop = document.getElementById("step2-loop-toggle");
    if (inlineLoop) {
      inlineLoop.classList.toggle("active", status.loop);
      inlineLoop.textContent = status.loop ? "ループ再生：ON" : "ループ再生：OFF";
    }
  }

  Audio.onStateChange = (status) => {
    syncDockUI(status);
  };

  Audio.onTimeUpdate = (cur, dur) => {
    if (Audio.mode === "mp3") {
      dockCurrentTime.textContent = formatTime(cur);
      dockDuration.textContent = formatTime(dur);
      dockSeek.disabled = false;
      dockSeek.value = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
    } else {
      dockCurrentTime.textContent = `${cur}`;
      dockDuration.textContent = `${dur || 1}`;
      dockSeek.disabled = true;
      dockSeek.value = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
    }
  };

  Audio.onSentenceChange = (sentenceId) => {
    if (ui.activeSentenceId === sentenceId) return;
    ui.activeSentenceId = sentenceId;
    document.querySelectorAll(".passage-sentence").forEach((el) => {
      const isMatch = el.getAttribute("data-sentence-id") === sentenceId;
      el.classList.toggle("playing", isMatch);
    });
  };

  /* ========================================================================
     Navigation
     ======================================================================== */
  function openHome() {
    Audio.stop();
    Quiz.unmount();
    PhraseList.unmount();
    ui.view = "home";
    ui.unitId = null;
    audioDock.classList.add("hidden");
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openQuiz() {
    Audio.stop();
    PhraseList.unmount();
    ui.view = "quiz";
    ui.unitId = null;
    audioDock.classList.add("hidden");
    Quiz.mount(mainEl, {
      units: Storage.getAllUnits(appState),
      esc,
      categoryLabel: formatCategoryLabel,
      onExit: openHome,
      onOpenUnit: (unitId) => openUnit(unitId, 0),
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openPhraseList() {
    Audio.stop();
    Quiz.unmount();
    ui.view = "phrases";
    ui.unitId = null;
    audioDock.classList.add("hidden");
    PhraseList.mount(mainEl, {
      units: Storage.getAllUnits(appState),
      esc,
      categoryLabel: formatCategoryLabel,
      onExit: openHome,
      onOpenUnit: (unitId) => openUnit(unitId, 0),
      onOpenQuiz: openQuiz,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openUnit(unitId, initialStep = 0) {
    Audio.stop();
    Quiz.unmount();
    PhraseList.unmount();
    ui.view = "training";
    ui.unitId = unitId;
    ui.step = initialStep;
    ui.activeSentenceId = null;
    ui.revealedSlashChunks = new Set();
    ui.revealedClozeChunks = new Set();
    ui.revealedKeywordAnswers = new Set();
    ui.shownRecallHints = new Set();
    ui.finishRevealedCloze = new Set();
    ui.finishRevealedKeywords = new Set();

    const unit = getCurrentUnit();
    if (!unit) return openHome();

    startTimer();
    audioDock.classList.remove("hidden");
    loadDefaultTrackForStep(unit, initialStep);
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function switchStep(nextStep) {
    const unit = getCurrentUnit();
    if (!unit) return;
    Audio.stop();
    // Mark current step visited/practiced when moving forward
    if (nextStep > ui.step) {
      Storage.markStepDone(appState, unit.id, ui.step);
    }
    ui.step = nextStep;
    ui.activeSentenceId = null;
    loadDefaultTrackForStep(unit, nextStep);
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function loadDefaultTrackForStep(unit, step) {
    if (step === 0 || step === 4) {
      Audio.loadTrack(buildFullTrack(unit), false);
    } else if (unit.keySentences && unit.keySentences.length) {
      Audio.loadTrack(buildKeyTrack(unit, 0), false);
    }
  }

  /* ========================================================================
     Render: Home / Practice Note
     ======================================================================== */
  function renderHome() {
    const allUnits = Storage.getAllUnits(appState);
    const categories = ["ALL", ...Array.from(new Set(allUnits.map((u) => u.category)))];

    let totalReps = 0;
    let totalCompleted = 0;
    const dueUnits = [];

    allUnits.forEach((u) => {
      const p = Storage.getUnitProgress(appState, u.id);
      totalReps += p.reps || 0;
      if ((p.completions || 0) > 0) totalCompleted += 1;
      const rev = Storage.getReviewStatus(p);
      if (rev.isDue) dueUnits.push({ unit: u, progress: p });
    });

    const catCounts = { ALL: allUnits.length };
    allUnits.forEach((u) => {
      catCounts[u.category] = (catCounts[u.category] || 0) + 1;
    });

    const q = (ui.searchQuery || "").trim().toLowerCase();
    const filtered = allUnits.filter((u) => {
      const catOk = ui.selectedCategory === "ALL" || u.category === ui.selectedCategory;
      if (!catOk) return false;
      if (!q) return true;
      const haystack = [
        u.title,
        u.titleEn,
        u.category,
        formatCategoryLabel(u.category),
        u.summary,
        ...(u.keySentences || []).map((k) => k.en + " " + (k.keywords || []).join(" ")),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });

    const reviewHtml = dueUnits.length
      ? `
        <section class="review-section">
          <div class="section-header">
            <h2 class="section-title">今日の復習キュー <span class="pill pill-due">${dueUnits.length} 件</span></h2>
          </div>
          ${dueUnits
            .map(
              ({ unit, progress }) => `
            <div class="review-banner">
              <div class="review-banner-info">
                <strong>${esc(unit.title)}</strong>
                <span>${esc(unit.category)} ・ 累計音読 ${progress.reps}回 ・ 記憶が薄れる前に引き出しましょう</span>
              </div>
              <div class="step-controls">
                <button class="btn btn-primary btn-sm" data-open-unit="${esc(unit.id)}" data-open-step="3">Step 3 思い出しから復習</button>
                <button class="btn btn-outline btn-sm" data-open-unit="${esc(unit.id)}" data-open-step="4">Step 4 仕上げで復習</button>
              </div>
            </div>`
            )
            .join("")}
        </section>`
      : "";

    mainEl.innerHTML = `
      <section class="hero-panel">
        <div class="hero-top">
          <div>
            <span class="eyebrow">TECH BUSINESS ENGLISH STUDIO</span>
            <h1 class="hero-title">1分長文の中で、武器になる2文を口に刻む。</h1>
            <p class="hero-desc">
              スプリントレビュー・障害報告・スコープ調整・設計説明など、テック現場のリアルな1分長文をインプットし、重要2センテンスを「スラッシュ → モノマネ → 思い出し → 長文仕上げ」で定着させます。
            </p>
          </div>
          <div class="backup-actions">
            <button id="btn-hero-phrases" class="btn btn-secondary btn-sm">熟語一覧表を見る</button>
            <button id="btn-hero-quiz" class="btn btn-sage btn-sm">熟語クイズに挑戦</button>
            <button id="btn-export-backup" class="btn btn-outline btn-sm">データを保存</button>
            <button id="btn-import-backup" class="btn btn-outline btn-sm">読み込む</button>
          </div>
        </div>

        <div class="stats-grid">
          <div class="stat-card">
            <div class="stat-label">収録ユニット</div>
            <div class="stat-value">${allUnits.length}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">今日の復習目安</div>
            <div class="stat-value ${dueUnits.length ? "accent" : "sage"}">${dueUnits.length}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">累計音読回数</div>
            <div class="stat-value sage">${totalReps}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">仕上げ完了</div>
            <div class="stat-value">${totalCompleted} / ${allUnits.length}</div>
          </div>
        </div>
      </section>

      ${reviewHtml}

      <section>
        <div class="section-header">
          <h2 class="section-title">教材ライブラリ（1分長文 × 重要2文）</h2>
          <button id="btn-hero-add" class="btn btn-secondary btn-sm">+ Geminiで新しい長文を追加</button>
        </div>

        <div class="library-search-row">
          <input id="library-search-input" type="search" class="text-input library-search-input" placeholder="キーワード検索（例：EMI、公差、購買、TVAC、NCR、1on1…）" value="${esc(ui.searchQuery)}" />
          <span class="library-result-count">${filtered.length} / ${allUnits.length} 件表示</span>
        </div>

        <div class="filter-bar">
          ${categories
            .map(
              (cat) => `
            <button class="filter-chip ${ui.selectedCategory === cat ? "active" : ""}" data-cat="${esc(cat)}">
              ${esc(formatCategoryLabel(cat))} <span class="chip-count">${catCounts[cat] || 0}</span>
            </button>`
            )
            .join("")}
        </div>

        <div class="units-grid">
          ${
            filtered.length === 0
              ? `<div class="empty-search-state">条件に一致するユニットがありません。検索キーワードまたはカテゴリを変更してください。</div>`
              : filtered
                  .map((unit) => {
                    const prog = Storage.getUnitProgress(appState, unit.id);
                    const rev = Storage.getReviewStatus(prog);
                    const revClass =
                      rev.status === "due"
                        ? "pill-due"
                        : rev.status === "scheduled"
                        ? "pill-done"
                        : "pill-level";
                    const firstKey = unit.keySentences && unit.keySentences[0] ? unit.keySentences[0].en : "";
                    const stepsCount = (prog.stepsDone || []).length;

                    return `
                <article class="unit-card">
                  <div>
                    <div class="unit-card-badges">
                      <span class="pill pill-category">${esc(formatCategoryLabel(unit.category))}</span>
                      <span class="pill pill-level">${esc(unit.level)}</span>
                      ${unit.isCustom ? `<span class="pill pill-custom">Custom</span>` : ""}
                      <span class="pill ${revClass}">${esc(rev.label)}</span>
                    </div>
                    <h3 class="unit-card-title">${esc(unit.title)}</h3>
                    <div class="unit-card-title-en">${esc(unit.titleEn)}</div>
                    <p class="unit-card-summary">${esc(unit.summary)}</p>
                    <div class="unit-key-preview">
                      <div class="unit-key-preview-label">KEY SENTENCE 01 / 02</div>
                      <div>“${esc(firstKey)}”</div>
                    </div>
                  </div>
                  <div class="unit-card-footer">
                    <div class="unit-meta-text">
                      <span>約${unit.durationSec}秒・${unit.wordCount}語</span>
                      <span>音読 ${prog.reps}回</span>
                      <span>進捗 ${stepsCount}/5</span>
                    </div>
                    <div class="unit-card-actions">
                      ${
                        unit.isCustom
                          ? `<button class="btn-danger-ghost" data-delete-unit="${esc(unit.id)}" title="削除">削除</button>`
                          : ""
                      }
                      <button class="btn btn-sage btn-sm" data-open-unit="${esc(unit.id)}" data-open-step="0">
                        練習する
                      </button>
                    </div>
                  </div>
                </article>`;
                  })
                  .join("")
          }
        </div>
      </section>
    `;

    // Bind Home events
    mainEl.querySelectorAll("[data-open-unit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const uid = btn.getAttribute("data-open-unit");
        const st = Number(btn.getAttribute("data-open-step") || 0);
        openUnit(uid, st);
      });
    });

    mainEl.querySelectorAll("[data-cat]").forEach((chip) => {
      chip.addEventListener("click", () => {
        ui.selectedCategory = chip.getAttribute("data-cat");
        render();
      });
    });

    mainEl.querySelectorAll("[data-delete-unit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const uid = btn.getAttribute("data-delete-unit");
        if (confirm("このカスタム教材を削除しますか？")) {
          Storage.deleteCustomUnit(appState, uid);
          showToast("カスタム教材を削除しました。");
          render();
        }
      });
    });

    document.getElementById("btn-hero-add")?.addEventListener("click", openImporterModal);
    document.getElementById("btn-hero-phrases")?.addEventListener("click", openPhraseList);
    document.getElementById("btn-hero-quiz")?.addEventListener("click", openQuiz);
    document.getElementById("btn-export-backup")?.addEventListener("click", handleExportBackup);
    document.getElementById("btn-import-backup")?.addEventListener("click", () => backupFileInput.click());

    const searchInput = document.getElementById("library-search-input");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        const val = e.target.value;
        const pos = e.target.selectionStart;
        ui.searchQuery = val;
        render();
        const nextInput = document.getElementById("library-search-input");
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(pos, pos);
        }
      });
    }
  }

  /* ========================================================================
     Render: Training Workspace Shell + Active Step
     ======================================================================== */
  function renderTraining() {
    const unit = getCurrentUnit();
    if (!unit) return openHome();
    const prog = Storage.getUnitProgress(appState, unit.id);
    const doneSet = new Set(prog.stepsDone || []);

    let stepBodyHtml = "";
    if (ui.step === 0) stepBodyHtml = renderStep0(unit);
    else if (ui.step === 1) stepBodyHtml = renderStep1(unit);
    else if (ui.step === 2) stepBodyHtml = renderStep2(unit);
    else if (ui.step === 3) stepBodyHtml = renderStep3(unit);
    else if (ui.step === 4) stepBodyHtml = renderStep4(unit, prog);

    const prevMeta = STEP_META[ui.step - 1];
    const nextMeta = STEP_META[ui.step + 1];

    mainEl.innerHTML = `
      <div class="training-header">
        <div class="training-breadcrumb">
          <button id="btn-back-library" class="back-link">← 教材ライブラリへ戻る</button>
          <div class="training-badges">
            <span class="pill pill-category">${esc(unit.category)}</span>
            <span class="pill pill-level">${esc(unit.level)}・約${unit.durationSec}秒</span>
            <span class="pill pill-done" id="unit-rep-badge">音読 ${prog.reps}回</span>
          </div>
        </div>
        <div class="training-title-row">
          <h1 class="training-title">${esc(unit.title)}</h1>
          <span class="muted-text" style="margin:0;">${esc(unit.titleEn)}</span>
        </div>
      </div>

      <nav class="step-tabs" aria-label="学習ステップ">
        ${STEP_META.map(
          (m) => `
          <button class="step-tab ${ui.step === m.idx ? "active" : ""} ${doneSet.has(m.idx) ? "done" : ""}" data-step-tab="${m.idx}">
            <span class="step-tab-num">${m.label}</span>
            <span class="step-tab-label">${m.short}</span>
          </button>`
        ).join("")}
      </nav>

      <div id="step-content">${stepBodyHtml}</div>

      <div class="step-footer-nav">
        ${
          prevMeta
            ? `<button class="btn btn-outline" data-go-step="${prevMeta.idx}">← ${prevMeta.label} ${prevMeta.short}</button>`
            : `<span></span>`
        }
        ${
          nextMeta
            ? `<button class="btn btn-primary" data-go-step="${nextMeta.idx}">次へ：${nextMeta.label} ${nextMeta.short} →</button>`
            : `<button class="btn btn-outline" id="btn-footer-home">ライブラリへ戻る</button>`
        }
      </div>
    `;

    // Bind Shell events
    document.getElementById("btn-back-library")?.addEventListener("click", openHome);
    document.getElementById("btn-footer-home")?.addEventListener("click", openHome);
    mainEl.querySelectorAll("[data-step-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchStep(Number(btn.getAttribute("data-step-tab"))));
    });
    mainEl.querySelectorAll("[data-go-step]").forEach((btn) => {
      btn.addEventListener("click", () => switchStep(Number(btn.getAttribute("data-go-step"))));
    });

    // Bind Step-specific events
    if (ui.step === 0) bindStep0Events(unit);
    else if (ui.step === 1) bindStep1Events(unit);
    else if (ui.step === 2) bindStep2Events(unit);
    else if (ui.step === 3) bindStep3Events(unit);
    else if (ui.step === 4) bindStep4Events(unit);

    syncDockUI(Audio.getStatus());
  }

  /* ========================================================================
     STEP 0: 1-Minute Context Input
     ======================================================================== */
  function renderStep0(unit) {
    const len = unitLengthLabel(unit);
    return `
      <div class="step-banner">
        <div>
          <span class="eyebrow">STEP 00 — CONTEXT INPUT</span>
          <h2>${len}長文の流れと、重要2センテンスの位置をつかむ</h2>
          <p>まずは音声を聞きながら全体像を把握します。文をタップするとその箇所から再生できます。オレンジ枠の2文を次のステップで徹底定着させます。</p>
        </div>
        <div class="step-controls">
          <button id="btn-s0-play-full" class="btn btn-sage btn-sm">▶ ${len}全文を聞く</button>
          <button id="btn-s0-toggle-ja" class="toggle-pill ${ui.showPassageJa ? "active" : ""}">日本語訳</button>
          <button id="btn-s0-toggle-mask" class="toggle-pill ${ui.hidePassageEn ? "active" : ""}">リスニング（英文隠し）</button>
        </div>
      </div>

      <div class="scenario-box">
        <span><strong>場面：</strong>${esc(unit.scenario)}</span>
        <span>全${unit.passage.length}文・${unit.wordCount}語（約${unit.durationSec}秒）</span>
      </div>

      <div class="passage-card">
        ${unit.passage
          .map((s, i) => {
            const isKey = Boolean(s.isKey);
            const keyNum = typeof s.keyIndex === "number" ? s.keyIndex + 1 : "";
            return `
              <div class="passage-sentence ${isKey ? "is-key" : ""} ${ui.activeSentenceId === s.id ? "playing" : ""}" data-sentence-id="${esc(s.id)}">
                <div class="passage-sentence-head">
                  <span class="sentence-idx">${String(i + 1).padStart(2, "0")}</span>
                  ${speakerBadge(unit, s)}
                  ${isKey ? `<span class="key-badge">KEY SENTENCE 0${keyNum}</span>` : ""}
                </div>
                <div class="passage-en ${ui.hidePassageEn ? "masked-all" : ""}">${esc(s.en)}</div>
                ${ui.showPassageJa ? `<div class="passage-ja">${esc(s.ja)}</div>` : ""}
              </div>`;
          })
          .join("")}
      </div>
    `;
  }

  function bindStep0Events(unit) {
    document.getElementById("btn-s0-play-full")?.addEventListener("click", () => {
      Audio.loadTrack(buildFullTrack(unit), true);
    });
    document.getElementById("btn-s0-toggle-ja")?.addEventListener("click", () => {
      ui.showPassageJa = !ui.showPassageJa;
      render();
    });
    document.getElementById("btn-s0-toggle-mask")?.addEventListener("click", () => {
      ui.hidePassageEn = !ui.hidePassageEn;
      render();
    });
    mainEl.querySelectorAll(".passage-sentence").forEach((el) => {
      el.addEventListener("click", () => {
        const sid = el.getAttribute("data-sentence-id");
        Audio.loadTrack(buildFullTrack(unit), true, sid);
      });
    });
  }

  /* ========================================================================
     STEP 1: Slash Reading (Video Level 1)
     ======================================================================== */
  function renderStep1(unit) {
    const totalChunks = unit.keySentences.reduce((acc, ks) => acc + ks.chunks.length, 0);
    const allRevealed = ui.revealedSlashChunks.size >= totalChunks && totalChunks > 0;

    return `
      <div class="step-banner">
        <div>
          <span class="eyebrow">STEP 01 — SLASH READING</span>
          <h2>意味のかたまり（チャンク）で、前からつかむ</h2>
          <p>文字だけを追う“お経音読”を防ぐステップです。チャンクごとの意味を頭の中で思い浮かべてからタップして確認し、前から順に声に出しましょう。</p>
        </div>
        <div class="step-controls">
          <button id="btn-s1-toggle-all" class="btn btn-secondary btn-sm">
            ${allRevealed ? "意味をすべて隠す" : "意味をまとめて見る"}
          </button>
        </div>
      </div>

      ${unit.keySentences
        .map(
          (ks, kIdx) => `
        <section class="key-sentence-card">
          <div class="key-card-head">
            <span class="key-card-label">KEY SENTENCE 0${kIdx + 1}</span>
            <div class="key-card-actions">
              <button class="btn btn-outline btn-sm" data-play-key="${kIdx}">▶ 1文を聞く</button>
              <button class="btn btn-secondary btn-sm" data-rep-step="1">音読 +1</button>
            </div>
          </div>

          <div class="slash-row">
            ${ks.chunks
              .map((ch, cIdx) => {
                const key = `${kIdx}-${cIdx}`;
                const rev = ui.revealedSlashChunks.has(key);
                const divider = cIdx < ks.chunks.length - 1 ? `<span class="slash-divider" aria-hidden="true">/</span>` : "";
                return `
                  <button class="slash-chunk-card ${rev ? "revealed" : ""}" data-slash-chunk="${key}">
                    <span class="slash-chunk-en">${esc(ch.en)}</span>
                    ${
                      rev
                        ? `<span class="slash-chunk-ja">${esc(ch.ja)}</span>`
                        : `<span class="slash-chunk-prompt">意味を思い浮かべて、タップ</span>`
                    }
                  </button>${divider}`;
              })
              .join("")}
          </div>

          ${
            ks.note
              ? `<div class="phrase-note"><strong>実務ポイント:</strong>${esc(ks.note)}</div>`
              : ""
          }
        </section>`
        )
        .join("")}
    `;
  }

  function bindStep1Events(unit) {
    document.getElementById("btn-s1-toggle-all")?.addEventListener("click", () => {
      const allKeys = [];
      unit.keySentences.forEach((ks, kIdx) => ks.chunks.forEach((_, cIdx) => allKeys.push(`${kIdx}-${cIdx}`)));
      if (ui.revealedSlashChunks.size >= allKeys.length) {
        ui.revealedSlashChunks.clear();
      } else {
        allKeys.forEach((k) => ui.revealedSlashChunks.add(k));
      }
      render();
    });

    mainEl.querySelectorAll("[data-slash-chunk]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-slash-chunk");
        if (ui.revealedSlashChunks.has(key)) ui.revealedSlashChunks.delete(key);
        else ui.revealedSlashChunks.add(key);
        render();
      });
    });

    bindKeyAudioAndRepButtons(unit);
  }

  /* ========================================================================
     STEP 2: Shadow / Imitate Prosody (Video Level 2)
     ======================================================================== */
  function renderPitchSvg(stressed) {
    if (stressed) {
      return `
        <svg class="prosody-arc" viewBox="0 0 60 18" preserveAspectRatio="none" aria-hidden="true">
          <path d="M 2 15 Q 30 -2 58 15" fill="none" stroke="#d86522" stroke-width="2.8" stroke-linecap="round" />
        </svg>`;
    }
    return `
      <svg class="prosody-arc" viewBox="0 0 60 18" preserveAspectRatio="none" aria-hidden="true">
        <path d="M 2 14 Q 30 11 58 14" fill="none" stroke="#9eb0a9" stroke-width="1.8" stroke-linecap="round" />
      </svg>`;
  }

  function renderStep2(unit) {
    const rate = Audio.playbackRate;
    const isLoop = Audio.loop;

    return `
      <div class="step-banner">
        <div>
          <span class="eyebrow">STEP 02 — IMITATE &amp; OVERLAP</span>
          <h2>強弱とリズムをそっくり真似して重ね読みする</h2>
          <p><strong>オレンジの語を「少し長く・少し高く」</strong>発音し、各番号行（チャンク）は単語の間を止めずに一息でつなげて音声に重ねましょう。</p>
        </div>
        <div class="step-controls">
          <div class="segmented-control" aria-label="再生速度">
            ${Audio.speeds
              .map(
                (spd) => `
              <button class="seg-btn ${Math.abs(rate - spd) < 0.01 ? "active" : ""}" data-speed-pill="${spd}">${spd}x</button>`
              )
              .join("")}
          </div>
          <button id="step2-loop-toggle" class="toggle-pill ${isLoop ? "active" : ""}">
            ループ再生：${isLoop ? "ON" : "OFF"}
          </button>
        </div>
      </div>

      ${unit.keySentences
        .map(
          (ks, kIdx) => `
        <section class="key-sentence-card">
          <div class="key-card-head">
            <span class="key-card-label">KEY SENTENCE 0${kIdx + 1} — オーバーラッピング</span>
            <div class="key-card-actions">
              <button class="btn btn-sage btn-sm" data-play-key="${kIdx}">▶ お手本を再生</button>
              <button class="btn btn-secondary btn-sm" data-rep-step="2">重ね読み +1</button>
            </div>
          </div>

          <div class="prosody-list">
            ${ks.chunks
              .map((ch, cIdx) => {
                const words = ch.en.split(/\s+/).filter(Boolean);
                return `
                  <div class="prosody-line">
                    <div class="prosody-num">${cIdx + 1}</div>
                    <div class="prosody-content">
                      <div class="prosody-words">
                        ${words
                          .map((w) => {
                            const stressed = isStressedWord(w, ch.stress);
                            return `
                              <span class="prosody-word ${stressed ? "stressed" : ""}">
                                ${renderPitchSvg(stressed)}
                                <span class="prosody-token">${esc(w)}</span>
                              </span>`;
                          })
                          .join("")}
                      </div>
                      <div class="prosody-breath-bar">
                        <span class="breath-line"></span>
                        <span>一息でつなげて言う</span>
                      </div>
                      <div class="prosody-ja-sub">${esc(ch.ja)}</div>
                    </div>
                  </div>`;
              })
              .join("")}
          </div>
        </section>`
        )
        .join("")}
    `;
  }

  function bindStep2Events(unit) {
    mainEl.querySelectorAll("[data-speed-pill]").forEach((btn) => {
      btn.addEventListener("click", () => {
        Audio.setSpeed(Number(btn.getAttribute("data-speed-pill")));
      });
    });
    document.getElementById("step2-loop-toggle")?.addEventListener("click", () => {
      Audio.toggleLoop();
    });
    bindKeyAudioAndRepButtons(unit);
  }

  /* ========================================================================
     STEP 3: Recall / Retrieval Training (Video Level 3)
     ======================================================================== */
  function renderStep3(unit) {
    const isCloze = ui.recallMode === "cloze";

    return `
      <div class="step-banner">
        <div>
          <span class="eyebrow">STEP 03 — RETRIEVAL PRACTICE</span>
          <h2>見ずに脳の引き出しから引っ張り出して声に出す</h2>
          <p>
            ${
              isCloze
                ? "隠れたチャンクを思い出して1文まるごと声に出してから、タップまたは音声で答えを確認しましょう。"
                : "キーワードだけを頼りに全文を口頭で組み立てましょう。声に出してから答えとお手本音声を確認します。"
            }
          </p>
        </div>
        <div class="step-controls">
          <div class="segmented-control">
            <button class="seg-btn ${isCloze ? "active" : ""}" data-recall-mode="cloze">穴埋め</button>
            <button class="seg-btn ${!isCloze ? "active" : ""}" data-recall-mode="keyword">キーワード</button>
          </div>
          <button id="btn-s3-reset" class="btn btn-ghost btn-sm">すべて隠す</button>
        </div>
      </div>

      ${unit.keySentences
        .map((ks, kIdx) => {
          const showHint = ui.shownRecallHints.has(kIdx);

          if (isCloze) {
            return `
              <section class="key-sentence-card">
                <div class="key-card-head">
                  <span class="key-card-label">KEY SENTENCE 0${kIdx + 1} — チャンク穴埋め</span>
                  <div class="key-card-actions">
                    <button class="btn btn-ghost btn-sm" data-toggle-hint="${kIdx}">
                      ${showHint ? "日本語ヒントを隠す" : "日本語ヒント"}
                    </button>
                    <button class="btn btn-outline btn-sm" data-play-key="${kIdx}">▶ お手本で確かめる</button>
                    <button class="btn btn-secondary btn-sm" data-rep-step="3">言えた +1</button>
                  </div>
                </div>

                <div class="cloze-flow">
                  ${ks.chunks
                    .map((ch, cIdx) => {
                      if (!ch.maskInCloze) {
                        return `<span class="cloze-visible-chunk">${esc(ch.en)}</span>`;
                      }
                      const ck = `${kIdx}-${cIdx}`;
                      const rev = ui.revealedClozeChunks.has(ck);
                      return `
                        <button class="cloze-blank-btn ${rev ? "revealed" : ""}" data-cloze-chunk="${ck}">
                          ${rev ? esc(ch.en) : "思い出して声に出す → タップ"}
                        </button>`;
                    })
                    .join("")}
                </div>

                ${showHint ? `<div class="hint-box"><strong>日本語ヒント：</strong>${esc(ks.ja)}</div>` : ""}
              </section>`;
          }

          const ansShown = ui.revealedKeywordAnswers.has(kIdx);
          return `
            <section class="key-sentence-card">
              <div class="key-card-head">
                <span class="key-card-label">KEY SENTENCE 0${kIdx + 1} — キーワード想起</span>
                <div class="key-card-actions">
                  <button class="btn btn-ghost btn-sm" data-toggle-hint="${kIdx}">
                    ${showHint ? "日本語ヒントを隠す" : "日本語ヒント"}
                  </button>
                  <button class="btn btn-outline btn-sm" data-play-key="${kIdx}">▶ お手本で確かめる</button>
                  <button class="btn btn-secondary btn-sm" data-rep-step="3">言えた +1</button>
                </div>
              </div>

              <div class="keyword-stage">
                <div class="keyword-chips">
                  ${ks.keywords.map((kw) => `<span class="keyword-chip">${esc(kw)}</span>`).join("")}
                </div>
                <button class="btn btn-primary btn-sm" data-toggle-kw-ans="${kIdx}">
                  ${ansShown ? "答えを隠す" : "言ってから、答えを見る"}
                </button>
                ${
                  ansShown
                    ? `<div class="recall-answer-box">${esc(ks.en)}</div>`
                    : ""
                }
                ${showHint ? `<div class="hint-box"><strong>日本語ヒント：</strong>${esc(ks.ja)}</div>` : ""}
              </div>
            </section>`;
        })
        .join("")}
    `;
  }

  function bindStep3Events(unit) {
    mainEl.querySelectorAll("[data-recall-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ui.recallMode = btn.getAttribute("data-recall-mode");
        render();
      });
    });

    document.getElementById("btn-s3-reset")?.addEventListener("click", () => {
      ui.revealedClozeChunks.clear();
      ui.revealedKeywordAnswers.clear();
      ui.shownRecallHints.clear();
      render();
    });

    mainEl.querySelectorAll("[data-cloze-chunk]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-cloze-chunk");
        if (ui.revealedClozeChunks.has(key)) ui.revealedClozeChunks.delete(key);
        else ui.revealedClozeChunks.add(key);
        render();
      });
    });

    mainEl.querySelectorAll("[data-toggle-kw-ans]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-toggle-kw-ans"));
        if (ui.revealedKeywordAnswers.has(idx)) ui.revealedKeywordAnswers.delete(idx);
        else ui.revealedKeywordAnswers.add(idx);
        render();
      });
    });

    mainEl.querySelectorAll("[data-toggle-hint]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-toggle-hint"));
        if (ui.shownRecallHints.has(idx)) ui.shownRecallHints.delete(idx);
        else ui.shownRecallHints.add(idx);
        render();
      });
    });

    bindKeyAudioAndRepButtons(unit);
  }

  /* ========================================================================
     STEP 4: 1-Minute Passage Finish (Integration Challenge)
     ======================================================================== */
  function renderStep4(unit, prog) {
    const rev = Storage.getReviewStatus(prog);
    const len = unitLengthLabel(unit);

    return `
      <div class="step-banner">
        <div>
          <span class="eyebrow">STEP 04 — PASSAGE INTEGRATION FINISH</span>
          <h2>${len}長文の中で、重要2文を記憶から引き出して読み切る</h2>
          <p>Step 1〜3で鍛えた重要2文を、実際のビジネス長文の流れに統合します。「重要2文を穴埋め」または「キーワード」モードで${len}間通し音読に挑戦しましょう。</p>
        </div>
        <div class="step-controls">
          <div class="segmented-control">
            <button class="seg-btn ${ui.finishMode === "normal" ? "active" : ""}" data-finish-mode="normal">通常（強調）</button>
            <button class="seg-btn ${ui.finishMode === "cloze" ? "active" : ""}" data-finish-mode="cloze">重要2文を穴埋め</button>
            <button class="seg-btn ${ui.finishMode === "keyword" ? "active" : ""}" data-finish-mode="keyword">重要2文をキーワード</button>
          </div>
          <button id="btn-s4-play-full" class="btn btn-sage btn-sm">▶ ${len}通し再生</button>
          <button id="btn-s4-toggle-ja" class="toggle-pill ${ui.finishShowJa ? "active" : ""}">日本語訳</button>
        </div>
      </div>

      <div class="passage-card">
        ${unit.passage
          .map((s, i) => {
            const isKey = Boolean(s.isKey);
            const kIdx = typeof s.keyIndex === "number" ? s.keyIndex : -1;
            const ks = isKey && kIdx >= 0 ? unit.keySentences[kIdx] : null;

            let bodyHtml = `<div class="passage-en">${esc(s.en)}</div>`;

            if (ks && ui.finishMode === "cloze") {
              bodyHtml = `
                <div class="inline-cloze-wrap">
                  ${ks.chunks
                    .map((ch, cIdx) => {
                      if (!ch.maskInCloze) {
                        return `<span class="inline-chunk-plain">${esc(ch.en)}</span>`;
                      }
                      const fk = `${kIdx}-${cIdx}`;
                      const revChunk = ui.finishRevealedCloze.has(fk);
                      return `
                        <button class="inline-chunk-mask ${revChunk ? "revealed" : ""}" data-finish-cloze="${fk}">
                          ${revChunk ? esc(ch.en) : "思い出す（タップ）"}
                        </button>`;
                    })
                    .join("")}
                </div>`;
            } else if (ks && ui.finishMode === "keyword") {
              const revKw = ui.finishRevealedKeywords.has(kIdx);
              bodyHtml = revKw
                ? `
                  <div class="passage-en">${esc(s.en)}</div>
                  <div style="margin-top:6px;">
                    <button class="btn btn-ghost btn-sm" data-finish-kw="${kIdx}">キーワード表示に戻す</button>
                  </div>`
                : `
                  <div class="inline-kw-box">
                    ${ks.keywords.map((kw) => `<span class="pill pill-category" style="font-size:14px;padding:5px 12px;">${esc(kw)}</span>`).join("")}
                    <button class="btn btn-outline btn-sm" data-finish-kw="${kIdx}">答えを見る</button>
                  </div>`;
            }

            return `
              <div class="passage-sentence ${isKey ? "is-key" : ""} ${ui.activeSentenceId === s.id ? "playing" : ""}" data-sentence-id="${esc(s.id)}">
                <div class="passage-sentence-head">
                  <span class="sentence-idx">${String(i + 1).padStart(2, "0")}</span>
                  ${speakerBadge(unit, s)}
                  ${isKey ? `<span class="key-badge">KEY SENTENCE 0${kIdx + 1}</span>` : ""}
                </div>
                ${bodyHtml}
                ${ui.finishShowJa ? `<div class="passage-ja">${esc(s.ja)}</div>` : ""}
              </div>`;
          })
          .join("")}
      </div>

      <div class="finish-complete-card">
        <div>
          <h3>${len}通し音読が終わったら完了を記録しましょう</h3>
          <p>
            完了回数：${prog.completions}回 ・ 現在の復習ステータス：${esc(rev.label)}（完了すると間隔反復で次回の復習日を自動設定します）
          </p>
        </div>
        <button id="btn-complete-finish" class="btn btn-primary">
          ✓ このユニットの仕上げを完了
        </button>
      </div>
    `;
  }

  function bindStep4Events(unit) {
    mainEl.querySelectorAll("[data-finish-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ui.finishMode = btn.getAttribute("data-finish-mode");
        ui.finishRevealedCloze.clear();
        ui.finishRevealedKeywords.clear();
        render();
      });
    });

    document.getElementById("btn-s4-play-full")?.addEventListener("click", () => {
      Audio.loadTrack(buildFullTrack(unit), true);
    });

    document.getElementById("btn-s4-toggle-ja")?.addEventListener("click", () => {
      ui.finishShowJa = !ui.finishShowJa;
      render();
    });

    mainEl.querySelectorAll("[data-finish-cloze]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const fk = btn.getAttribute("data-finish-cloze");
        if (ui.finishRevealedCloze.has(fk)) ui.finishRevealedCloze.delete(fk);
        else ui.finishRevealedCloze.add(fk);
        render();
      });
    });

    mainEl.querySelectorAll("[data-finish-kw]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const idx = Number(btn.getAttribute("data-finish-kw"));
        if (ui.finishRevealedKeywords.has(idx)) ui.finishRevealedKeywords.delete(idx);
        else ui.finishRevealedKeywords.add(idx);
        render();
      });
    });

    mainEl.querySelectorAll(".passage-sentence").forEach((el) => {
      el.addEventListener("click", () => {
        const sid = el.getAttribute("data-sentence-id");
        Audio.loadTrack(buildFullTrack(unit), true, sid);
      });
    });

    document.getElementById("btn-complete-finish")?.addEventListener("click", () => {
      const { nextDays } = Storage.completeUnitFinish(appState, unit.id);
      showToast(`仕上げ完了！次回の復習目安は ${nextDays}日後 に設定されました。`);
      render();
    });
  }

  function bindKeyAudioAndRepButtons(unit) {
    mainEl.querySelectorAll("[data-play-key]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const kIdx = Number(btn.getAttribute("data-play-key"));
        Audio.loadTrack(buildKeyTrack(unit, kIdx), true);
      });
    });
    mainEl.querySelectorAll("[data-rep-step]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const stIdx = Number(btn.getAttribute("data-rep-step"));
        const p = Storage.incrementRep(appState, unit.id, 1);
        Storage.markStepDone(appState, unit.id, stIdx);
        const badge = document.getElementById("unit-rep-badge");
        if (badge) badge.textContent = `音読 ${p.reps}回`;
        showToast(`音読を記録しました（累計 ${p.reps}回）`);
      });
    });
  }

  /* ========================================================================
     Importer Modal (Gemini Hybrid Workflow)
     ======================================================================== */
  function refreshPromptPreview() {
    promptPreview.textContent = Importer.buildGeminiPrompt(importerTopic.value, importerLevel.value);
  }

  function openImporterModal() {
    importerError.classList.add("hidden");
    importerError.textContent = "";
    refreshPromptPreview();
    importerModal.classList.remove("hidden");
  }

  function closeImporterModal() {
    importerModal.classList.add("hidden");
  }

  function handleSaveCustomUnit() {
    importerError.classList.add("hidden");
    try {
      const unit = Importer.validateAndNormalizeUnit(importerJsonInput.value);
      Storage.addCustomUnit(appState, unit);
      importerJsonInput.value = "";
      closeImporterModal();
      showToast(`「${unit.title}」を登録しました！`);
      openUnit(unit.id, 0);
    } catch (err) {
      importerError.textContent = err.message || "JSONの読み込みに失敗しました。";
      importerError.classList.remove("hidden");
    }
  }

  /* ========================================================================
     Backup Export / Import
     ======================================================================== */
  function handleExportBackup() {
    const json = Storage.exportBackupJson(appState);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `echotech-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("学習データとカスタム教材をJSONで保存しました。");
  }

  backupFileInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        appState = Storage.importBackupJson(String(reader.result || ""));
        showToast("バックアップデータを復元しました。");
        render();
      } catch (err) {
        showToast(err.message || "復元に失敗しました。");
      }
      backupFileInput.value = "";
    };
    reader.readAsText(file);
  });

  /* ========================================================================
     Global Event Listeners
     ======================================================================== */
  btnHome.addEventListener("click", openHome);
  btnPhrases.addEventListener("click", openPhraseList);
  btnQuiz.addEventListener("click", openQuiz);
  btnTimer.addEventListener("click", toggleTimer);
  btnOpenImporter.addEventListener("click", openImporterModal);
  btnCloseImporter.addEventListener("click", closeImporterModal);
  btnCancelImporter.addEventListener("click", closeImporterModal);
  importerModal.addEventListener("click", (e) => {
    if (e.target === importerModal) closeImporterModal();
  });

  importerTopic.addEventListener("input", refreshPromptPreview);
  importerLevel.addEventListener("change", refreshPromptPreview);

  btnCopyPrompt.addEventListener("click", async () => {
    const prompt = Importer.buildGeminiPrompt(importerTopic.value, importerLevel.value);
    try {
      await navigator.clipboard.writeText(prompt);
      showToast("Gemini用プロンプトをコピーしました！Geminiに貼り付けてください。");
    } catch {
      promptPreview.textContent = prompt;
      promptPreview.classList.remove("hidden");
      showToast("下のプレビュー欄からプロンプトをコピーしてください。");
    }
  });

  btnTogglePromptPreview.addEventListener("click", () => {
    refreshPromptPreview();
    promptPreview.classList.toggle("hidden");
  });

  btnSaveCustomUnit.addEventListener("click", handleSaveCustomUnit);

  // Audio Dock Listeners
  dockPlayBtn.addEventListener("click", () => Audio.togglePlay());
  dockRewindBtn.addEventListener("click", () => Audio.rewind(3));
  dockSeek.addEventListener("input", () => Audio.seekPercent(Number(dockSeek.value)));
  dockSpeedBtn.addEventListener("click", () => Audio.cycleSpeed());
  dockLoopBtn.addEventListener("click", () => Audio.toggleLoop());
  dockRepBtn.addEventListener("click", () => {
    const unit = getCurrentUnit();
    if (!unit) return;
    const p = Storage.incrementRep(appState, unit.id, 1);
    Storage.markStepDone(appState, unit.id, ui.step);
    const badge = document.getElementById("unit-rep-badge");
    if (badge) badge.textContent = `音読 ${p.reps}回`;
    showToast(`音読を記録しました（累計 ${p.reps}回）`);
  });

  /* ========================================================================
     Render Dispatch & Boot
     ======================================================================== */
  function render() {
    if (ui.view === "quiz" || ui.view === "phrases") return; // 専用モジュール側で再描画する
    if (ui.view === "home") renderHome();
    else renderTraining();
  }

  render();
})();
