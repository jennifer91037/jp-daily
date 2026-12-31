/**
 * Ruby markup helpers and Web Speech API Japanese player.
 * Ruby syntax used across all lesson JSON files: {漢字|かんじ}
 */

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function stripRubyToPlain(text) {
  if (!text) return "";
  return String(text).replace(/\{([^|{}]+)\|([^|{}]+)\}/g, "$1");
}

/**
 * Renders {漢字|かんじ} into <ruby class="kanji-word">...</ruby>
 * and optionally highlights review words from prior lessons.
 */
export function renderRubyHtml(text, reviewWords = []) {
  if (!text) return "";
  const escaped = escapeHtml(text);
  let html = escaped.replace(
    /\{([^|{}]+)\|([^|{}]+)\}/g,
    (_, kanji, reading) =>
      `<ruby class="kanji-word" tabindex="0" role="button" aria-label="${kanji}（讀音：${reading}）">${kanji}<rt>${reading}</rt></ruby>`
  );

  // Gently highlight review words inside article sentences if provided
  if (Array.isArray(reviewWords) && reviewWords.length > 0) {
    const valid = reviewWords
      .map((w) => (typeof w === "string" ? w : w.word))
      .filter((w) => w && w.length >= 1)
      .sort((a, b) => b.length - a.length);

    for (const word of valid) {
      const safeWord = escapeHtml(word).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(<ruby[^>]*>${safeWord}<rt>[^<]*<\\/rt><\\/ruby>)`, "g");
      if (re.test(html)) {
        html = html.replace(
          re,
          `<span class="review-inline-mark" title="♻️ 複習舊詞">$1</span>`
        );
      }
    }
  }
  return html;
}

export class SpeechPlayer {
  constructor() {
    this.rate = 1.0;
    this.voice = null;
    this.playingSequence = false;
    this.sequenceId = 0;
    this.supported = typeof window !== "undefined" && "speechSynthesis" in window;

    if (this.supported) {
      this.loadVoice();
      if (typeof window.speechSynthesis.addEventListener === "function") {
        window.speechSynthesis.addEventListener("voiceschanged", () => this.loadVoice());
      } else {
        window.speechSynthesis.onvoiceschanged = () => this.loadVoice();
      }
    }
  }

  loadVoice() {
    if (!this.supported) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    const jaVoices = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith("ja"));
    if (jaVoices.length === 0) {
      this.voice = null;
      return null;
    }

    const preferredNames = [
      "Kyoko",
      "Otoya",
      "Google 日本語",
      "Nanami",
      "Haruka",
      "O-Ren",
      "Hattori",
      "Ayumi",
      "Ichiro",
    ];
    for (const name of preferredNames) {
      const found = jaVoices.find((v) => v.name && v.name.includes(name));
      if (found) {
        this.voice = found;
        return this.voice;
      }
    }
    this.voice = jaVoices[0];
    return this.voice;
  }

  hasJapaneseVoice() {
    if (!this.supported) return false;
    const voices = window.speechSynthesis.getVoices() || [];
    return voices.length === 0 || voices.some((v) => v.lang && v.lang.toLowerCase().startsWith("ja"));
  }

  isSupported() {
    return this.supported;
  }

  setRate(rate) {
    this.rate = Number(rate) === 0.75 ? 0.75 : 1.0;
  }

  stop() {
    this.sequenceId += 1;
    this.playingSequence = false;
    if (this.supported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser-specific speech cancel errors
      }
    }
  }

  speakText(rawText, onEnd = null) {
    const plain = stripRubyToPlain(rawText).trim();
    if (!plain || !this.supported) {
      if (onEnd) onEnd();
      return false;
    }
    this.stop();
    const currentId = this.sequenceId;
    const utter = new SpeechSynthesisUtterance(plain);
    utter.lang = "ja-JP";
    utter.rate = this.rate;
    const voice = this.voice || this.loadVoice();
    if (voice) utter.voice = voice;

    utter.onend = () => {
      if (currentId === this.sequenceId && onEnd) onEnd();
    };
    utter.onerror = () => {
      if (currentId === this.sequenceId && onEnd) onEnd();
    };

    try {
      window.speechSynthesis.speak(utter);
      return true;
    } catch {
      if (onEnd) onEnd();
      return false;
    }
  }

  playSequence(sentences, onSentenceStart, onDone) {
    if (!this.supported || !Array.isArray(sentences) || sentences.length === 0) {
      if (onDone) onDone();
      return;
    }
    this.stop();
    const currentId = this.sequenceId;
    this.playingSequence = true;
    let idx = 0;

    const next = () => {
      if (currentId !== this.sequenceId || !this.playingSequence) {
        return;
      }
      if (idx >= sentences.length) {
        this.playingSequence = false;
        if (onDone) onDone();
        return;
      }
      const sentenceIdx = idx;
      const plain = stripRubyToPlain(sentences[sentenceIdx]).trim();
      idx += 1;

      if (onSentenceStart) onSentenceStart(sentenceIdx);

      const utter = new SpeechSynthesisUtterance(plain);
      utter.lang = "ja-JP";
      utter.rate = this.rate;
      const voice = this.voice || this.loadVoice();
      if (voice) utter.voice = voice;

      utter.onend = () => {
        if (currentId !== this.sequenceId) return;
        setTimeout(next, 260);
      };
      utter.onerror = () => {
        if (currentId !== this.sequenceId) return;
        this.playingSequence = false;
        if (onDone) onDone();
      };

      try {
        window.speechSynthesis.speak(utter);
      } catch {
        this.playingSequence = false;
        if (onDone) onDone();
      }
    };

    next();
  }
}
