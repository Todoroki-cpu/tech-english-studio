/**
 * importer.js — Gemini Hybrid Prompt Builder & Custom Unit JSON Validator
 */
(function () {
  function buildGeminiPrompt(topic, level) {
    const cleanTopic = (topic || "").trim() || "テック業界のビジネス会議・エンジニア間のコミュニケーション";
    const cleanLevel = level || "B1+";
    return `あなたは英語教育とテック業界のグローバル実務に精通した教材設計者です。
以下の条件で「約1分間（120〜145語・8〜9文）のビジネス英語長文」と、その長文の中に自然に組み込まれた「重要2センテンス（音読・暗唱用）」の学習ユニットJSONを1つだけ生成してください。

【テーマ・シチュエーション】
${cleanTopic}

【英語レベル】
CEFR ${cleanLevel}（自然で実務的、無駄に難しすぎず会議でそのまま口に出せる表現）

【設計ルール】
1. passage は 8〜9文、合計120〜145語（約50〜60秒の自然なスピーチ／報告）。
2. その中から、応用範囲が広くそのまま武器になる「重要2文」を選び、passage内の該当2文に "isKey": true と "keyIndex": 0 / 1 を付ける。
3. 重要2文はそれぞれ12〜17語程度にし、keySentences に3〜4個のチャンク（意味の塊）へ分解する。
4. 各チャンクには stress（強く・少し長く高く発音する重要な内容語の配列）と maskInCloze（穴埋め問題で隠すチャンクに true を2個程度）を設定する。
5. keywords は全文を思い出す手がかりとなる3〜4語句を設定する。
6. 出力は有効なJSONオブジェクトのみ（前後の挨拶や説明文は不要）。

【出力JSONスキーマ】
{
  "title": "日本語のユニットタイトル（20文字以内）",
  "titleEn": "Short English Title",
  "category": "Custom Tech",
  "level": "${cleanLevel}",
  "summary": "この場面の簡潔な日本語要約（1文）",
  "scenario": "誰が誰にどんな状況で話しているか（1文）",
  "passage": [
    { "id": "s1", "en": "First sentence.", "ja": "1文目の自然な日本語訳。" },
    { "id": "s4", "en": "Key sentence one here.", "ja": "重要1文目の日本語訳。", "isKey": true, "keyIndex": 0 }
  ],
  "keySentences": [
    {
      "sentenceId": "s4",
      "chunks": [
        { "en": "Chunk one", "ja": "チャンク1の意味", "stress": ["Chunk"], "maskInCloze": true },
        { "en": "chunk two.", "ja": "チャンク2の意味", "stress": ["two"], "maskInCloze": false }
      ],
      "keywords": ["keyword1", "keyword2", "keyword3"],
      "note": "この表現がテック現場でどう役立つかのワンポイント解説（日本語）"
    }
  ]
}`;
  }

  function extractJsonString(raw) {
    const trimmed = (raw || "").trim();
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch) return fenceMatch[1].trim();
    const firstBrace = trimmed.indexOf("{");
    const lastBrace = trimmed.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return trimmed.slice(firstBrace, lastBrace + 1);
    }
    return trimmed;
  }
  // Geminiが出力しがちな別キー・別形式（文字列・文字列配列・会話形式）を passage 配列に正規化する
  function resolvePassage(parsed) {
    const candidates = ["passage", "Passage", "sentences", "lines", "dialogue", "conversation", "script", "text"];
    for (const key of candidates) {
      let v = parsed[key];
      if (v === undefined || v === null) continue;
      if (typeof v === "string") {
        const parts = v.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) || [];
        v = parts.map((t) => t.trim()).filter(Boolean);
      }
      if (Array.isArray(v) && v.length) {
        return v.map((item) => {
          if (typeof item === "string") return { en: item };
          if (item && typeof item === "object") {
            return { ...item, en: item.en ?? item.text ?? item.english ?? item.sentence ?? item.line };
          }
          return item;
        });
      }
    }
    return null;
  }

  function validateAndNormalizeUnit(rawText) {
    if (/【出力JSONスキーマ】|【設計ルール】|あなたは英語教育と/.test(rawText || "")) {
      throw new Error(
        "貼り付けられたのはプロンプト（指示文）です。このプロンプトをGeminiに貼り付けて実行し、Geminiが出力したJSON（{ から } まで）をここに貼り付けてください。"
      );
    }
    const jsonStr = extractJsonString(rawText);
    let parsed;
    try {
      parsed = JSON.parse(jsonStr);
    } catch {
      throw new Error("JSONの構文エラーです。Geminiの出力全体（{ から } まで）をコピーして貼り付けてください。");
    }

    if (!parsed || typeof parsed !== "object") {
      throw new Error("JSONオブジェクトが見つかりません。");
    }
    if (!parsed.title || typeof parsed.title !== "string") {
      throw new Error("`title`（日本語タイトル）が必要です。");
    }
    const rawPassage = resolvePassage(parsed);
    if (!rawPassage || rawPassage.length < 3) {
      const found = Object.keys(parsed).join(", ") || "（なし）";
      const n = rawPassage ? rawPassage.length : 0;
      throw new Error(
        `\`passage\` には3文以上の配列が必要です（検出された文数: ${n}）。貼り付けたJSONのキー: ${found}。` +
          "Geminiの出力全体（{ から } まで）が途中で切れていないか、passage が空でないかを確認してください。"
      );
    }
    if (!Array.isArray(parsed.keySentences) || parsed.keySentences.length < 1) {
      throw new Error("`keySentences` に1〜2文の重要センテンス配列が必要です。");
    }

    const passage = rawPassage.map((s, idx) => {
      if (!s.en || typeof s.en !== "string") {
        throw new Error(`passage[${idx}] に英語テキスト (en) がありません。`);
      }
      const item = {
        id: s.id || `s${idx + 1}`,
        en: s.en.trim(),
        ja: (s.ja || "").trim(),
        isKey: Boolean(s.isKey),
        keyIndex: typeof s.keyIndex === "number" ? s.keyIndex : undefined,
      };
      if (s.speaker) item.speaker = String(s.speaker);
      return item;
    });

    const keySentences = parsed.keySentences.slice(0, 2).map((ks, idx) => {
      let target = passage.find((p) => p.id === ks.sentenceId);
      if (!target && ks.en) {
        target = passage.find((p) => p.en.toLowerCase() === ks.en.trim().toLowerCase());
      }
      if (!target) {
        const flagged = passage.filter((p) => p.isKey);
        target = flagged[idx] || passage[Math.min(idx + 2, passage.length - 1)];
      }
      target.isKey = true;
      target.keyIndex = idx;

      const chunks = Array.isArray(ks.chunks) && ks.chunks.length
        ? ks.chunks.map((c, cIdx) => ({
            en: String(c.en || "").trim(),
            ja: String(c.ja || "").trim(),
            stress: Array.isArray(c.stress) ? c.stress.map(String) : [],
            maskInCloze: typeof c.maskInCloze === "boolean" ? c.maskInCloze : cIdx % 2 === 1,
          }))
        : [{ en: target.en, ja: target.ja, stress: [], maskInCloze: true }];

      const keywords = Array.isArray(ks.keywords) && ks.keywords.length
        ? ks.keywords.map(String)
        : target.en.split(/\s+/).filter((w) => w.length > 4).slice(0, 4);

      return {
        sentenceId: target.id,
        en: target.en,
        ja: target.ja,
        chunks,
        keywords,
        note: String(ks.note || "").trim(),
        audioUrl: ks.audioUrl || null,
      };
    });

    const fullText = passage.map((s) => s.en).join(" ");
    const wordCount = fullText.split(/\s+/).filter(Boolean).length;
    const estDuration = Math.max(20, Math.round((wordCount / 145) * 60));

    return {
      id: `custom-${Date.now()}`,
      title: parsed.title.trim(),
      titleEn: String(parsed.titleEn || parsed.title).trim(),
      category: String(parsed.category || "Custom Tech").trim(),
      level: String(parsed.level || "B1+").trim(),
      summary: String(parsed.summary || "カスタム追加した1分ビジネス長文ユニット。").trim(),
      scenario: String(parsed.scenario || "テック現場の実践シチュエーション。").trim(),
      wordCount,
      durationSec: Number(parsed.durationSec) || estDuration,
      audioUrl: parsed.audioUrl || null,
      passage,
      keySentences,
      ...(parsed.dialogue === true && parsed.speakers ? { dialogue: true, speakers: parsed.speakers } : {}),
      isCustom: true,
    };
  }

  window.EchoImporter = {
    buildGeminiPrompt,
    validateAndNormalizeUnit,
  };
})();
