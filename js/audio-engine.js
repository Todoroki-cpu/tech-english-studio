/**
 * audio-engine.js — Unified HTML5 Audio + Web Speech API Fallback Engine
 * Supports: playback rate, -3s rewind, scrub bar, loop with breath pause,
 * exact sentence-level highlight sync, and seamless TTS fallback for custom units.
 */
(function () {
  const SPEEDS = [0.7, 0.85, 1.0, 1.15, 1.3];

  class AudioEngine {
    constructor() {
      this.audio = new Audio();
      this.audio.preload = "metadata";

      this.mode = "mp3"; // "mp3" | "tts"
      this.speedIndex = 2; // 1.0x
      this.loop = false;
      this.loopTimer = null;

      this.currentTrack = null; // { id, label, url, sentences, text, durationSec }
      this.isPlaying = false;
      this.ttsSentenceIdx = 0;
      this.ttsCancelled = false;

      this.onStateChange = () => {};
      this.onSentenceChange = () => {};
      this.onTimeUpdate = () => {};

      this._bindAudioEvents();
    }

    get speeds() {
      return SPEEDS.slice();
    }

    get playbackRate() {
      return SPEEDS[this.speedIndex];
    }

    _bindAudioEvents() {
      this.audio.addEventListener("play", () => {
        this.isPlaying = true;
        this.onStateChange(this.getStatus());
      });
      this.audio.addEventListener("pause", () => {
        this.isPlaying = false;
        this.onStateChange(this.getStatus());
      });
      this.audio.addEventListener("timeupdate", () => {
        if (this.mode !== "mp3") return;
        const t = this.audio.currentTime || 0;
        const d = this.audio.duration || (this.currentTrack?.durationSec || 0);
        this.onTimeUpdate(t, d);
        this._emitActiveSentenceByTime(t);
      });
      this.audio.addEventListener("loadedmetadata", () => {
        this.audio.playbackRate = this.playbackRate;
        this.onTimeUpdate(this.audio.currentTime || 0, this.audio.duration || 0);
      });
      this.audio.addEventListener("ended", () => {
        this.isPlaying = false;
        this.onSentenceChange(null);
        this.onStateChange(this.getStatus());
        if (this.loop) {
          this.loopTimer = setTimeout(() => {
            if (!this.loop) return;
            this.audio.currentTime = 0;
            this.audio.playbackRate = this.playbackRate;
            this.audio.play().catch(() => {});
          }, 1100);
        }
      });
    }

    _emitActiveSentenceByTime(t) {
      const sentences = this.currentTrack?.sentences;
      if (!sentences || !sentences.length) return;
      let activeId = null;
      for (const s of sentences) {
        if (typeof s.start === "number" && typeof s.end === "number") {
          if (t >= s.start - 0.08 && t <= s.end + 0.12) {
            activeId = s.id;
            break;
          }
        }
      }
      this.onSentenceChange(activeId);
    }

    _clearLoopTimer() {
      if (this.loopTimer) {
        clearTimeout(this.loopTimer);
        this.loopTimer = null;
      }
    }

    stop() {
      this._clearLoopTimer();
      this.audio.pause();
      if ("speechSynthesis" in window) {
        this.ttsCancelled = true;
        window.speechSynthesis.cancel();
      }
      this.isPlaying = false;
      this.onSentenceChange(null);
      this.onStateChange(this.getStatus());
    }

    loadTrack(track, autoPlay = false, startSentenceId = null) {
      this._clearLoopTimer();
      const sameTrack = this.currentTrack && this.currentTrack.id === track.id;

      if (!sameTrack) {
        this.stop();
        this.currentTrack = track;
        this.mode = track.url ? "mp3" : "tts";
        if (this.mode === "mp3") {
          this.audio.src = track.url;
          this.audio.playbackRate = this.playbackRate;
          this.audio.load();
        }
        this.onTimeUpdate(0, track.durationSec || 0);
      }

      if (startSentenceId && track.sentences) {
        const idx = track.sentences.findIndex((s) => s.id === startSentenceId);
        if (idx >= 0) {
          if (this.mode === "mp3" && typeof track.sentences[idx].start === "number") {
            const seekTarget = track.sentences[idx].start;
            const applySeek = () => {
              this.audio.currentTime = seekTarget;
              this.audio.playbackRate = this.playbackRate;
              if (autoPlay) this.audio.play().catch(() => {});
            };
            if (this.audio.readyState >= 1) {
              applySeek();
            } else {
              this.audio.addEventListener("loadedmetadata", applySeek, { once: true });
            }
            this.onStateChange(this.getStatus());
            return;
          } else if (this.mode === "tts") {
            this.ttsSentenceIdx = idx;
          }
        }
      }

      if (autoPlay) {
        this.play();
      } else {
        this.onStateChange(this.getStatus());
      }
    }

    play() {
      if (!this.currentTrack) return;
      this._clearLoopTimer();
      if (this.mode === "mp3") {
        this.audio.playbackRate = this.playbackRate;
        this.audio.play().catch((err) => console.warn("Audio play blocked:", err));
      } else {
        this._playTTS();
      }
    }

    pause() {
      this._clearLoopTimer();
      if (this.mode === "mp3") {
        this.audio.pause();
      } else if ("speechSynthesis" in window) {
        this.ttsCancelled = true;
        window.speechSynthesis.cancel();
        this.isPlaying = false;
        this.onStateChange(this.getStatus());
      }
    }

    togglePlay() {
      if (this.isPlaying) {
        this.pause();
      } else {
        this.play();
      }
    }

    rewind(seconds = 3) {
      if (this.mode === "mp3" && this.currentTrack) {
        this.audio.currentTime = Math.max(0, (this.audio.currentTime || 0) - seconds);
      } else if (this.mode === "tts" && this.currentTrack?.sentences) {
        this.ttsSentenceIdx = Math.max(0, this.ttsSentenceIdx - 1);
        if (this.isPlaying) this._playTTS();
      }
    }

    seekPercent(pct) {
      if (this.mode === "mp3" && this.audio.duration) {
        this.audio.currentTime = (pct / 100) * this.audio.duration;
      }
    }

    cycleSpeed() {
      this.speedIndex = (this.speedIndex + 1) % SPEEDS.length;
      if (this.mode === "mp3") {
        this.audio.playbackRate = this.playbackRate;
      } else if (this.isPlaying) {
        this._playTTS();
      }
      this.onStateChange(this.getStatus());
      return this.playbackRate;
    }

    setSpeed(rate) {
      const idx = SPEEDS.indexOf(rate);
      if (idx >= 0) {
        this.speedIndex = idx;
        if (this.mode === "mp3") {
          this.audio.playbackRate = this.playbackRate;
        } else if (this.isPlaying) {
          this._playTTS();
        }
        this.onStateChange(this.getStatus());
      }
    }

    toggleLoop() {
      this.loop = !this.loop;
      if (!this.loop) this._clearLoopTimer();
      this.onStateChange(this.getStatus());
      return this.loop;
    }

    _pickEnglishVoice() {
      if (!("speechSynthesis" in window)) return null;
      const voices = window.speechSynthesis.getVoices() || [];
      const enUS = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith("en-us"));
      const preferred = enUS.find((v) => /Google US|Andrew|Aria|Ava|Jenny|Natural|Samantha/i.test(v.name));
      return preferred || enUS[0] || voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("en")) || null;
    }

    _playTTS() {
      if (!("speechSynthesis" in window)) return;
      window.speechSynthesis.cancel();
      this.ttsCancelled = false;
      this.isPlaying = true;
      this.onStateChange(this.getStatus());

      const voice = this._pickEnglishVoice();
      const sentences = this.currentTrack.sentences;

      if (sentences && sentences.length) {
        const speakAt = (idx) => {
          if (this.ttsCancelled) return;
          if (idx >= sentences.length) {
            this.isPlaying = false;
            this.ttsSentenceIdx = 0;
            this.onSentenceChange(null);
            this.onStateChange(this.getStatus());
            if (this.loop) {
              this.loopTimer = setTimeout(() => {
                if (this.loop) this._playTTS();
              }, 1100);
            }
            return;
          }
          this.ttsSentenceIdx = idx;
          const s = sentences[idx];
          this.onSentenceChange(s.id);
          const total = sentences.length;
          this.onTimeUpdate(idx + 1, total);

          const utter = new SpeechSynthesisUtterance(s.en);
          utter.lang = "en-US";
          utter.rate = this.playbackRate;
          if (voice) utter.voice = voice;
          utter.onend = () => speakAt(idx + 1);
          utter.onerror = () => {
            this.isPlaying = false;
            this.onStateChange(this.getStatus());
          };
          window.speechSynthesis.speak(utter);
        };
        speakAt(this.ttsSentenceIdx || 0);
      } else if (this.currentTrack.text) {
        const utter = new SpeechSynthesisUtterance(this.currentTrack.text);
        utter.lang = "en-US";
        utter.rate = this.playbackRate;
        if (voice) utter.voice = voice;
        utter.onend = () => {
          if (this.ttsCancelled) return;
          this.isPlaying = false;
          this.onStateChange(this.getStatus());
          if (this.loop) {
            this.loopTimer = setTimeout(() => {
              if (this.loop) this._playTTS();
            }, 1100);
          }
        };
        window.speechSynthesis.speak(utter);
      }
    }

    getStatus() {
      return {
        isPlaying: this.isPlaying,
        playbackRate: this.playbackRate,
        loop: this.loop,
        mode: this.mode,
        track: this.currentTrack,
      };
    }
  }

  window.EchoAudioEngine = new AudioEngine();
})();
