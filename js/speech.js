/**
 * Ruby markup helpers, Neural MP3 audio player, and upgraded Web Speech API fallback.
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
 * Clean Japanese text for TTS fallback so pauses happen naturally at Japanese punctuation.
 */
export function cleanTextForSpeech(rawText) {
  if (!rawText) return "";
  return stripRubyToPlain(rawText)
    .replace(/[—―－–]+/g, "、")
    .replace(/（/g, "、")
    .replace(/）/g, "、")
    .replace(/[「」]/g, "")
    .replace(/[、]{2,}/g, "、")
    .replace(/\s+/g, " ")
    .replace(/^、+|、+$/g, "")
    .trim();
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

function scoreJapaneseVoice(v) {
  const name = (v.name || "").toLowerCase();
  let score = 0;
  if (name.includes("neural") || name.includes("natural") || name.includes("online")) score += 100;
  if (name.includes("nanami") || name.includes("keita") || name.includes("aoi") || name.includes("mayu")) score += 50;
  if (name.includes("google 日本語")) score += 45;
  if (name.includes("premium") || name.includes("enhanced") || name.includes("siri")) score += 40;
  if (name.includes("otoya") || name.includes("o-ren") || name.includes("hattori")) score += 20;
  if (name.includes("kyoko")) score += 10;
  if (v.localService === false) score += 8;
  return score;
}

export class SpeechPlayer {
  constructor() {
    this.rate = 1.0;
    this.voice = null;
    this.playingSequence = false;
    this.sequenceId = 0;
    this.sequenceTimer = null;
    this.clips = {};
    this.manifestVoice = null;
    this.supported = typeof window !== "undefined" && ("speechSynthesis" in window || typeof Audio !== "undefined");
    this.ttsSupported = typeof window !== "undefined" && "speechSynthesis" in window;
    // Single persistent Audio element keeps iOS/iPadOS Safari autoplay unlocked across sentences
    this.audioEl = typeof Audio !== "undefined" ? new Audio() : null;
    if (this.audioEl) {
      this.audioEl.preload = "auto";
    }

    if (this.ttsSupported) {
      this.loadVoice();
      if (typeof window.speechSynthesis.addEventListener === "function") {
        window.speechSynthesis.addEventListener("voiceschanged", () => this.loadVoice());
      } else {
        window.speechSynthesis.onvoiceschanged = () => this.loadVoice();
      }
    }
  }

  async loadLessonAudio(date) {
    this.clips = {};
    this.manifestVoice = null;
    if (!date) return { hasNeuralAudio: false, voice: null };
    try {
      const res = await fetch(`./audio/${encodeURIComponent(date)}/manifest.json?t=${Date.now()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        return { hasNeuralAudio: false, voice: null };
      }
      const data = await res.json();
      if (data && typeof data.clips === "object") {
        this.clips = data.clips;
        this.manifestVoice = data.voice || null;
        return {
          hasNeuralAudio: Object.keys(this.clips).length > 0,
          voice: this.manifestVoice,
        };
      }
    } catch {
      // Quietly fall back to Web Speech API
    }
    return { hasNeuralAudio: false, voice: null };
  }

  loadVoice() {
    if (!this.ttsSupported) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    const jaVoices = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith("ja"));
    if (jaVoices.length === 0) {
      this.voice = null;
      return null;
    }
    jaVoices.sort((a, b) => scoreJapaneseVoice(b) - scoreJapaneseVoice(a));
    this.voice = jaVoices[0];
    return this.voice;
  }

  hasJapaneseVoice() {
    if (Object.keys(this.clips).length > 0) return true;
    if (!this.ttsSupported) return false;
    const voices = window.speechSynthesis.getVoices() || [];
    return voices.length === 0 || voices.some((v) => v.lang && v.lang.toLowerCase().startsWith("ja"));
  }

  isSupported() {
    return this.supported;
  }

  setRate(rate) {
    const num = Number(rate);
    if (num <= 0.78) this.rate = 0.75;
    else if (num <= 0.92) this.rate = 0.85;
    else this.rate = 1.0;

    if (this.audioEl) {
      this.audioEl.playbackRate = this.rate;
      this.applyPreservePitch(this.audioEl);
    }
  }

  applyPreservePitch(el) {
    if ("preservesPitch" in el) el.preservesPitch = true;
    if ("webkitPreservesPitch" in el) el.webkitPreservesPitch = true;
    if ("mozPreservesPitch" in el) el.mozPreservesPitch = true;
  }

  getPauseMs() {
    if (this.rate <= 0.75) return 750;
    if (this.rate <= 0.85) return 650;
    return 550;
  }

  stop() {
    this.sequenceId += 1;
    this.playingSequence = false;
    if (this.sequenceTimer) {
      clearTimeout(this.sequenceTimer);
      this.sequenceTimer = null;
    }
    if (this.audioEl) {
      try {
        this.audioEl.onended = null;
        this.audioEl.onerror = null;
        this.audioEl.pause();
        this.audioEl.currentTime = 0;
      } catch {
        // Ignore audio reset errors
      }
    }
    if (this.ttsSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser-specific speech cancel errors
      }
    }
  }

  _playAudioUrl(url, currentId, onEnd, onError) {
    if (!this.audioEl) {
      if (onError) onError();
      return;
    }
    const el = this.audioEl;
    el.onended = () => {
      if (currentId === this.sequenceId && onEnd) onEnd();
    };
    el.onerror = () => {
      if (currentId === this.sequenceId && onError) onError();
    };
    el.src = `./${url.replace(/^\.\//, "")}`;
    el.playbackRate = this.rate;
    this.applyPreservePitch(el);
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        if (currentId === this.sequenceId && onError) onError();
      });
    }
  }

  _speakUtterance(rawText, currentId, onEnd) {
    const plain = cleanTextForSpeech(rawText);
    if (!plain || !this.ttsSupported) {
      if (currentId === this.sequenceId && onEnd) onEnd();
      return false;
    }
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
      if (currentId === this.sequenceId && onEnd) onEnd();
      return false;
    }
  }

  speakClip(clipKey, fallbackRawText, onEnd = null) {
    this.stop();
    const currentId = this.sequenceId;
    const url = clipKey ? this.clips[clipKey] : null;
    if (url && this.audioEl) {
      this._playAudioUrl(
        url,
        currentId,
        () => {
          if (currentId === this.sequenceId && onEnd) onEnd();
        },
        () => {
          if (currentId !== this.sequenceId) return;
          this._speakUtterance(fallbackRawText, currentId, onEnd);
        }
      );
      return true;
    }
    return this._speakUtterance(fallbackRawText, currentId, onEnd);
  }

  speakText(rawText, onEnd = null) {
    this.stop();
    const currentId = this.sequenceId;
    return this._speakUtterance(rawText, currentId, onEnd);
  }

  playSequence(items, onSentenceStart, onDone) {
    if (!this.supported || !Array.isArray(items) || items.length === 0) {
      if (onDone) onDone();
      return;
    }
    this.stop();
    const currentId = this.sequenceId;
    this.playingSequence = true;
    let idx = 0;

    const scheduleNext = () => {
      if (currentId !== this.sequenceId || !this.playingSequence) return;
      this.sequenceTimer = setTimeout(next, this.getPauseMs());
    };

    const next = () => {
      if (currentId !== this.sequenceId || !this.playingSequence) return;
      if (idx >= items.length) {
        this.playingSequence = false;
        if (onDone) onDone();
        return;
      }
      const sentenceIdx = idx;
      const entry = items[sentenceIdx];
      const clipKey = typeof entry === "string" ? null : entry.clipKey;
      const text = typeof entry === "string" ? entry : entry.text;
      idx += 1;

      if (onSentenceStart) onSentenceStart(sentenceIdx);

      const url = clipKey ? this.clips[clipKey] : null;
      if (url && this.audioEl) {
        this._playAudioUrl(
          url,
          currentId,
          scheduleNext,
          () => {
            if (currentId !== this.sequenceId) return;
            this._speakUtterance(text, currentId, scheduleNext);
          }
        );
      } else {
        this._speakUtterance(text, currentId, scheduleNext);
      }
    };

    next();
  }
}
