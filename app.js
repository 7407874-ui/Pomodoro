"use strict";

const STORAGE_KEY = "pomodoro";
const LANG_KEY = "tomat-lang";
const COOKIE_KEY = "tomat-cookie";
const SOUND_KEY = "tomat-sound";
const SOUND_DB = "tomat-sounds";
const MAX_CUSTOM_SOUNDS = 5;
const MAX_SOUND_BYTES = 1024 * 1024;
const MAX_SOUND_SECONDS = 10;
const MASTER_MAX = 0.4;
const DEFAULT_VOLUME = 60;
const BUILTIN_SOUNDS = [
  { id: "soft-bell", key: "soundSoftBell" },
  { id: "double-bell", key: "soundDoubleBell" },
  { id: "marimba", key: "soundMarimba" },
  { id: "wood-tap", key: "soundWoodTap" },
  { id: "chime", key: "soundChime" },
  { id: "sine-ping", key: "soundSinePing" },
  { id: "two-tone-up", key: "soundTwoToneUp" },
  { id: "two-tone-down", key: "soundTwoToneDown" },
  { id: "glass", key: "soundGlass" },
  { id: "gentle-pulse", key: "soundGentlePulse" },
];
const MAX_MINUTES = 180;
const DEFAULT_ID = "default";
const RING_R = 52;
const RING_C = 2 * Math.PI * RING_R;

const els = {
  notices: document.querySelector("#notices"),
  suggest: document.querySelector("#suggest"),
  suggestText: document.querySelector("#suggest-text"),
  suggestYes: document.querySelector("#suggest-yes"),
  suggestNo: document.querySelector("#suggest-no"),
  cookie: document.querySelector("#cookie"),
  cookieText: document.querySelector("#cookie-text"),
  cookieDetails: document.querySelector("#cookie-details"),
  cookieAccept: document.querySelector("#cookie-accept"),
  cookieMore: document.querySelector("#cookie-more"),
  product: document.querySelector("#product-name"),
  lede: document.querySelector("#lede"),
  langSwitch: document.querySelector("#lang-switch"),
  phase: document.querySelector("#phase"),
  phaseText: document.querySelector("#phase-text"),
  time: document.querySelector("#time"),
  ring: document.querySelector("#ring"),
  toggle: document.querySelector("#toggle"),
  reset: document.querySelector("#reset"),
  listHeading: document.querySelector("#list-heading"),
  list: document.querySelector("#timer-list"),
  saveHeading: document.querySelector("#save-heading"),
  nameLabel: document.querySelector("#name-label"),
  focusLabel: document.querySelector("#focus-label"),
  breakLabel: document.querySelector("#break-label"),
  hint: document.querySelector("#minutes-hint"),
  saveButton: document.querySelector("#save-button"),
  soundHeading: document.querySelector("#sound-heading"),
  soundMute: document.querySelector("#sound-mute"),
  soundMuteLabel: document.querySelector("#sound-mute-label"),
  soundVolume: document.querySelector("#sound-volume"),
  soundVolumeLabel: document.querySelector("#sound-volume-label"),
  soundSelect: document.querySelector("#sound-select"),
  soundPreview: document.querySelector("#sound-preview"),
  soundCustomHeading: document.querySelector("#sound-custom-heading"),
  customSoundList: document.querySelector("#custom-sound-list"),
  soundFileLabel: document.querySelector("#sound-file-label"),
  soundFileStatus: document.querySelector("#sound-file-status"),
  soundFile: document.querySelector("#sound-file"),
  soundHint: document.querySelector("#sound-hint"),
  soundMessage: document.querySelector("#sound-message"),
  form: document.querySelector("#save-form"),
  name: document.querySelector("#timer-name"),
  focus: document.querySelector("#focus-minutes"),
  breakInput: document.querySelector("#break-minutes"),
  message: document.querySelector("#message"),
  footerPrivacy: document.querySelector("#footer-privacy"),
  privacy: document.querySelector("#privacy"),
  privacyTitle: document.querySelector("#privacy-title"),
  privacyBody: document.querySelector("#privacy-body"),
  guideEn: document.querySelector("#guide-en"),
  guideSv: document.querySelector("#guide-sv"),
  description: document.querySelector('meta[name="description"]'),
};

let state = loadState();
let currentLang = "en";
let suggestion = null;
let cookieOn = true;
let phase = "focus";
let running = false;
let phaseEndsAt = null;
let remainingMs = 0;
let ticker = null;
let phaseTimer = null;
let audioCtx = null;
let soundSettings = loadSoundSettings();
let customSounds = [];
let customSoundsReady = false;
let activeSources = [];
let playGeneration = 0;

function minutesToMs(minutes) {
  return minutes * 60 * 1000;
}

function t(key) {
  const pack = window.TRANSLATIONS[currentLang] || window.TRANSLATIONS.en;
  const value = pack[key];
  return typeof value === "string" ? value : window.TRANSLATIONS.en[key];
}

function htmlLang(code) {
  return window.HTML_LANG[code] || code;
}

function isRtl(code) {
  return code === "ar" || code === "ur" || code === "fa" || code === "pnb";
}

function formatRemaining(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return String(minutes).padStart(2, "0") + ":" + String(seconds).padStart(2, "0");
}

function phaseName() {
  return phase === "focus" ? t("phaseFocus") : t("phaseBreak");
}

function labelFor(timer) {
  const name = timer.id === DEFAULT_ID ? t("defaultName") : timer.name;
  return name + " (" + timer.focusMinutes + " + " + timer.breakMinutes + " " + t("minuteAbbrev") + ")";
}

function parseName(value) {
  return String(value).replace(/\s+/g, " ").trim();
}

function parseMinutes(value) {
  const text = String(value).trim();
  if (!/^\d{1,6}$/.test(text)) return null;
  const minutes = Number(text);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES) return null;
  return minutes;
}

function fold(value) {
  return String(value).toLocaleLowerCase(htmlLang(currentLang));
}

function isValidStoredTimer(item) {
  if (!item || typeof item !== "object") return false;
  if (typeof item.id !== "string" || item.id === "" || item.id === DEFAULT_ID) return false;
  if (typeof item.name !== "string") return false;
  const name = parseName(item.name);
  if (!name || name.length > 40) return false;
  if (!Number.isInteger(item.focusMinutes) || item.focusMinutes < 1 || item.focusMinutes > MAX_MINUTES) return false;
  if (!Number.isInteger(item.breakMinutes) || item.breakMinutes < 1 || item.breakMinutes > MAX_MINUTES) return false;
  return true;
}

function loadState() {
  const empty = { selectedId: DEFAULT_ID, timers: [] };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return empty;
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return empty;
    const seen = new Set();
    const timers = [];
    if (Array.isArray(data.timers)) {
      for (const item of data.timers) {
        if (!isValidStoredTimer(item) || seen.has(item.id)) continue;
        seen.add(item.id);
        timers.push({
          id: item.id,
          name: parseName(item.name),
          focusMinutes: item.focusMinutes,
          breakMinutes: item.breakMinutes,
        });
      }
    }
    const selectedId = typeof data.selectedId === "string" ? data.selectedId : DEFAULT_ID;
    const known = selectedId === DEFAULT_ID || timers.some((timer) => timer.id === selectedId);
    return { selectedId: known ? selectedId : DEFAULT_ID, timers };
  } catch {
    return empty;
  }
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      selectedId: state.selectedId,
      timers: state.timers,
    }));
    return true;
  } catch {
    return false;
  }
}

function currentTimer() {
  if (state.selectedId === DEFAULT_ID) return defaultTimer();
  return state.timers.find((timer) => timer.id === state.selectedId) || defaultTimer();
}

function defaultTimer() {
  return { id: DEFAULT_ID, focusMinutes: 25, breakMinutes: 5 };
}

function newId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return "t-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

function showError(message, field) {
  const fields = [els.name, els.focus, els.breakInput];
  for (const input of fields) {
    input.removeAttribute("aria-invalid");
    input.removeAttribute("aria-describedby");
  }
  if (!message) {
    els.message.hidden = true;
    els.message.textContent = "";
    return;
  }
  els.message.hidden = false;
  els.message.textContent = message;
  if (field) {
    field.setAttribute("aria-invalid", "true");
    field.setAttribute("aria-describedby", "message");
    field.focus();
  }
}

function nameTaken(name) {
  const key = fold(name);
  if (key === fold(t("defaultName"))) return true;
  return state.timers.some((timer) => fold(timer.name) === key);
}

function hasLang(code) {
  return Object.prototype.hasOwnProperty.call(window.TRANSLATIONS, code);
}

function matchLang(tag) {
  if (!tag || typeof tag !== "string") return null;
  const norm = tag.toLowerCase().replace(/_/g, "-");
  const parts = norm.split("-").filter(Boolean);
  if (!parts.length) return null;
  const primary = parts[0];
  let region = "";
  let script = "";
  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i];
    if (!script && /^[a-z]{4}$/.test(part)) script = part;
    else if (!region && /^[a-z]{2}$/.test(part)) region = part;
  }
  if (primary === "zh") return "zh";
  if (primary === "nb" || primary === "nn" || primary === "no") return "no";
  if (primary === "en") {
    if ((region === "gb" || region === "uk") && hasLang("en-GB")) return "en-GB";
    return "en";
  }
  if (primary === "id" || primary === "in") return hasLang("id") ? "id" : null;
  if (primary === "tl" || primary === "fil") return hasLang("tl") ? "tl" : null;
  if (primary === "pnb" || primary === "lah") return hasLang("pnb") ? "pnb" : null;
  if (primary === "pa" && (region === "pk" || script === "arab")) return hasLang("pnb") ? "pnb" : null;
  if (primary === "fa" || primary === "prs" || primary === "pes") return hasLang("fa") ? "fa" : null;
  if (hasLang(primary)) return primary;
  const byRegion = {
    sa: "ar", ae: "ar", eg: "ar", qa: "ar", kw: "ar", bh: "ar", om: "ar",
    jo: "ar", lb: "ar", sy: "ar", iq: "ar", ye: "ar", ly: "ar", tn: "ar",
    dz: "ar", ma: "ar", sd: "ar",
    bd: "bn", id: "id", pk: "ur", jp: "ja", ng: "pcm", vn: "vi",
    tr: "tr", ph: "tl", ir: "fa", kr: "ko", th: "th", in: "hi",
  };
  const fromRegion = byRegion[region];
  if (fromRegion && hasLang(fromRegion)) return fromRegion;
  return null;
}

function detectSuggestedLang() {
  const list = navigator.languages && navigator.languages.length
    ? navigator.languages
    : [navigator.language];
  for (let i = 0; i < list.length; i += 1) {
    const code = matchLang(list[i]);
    if (code) return code;
  }
  return null;
}

function readPreferences() {
  let storedLang = null;
  try {
    storedLang = localStorage.getItem(LANG_KEY);
    cookieOn = localStorage.getItem(COOKIE_KEY) !== "1";
  } catch {
    cookieOn = true;
  }
  if (storedLang && window.TRANSLATIONS[storedLang]) {
    currentLang = storedLang;
    suggestion = null;
    return;
  }
  currentLang = "en";
  const detected = detectSuggestedLang();
  suggestion = detected && detected !== "en" ? detected : null;
}

function rememberLang(code) {
  suggestion = null;
  try {
    localStorage.setItem(LANG_KEY, code);
  } catch {
    // The choice still applies for this visit.
  }
}

function setLanguage(code) {
  if (!window.TRANSLATIONS[code]) return;
  currentLang = code;
  rememberLang(code);
  renderStatic();
}

function primeAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === "suspended") audioCtx.resume().catch(function () {});
}

function loadSoundSettings() {
  const fallback = { id: "soft-bell", volume: DEFAULT_VOLUME, muted: false };
  try {
    const data = JSON.parse(localStorage.getItem(SOUND_KEY) || "");
    if (!data || typeof data !== "object") return fallback;
    const volume = Number(data.volume);
    const id = typeof data.id === "string" ? data.id : fallback.id;
    const known = BUILTIN_SOUNDS.some((sound) => sound.id === id) || id.indexOf("c-") === 0;
    return {
      id: known ? id : fallback.id,
      volume: Number.isInteger(volume) && volume >= 0 && volume <= 100 ? volume : DEFAULT_VOLUME,
      muted: data.muted === true,
    };
  } catch {
    return fallback;
  }
}

function persistSound() {
  try {
    localStorage.setItem(SOUND_KEY, JSON.stringify({
      id: soundSettings.id,
      volume: soundSettings.volume,
      muted: soundSettings.muted,
    }));
  } catch {
    // The choice still applies for this visit.
  }
}

function isBuiltin(id) {
  return BUILTIN_SOUNDS.some((sound) => sound.id === id);
}

function soundDb() {
  return new Promise(function (resolve, reject) {
    const request = indexedDB.open(SOUND_DB, 1);
    request.onupgradeneeded = function () {
      if (!request.result.objectStoreNames.contains("sounds")) {
        request.result.createObjectStore("sounds", { keyPath: "id" });
      }
    };
    request.onsuccess = function () { resolve(request.result); };
    request.onerror = function () { reject(request.error); };
  });
}

function idbAll() {
  return soundDb().then(function (db) {
    return new Promise(function (resolve, reject) {
      const request = db.transaction("sounds", "readonly").objectStore("sounds").getAll();
      request.onsuccess = function () { resolve(request.result || []); };
      request.onerror = function () { reject(request.error); };
    });
  });
}

function idbPut(record) {
  return soundDb().then(function (db) {
    return new Promise(function (resolve, reject) {
      const request = db.transaction("sounds", "readwrite").objectStore("sounds").put(record);
      request.onsuccess = function () { resolve(); };
      request.onerror = function () { reject(request.error); };
    });
  });
}

function idbDelete(id) {
  return soundDb().then(function (db) {
    return new Promise(function (resolve, reject) {
      const request = db.transaction("sounds", "readwrite").objectStore("sounds").delete(id);
      request.onsuccess = function () { resolve(); };
      request.onerror = function () { reject(request.error); };
    });
  });
}

function setFileStatus(name) {
  if (!els.soundFileStatus) return;
  els.soundFileStatus.textContent = name || "";
}

function showSoundError(message) {
  if (!message) {
    els.soundMessage.hidden = true;
    els.soundMessage.textContent = "";
    return;
  }
  els.soundMessage.hidden = false;
  els.soundMessage.textContent = message;
  setFileStatus("");
}

function stopActive() {
  const now = audioCtx ? audioCtx.currentTime : 0;
  for (const node of activeSources) {
    try { node.stop(now); } catch { /* already stopped */ }
  }
  activeSources = [];
}

function tone(ctx, dest, when, freq, dur, peak) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const t0 = ctx.currentTime + when;
  const attack = Math.min(0.03, dur * 0.18);
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq, t0);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(peak, t0 + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain);
  gain.connect(dest);
  osc.start(t0);
  osc.stop(t0 + dur + 0.03);
  activeSources.push(osc);
}

function scheduleBuiltin(ctx, dest, id) {
  if (id === "soft-bell") {
    tone(ctx, dest, 0, 660, 0.9, 0.48);
    tone(ctx, dest, 0, 1320, 0.5, 0.12);
  } else if (id === "double-bell") {
    tone(ctx, dest, 0, 660, 0.62, 0.4);
    tone(ctx, dest, 0, 1320, 0.35, 0.1);
    tone(ctx, dest, 0.42, 784, 0.7, 0.4);
    tone(ctx, dest, 0.42, 1568, 0.38, 0.1);
  } else if (id === "marimba") {
    tone(ctx, dest, 0, 392, 0.42, 0.55);
    tone(ctx, dest, 0, 784, 0.18, 0.12);
  } else if (id === "wood-tap") {
    tone(ctx, dest, 0, 196, 0.12, 0.42);
    tone(ctx, dest, 0.22, 164, 0.14, 0.38);
  } else if (id === "chime") {
    tone(ctx, dest, 0, 523, 1.15, 0.36);
    tone(ctx, dest, 0, 784, 1.15, 0.16);
  } else if (id === "sine-ping") {
    tone(ctx, dest, 0, 740, 0.4, 0.5);
  } else if (id === "two-tone-up") {
    tone(ctx, dest, 0, 494, 0.34, 0.46);
    tone(ctx, dest, 0.3, 659, 0.42, 0.46);
  } else if (id === "two-tone-down") {
    tone(ctx, dest, 0, 659, 0.34, 0.46);
    tone(ctx, dest, 0.3, 494, 0.42, 0.46);
  } else if (id === "glass") {
    tone(ctx, dest, 0, 1175, 1.25, 0.3);
    tone(ctx, dest, 0, 1760, 0.85, 0.1);
  } else if (id === "gentle-pulse") {
    tone(ctx, dest, 0, 349, 0.45, 0.38);
    tone(ctx, dest, 0.28, 349, 0.45, 0.34);
  } else {
    tone(ctx, dest, 0, 660, 0.9, 0.48);
  }
}

function useDefaultSound() {
  if (soundSettings.id === "soft-bell") return;
  soundSettings.id = "soft-bell";
  persistSound();
  renderSounds();
}

function playCustom(id, master, generation) {
  const item = customSounds.find(function (sound) { return sound.id === id; });
  if (!item) {
    useDefaultSound();
    scheduleBuiltin(audioCtx, master, "soft-bell");
    return;
  }
  item.blob.arrayBuffer().then(function (buffer) {
    return audioCtx.decodeAudioData(buffer.slice(0));
  }).then(function (audioBuffer) {
    if (generation !== playGeneration) return;
    stopActive();
    const source = audioCtx.createBufferSource();
    const gain = audioCtx.createGain();
    source.buffer = audioBuffer;
    gain.gain.setValueAtTime(0.55, audioCtx.currentTime);
    source.connect(gain);
    gain.connect(master);
    source.start();
    source.stop(audioCtx.currentTime + Math.min(audioBuffer.duration, MAX_SOUND_SECONDS));
    activeSources.push(source);
  }).catch(function () {
    if (generation !== playGeneration) return;
    useDefaultSound();
    try { scheduleBuiltin(audioCtx, master, "soft-bell"); } catch { /* ignore */ }
  });
}

function playSound(id, preview) {
  if (!preview && soundSettings.muted) return;
  const generation = ++playGeneration;
  primeAudio();
  if (!audioCtx) return;
  const run = function () {
    if (generation !== playGeneration) return;
    try {
      stopActive();
      const master = audioCtx.createGain();
      master.gain.setValueAtTime((soundSettings.volume / 100) * MASTER_MAX, audioCtx.currentTime);
      master.connect(audioCtx.destination);
      if (isBuiltin(id)) scheduleBuiltin(audioCtx, master, id);
      else playCustom(id, master, generation);
    } catch {
      // A failed sound does not stop the timer.
    }
  };
  if (audioCtx.state === "suspended") audioCtx.resume().then(run).catch(function () {});
  else run();
}

function beep() {
  playSound(soundSettings.id, false);
}

function fileNameOf(file) {
  const name = String(file.name || "").split(/[/\\]/).pop().replace(/\s+/g, " ").trim();
  return name.slice(0, 80) || t("soundHeading");
}

function acceptedAudio(file) {
  if (file.type && file.type.indexOf("audio/") === 0) return true;
  return /\.(mp3|wav|ogg|m4a|aac|mp4)$/i.test(file.name || "");
}

function addSoundFile(file) {
  showSoundError("");
  if (!file) return;
  if (!acceptedAudio(file)) {
    showSoundError(t("soundErrorType"));
    return;
  }
  if (file.size > MAX_SOUND_BYTES) {
    showSoundError(t("soundErrorSize"));
    return;
  }
  if (customSounds.length >= MAX_CUSTOM_SOUNDS) {
    showSoundError(t("soundErrorLimit"));
    return;
  }
  primeAudio();
  if (!audioCtx) {
    showSoundError(t("soundErrorType"));
    return;
  }
  file.arrayBuffer().then(function (buffer) {
    return audioCtx.decodeAudioData(buffer.slice(0));
  }).then(function (audioBuffer) {
    if (!audioBuffer || !isFinite(audioBuffer.duration) || audioBuffer.duration < 0.05) {
      showSoundError(t("soundErrorType"));
      return null;
    }
    if (audioBuffer.duration > MAX_SOUND_SECONDS + 0.05) {
      showSoundError(t("soundErrorLength"));
      return null;
    }
    const record = {
      id: "c-" + newId(),
      name: fileNameOf(file),
      blob: file,
      duration: audioBuffer.duration,
    };
    return idbPut(record).then(function () { return record; }, function () {
      showSoundError(t("soundErrorSave"));
      return null;
    });
  }).then(function (record) {
    if (!record) return;
    customSounds.push(record);
    showSoundError("");
    setFileStatus(record.name);
    renderSounds();
  }).catch(function () {
    showSoundError(t("soundErrorType"));
  });
}

function deleteCustomSound(id) {
  idbDelete(id).then(function () {
    customSounds = customSounds.filter(function (sound) { return sound.id !== id; });
    if (soundSettings.id === id) soundSettings.id = "soft-bell";
    persistSound();
    renderSounds();
  }).catch(function () {
    showSoundError(t("soundErrorSave"));
  });
}

function setText(el, value) {
  if (el) el.textContent = value;
}

function normalizeSoundSettings() {
  if (!soundSettings || typeof soundSettings !== "object") {
    soundSettings = { id: "soft-bell", volume: DEFAULT_VOLUME, muted: false };
  }
  if (!Array.isArray(customSounds)) customSounds = [];
  const volume = Number(soundSettings.volume);
  soundSettings.volume = Number.isInteger(volume) && volume >= 0 && volume <= 100 ? volume : DEFAULT_VOLUME;
  soundSettings.muted = soundSettings.muted === true;
  const id = typeof soundSettings.id === "string" ? soundSettings.id : "";
  const custom = customSounds.some(function (sound) { return sound && sound.id === id; });
  if (isBuiltin(id) || custom) return;
  if (customSoundsReady || id.indexOf("c-") !== 0) soundSettings.id = "soft-bell";
}

function customRow(sound) {
  const item = document.createElement("li");
  item.className = "sound-row";
  const name = document.createElement("span");
  name.textContent = String(sound.name || sound.id);
  const preview = document.createElement("button");
  preview.type = "button";
  preview.className = "btn ghost";
  preview.textContent = t("soundPreview");
  preview.setAttribute("aria-label", t("soundPreviewNamed").replace("{name}", name.textContent));
  preview.addEventListener("click", function () { playSound(sound.id, true); });
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "btn danger";
  remove.textContent = t("remove");
  remove.setAttribute("aria-label", t("removeNamed").replace("{name}", name.textContent));
  remove.addEventListener("click", function () { deleteCustomSound(sound.id); });
  item.append(name, preview, remove);
  return item;
}

function renderSounds() {
  normalizeSoundSettings();
  setText(els.soundHeading, t("soundHeading"));
  setText(els.soundMuteLabel, t("soundMute"));
  setText(els.soundVolumeLabel, t("soundVolume"));
  setText(els.soundCustomHeading, t("soundCustomHeading"));
  setText(els.soundFileLabel, t("soundAdd"));
  setText(els.soundHint, t("soundHint"));
  if (els.soundVolume && document.activeElement !== els.soundVolume) {
    els.soundVolume.value = String(soundSettings.volume);
  }
  if (els.soundMute) els.soundMute.checked = soundSettings.muted;
  if (els.soundSelect) {
    const previous = els.soundSelect.value;
    els.soundSelect.replaceChildren();
    for (const sound of BUILTIN_SOUNDS) {
      const option = document.createElement("option");
      option.value = sound.id;
      option.textContent = t(sound.key);
      els.soundSelect.append(option);
    }
    for (const sound of customSounds) {
      try {
        if (!sound || typeof sound.id !== "string") continue;
        const option = document.createElement("option");
        option.value = sound.id;
        option.textContent = String(sound.name || sound.id);
        els.soundSelect.append(option);
      } catch {
        // One bad saved file must not hide the built-in sounds.
      }
    }
    const available = Array.from(els.soundSelect.options).some(function (option) {
      return option.value === soundSettings.id;
    });
    if (available) els.soundSelect.value = soundSettings.id;
    else if (customSoundsReady) {
      soundSettings.id = "soft-bell";
      els.soundSelect.value = "soft-bell";
    } else {
      els.soundSelect.value = "soft-bell";
    }
    if (previous && previous !== els.soundSelect.value && document.activeElement === els.soundSelect) {
      els.soundSelect.value = soundSettings.id;
    }
  }
  if (els.soundPreview) {
    const selected = els.soundSelect && els.soundSelect.selectedOptions[0];
    const name = selected ? selected.textContent : t("soundSoftBell");
    els.soundPreview.textContent = t("soundPreview");
    els.soundPreview.setAttribute("aria-label", t("soundPreviewNamed").replace("{name}", name));
  }
  if (els.customSoundList) {
    els.customSoundList.replaceChildren();
    for (const sound of customSounds) {
      try {
        if (!sound || typeof sound.id !== "string") continue;
        els.customSoundList.append(customRow(sound));
      } catch {
        // Skip a corrupt custom row.
      }
    }
  }
}

// Remaining time comes from an absolute end timestamp so a throttled
// setInterval cannot make the clock drift or skip a phase change.
function catchUp(now) {
  const timer = currentTimer();
  const focusMs = minutesToMs(timer.focusMinutes);
  const breakMs = minutesToMs(timer.breakMinutes);
  let crossings = 0;
  while (phaseEndsAt != null && now >= phaseEndsAt && crossings < 100000) {
    crossings += 1;
    phase = phase === "focus" ? "break" : "focus";
    phaseEndsAt += phase === "focus" ? focusMs : breakMs;
  }
  if (phaseEndsAt != null) remainingMs = Math.max(0, phaseEndsAt - now);
  if (crossings > 0) beep();
  return crossings;
}

function disarm() {
  clearInterval(ticker);
  ticker = null;
  clearTimeout(phaseTimer);
  phaseTimer = null;
}

function armPhaseTimer() {
  clearTimeout(phaseTimer);
  phaseTimer = null;
  if (!running || phaseEndsAt == null) return;
  const delay = phaseEndsAt - Date.now();
  const wait = delay > 0x7fffffff ? 0x7fffffff : Math.max(0, delay);
  phaseTimer = setTimeout(onPhaseTimer, wait);
}

function onPhaseTimer() {
  if (!running) return;
  catchUp(Date.now());
  renderClock();
  if (running) armPhaseTimer();
}

function tick() {
  if (!running) return;
  const crossings = catchUp(Date.now());
  renderClock();
  if (crossings > 0) armPhaseTimer();
}

function renderRing() {
  const timer = currentTimer();
  const total = minutesToMs(phase === "focus" ? timer.focusMinutes : timer.breakMinutes);
  const ratio = total > 0 ? Math.min(1, Math.max(0, remainingMs / total)) : 0;
  els.ring.style.strokeDasharray = (RING_C * ratio) + " " + RING_C;
}

function renderClock() {
  const text = formatRemaining(remainingMs);
  const name = phaseName();
  const title = text + " · " + name + " · " + t("productName");
  if (els.time.textContent !== text) els.time.textContent = text;
  if (els.phaseText.textContent !== name) els.phaseText.textContent = name;
  els.phase.dataset.phase = phase;
  document.body.dataset.phase = phase;
  document.body.dataset.running = running ? "true" : "false";
  const toggleLabel = running ? t("pause") : t("start");
  if (els.toggle.textContent !== toggleLabel) els.toggle.textContent = toggleLabel;
  els.toggle.setAttribute("aria-pressed", running ? "true" : "false");
  if (document.title !== title) document.title = title;
  renderRing();
}

function renderList() {
  const selected = currentTimer();
  els.list.replaceChildren();
  const timers = [defaultTimer()].concat(state.timers);
  for (const timer of timers) {
    const item = document.createElement("li");
    item.className = "timer-row" + (timer.id === DEFAULT_ID ? " single" : "");
    const choice = document.createElement("button");
    choice.type = "button";
    choice.className = "choice";
    const displayName = timer.id === DEFAULT_ID ? t("defaultName") : timer.name;
    choice.textContent = labelFor(Object.assign({ name: displayName }, timer));
    choice.setAttribute("aria-pressed", timer.id === selected.id ? "true" : "false");
    choice.addEventListener("click", function () { selectTimer(timer.id); });
    item.append(choice);
    if (timer.id !== DEFAULT_ID) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn danger";
      remove.textContent = t("remove");
      remove.setAttribute("aria-label", t("removeNamed").replace("{name}", timer.name));
      remove.addEventListener("click", function () { deleteTimer(timer.id); });
      item.append(remove);
    }
    els.list.append(item);
  }
}

function renderLangSwitch() {
  const current = window.TRANSLATIONS[currentLang];
  els.langSwitch.replaceChildren();

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.id = "lang-toggle";
  toggle.className = "lang-toggle";
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-haspopup", "true");
  toggle.setAttribute("aria-controls", "lang-menu");
  toggle.setAttribute("aria-label", t("langGroup") + ", " + current.languageName);
  const currentImg = document.createElement("img");
  currentImg.src = "flags/" + currentLang + ".svg?v=13";
  currentImg.alt = "";
  currentImg.width = 36;
  currentImg.height = 24;
  const currentName = document.createElement("span");
  currentName.className = "lang-toggle-name";
  currentName.textContent = current.languageName;
  const caret = document.createElement("span");
  caret.className = "lang-toggle-caret";
  caret.setAttribute("aria-hidden", "true");
  toggle.append(currentImg, currentName, caret);
  toggle.addEventListener("click", function () {
    setLangOpen(toggle.getAttribute("aria-expanded") !== "true");
  });

  const menu = document.createElement("div");
  menu.id = "lang-menu";
  menu.className = "lang-menu";
  menu.hidden = true;
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", t("langGroup"));
  for (const code of window.LANG_ORDER) {
    const pack = window.TRANSLATIONS[code];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "flag";
    button.lang = htmlLang(code);
    button.setAttribute("aria-label", pack.languageName);
    button.title = pack.languageName;
    button.setAttribute("aria-pressed", code === currentLang ? "true" : "false");
    const img = document.createElement("img");
    img.src = "flags/" + code + ".svg?v=13";
    img.alt = "";
    img.width = 36;
    img.height = 24;
    button.append(img);
    button.addEventListener("click", function () {
      setLanguage(code);
      const nextToggle = document.querySelector("#lang-toggle");
      if (nextToggle) nextToggle.focus();
    });
    menu.append(button);
  }

  els.langSwitch.append(toggle, menu);
}

function setLangOpen(open) {
  const toggle = document.querySelector("#lang-toggle");
  const menu = document.querySelector("#lang-menu");
  if (!toggle || !menu) return;
  menu.hidden = !open;
  toggle.setAttribute("aria-expanded", open ? "true" : "false");
  if (!open) return;
  const current = menu.querySelector('[aria-pressed="true"]') || menu.querySelector(".flag");
  if (current) current.focus();
}

function renderBanners() {
  els.notices.hidden = !suggestion && !cookieOn;
  els.suggest.hidden = !suggestion;
  if (suggestion) {
    const pack = window.TRANSLATIONS[suggestion];
    els.suggest.lang = htmlLang(suggestion);
    els.suggest.dir = isRtl(suggestion) ? "rtl" : "ltr";
    els.suggestText.textContent = pack.suggestText;
    els.suggestYes.textContent = pack.suggestYes;
    els.suggestNo.textContent = pack.suggestNo;
  }
  els.cookie.hidden = !cookieOn;
  els.cookieText.textContent = t("cookieText");
  els.cookieDetails.textContent = t("privacyBody");
  els.cookieAccept.textContent = t("cookieAccept");
  els.cookieMore.textContent = t("cookieMore");
}

function fillPrivacyBody(text) {
  const email = "privacy@tomato25.com";
  const at = text.indexOf(email);
  els.privacyBody.replaceChildren();
  if (at < 0) {
    els.privacyBody.textContent = text;
    return;
  }
  const link = document.createElement("a");
  link.href = "mailto:" + email;
  link.textContent = email;
  els.privacyBody.append(text.slice(0, at), link, text.slice(at + email.length));
}

function renderNav() {
  const pack = currentLang === "sv"
    ? { menu: "Webbplats", timer: "Timer", guide: "Pomodoro-guiden", about: "Om oss", contact: "Kontakt", privacy: "Integritetspolicy" }
    : { menu: "Site", timer: "Timer", guide: "Pomodoro guide", about: "About", contact: "Contact", privacy: "Privacy policy" };
  const navs = document.querySelectorAll(".site-nav");
  for (const nav of navs) nav.setAttribute("aria-label", pack.menu);
  const links = document.querySelectorAll("[data-nav]");
  for (const link of links) {
    const key = link.getAttribute("data-nav");
    if (pack[key]) link.textContent = pack[key];
  }
}

function renderStatic() {
  document.documentElement.lang = htmlLang(currentLang);
  document.documentElement.dir = isRtl(currentLang) ? "rtl" : "ltr";
  if (els.description) els.description.setAttribute("content", t("description"));
  els.product.textContent = t("productName");
  els.lede.textContent = t("lede");
  els.listHeading.textContent = t("myTimers");
  els.saveHeading.textContent = t("saveHeading");
  els.nameLabel.textContent = t("nameLabel");
  els.focusLabel.textContent = t("focusLabel");
  els.breakLabel.textContent = t("breakLabel");
  els.hint.textContent = t("minutesHint");
  els.saveButton.textContent = t("save");
  els.reset.textContent = t("reset");
  els.footerPrivacy.textContent = t("footerPrivacy");
  renderNav();
  els.privacyTitle.textContent = t("privacyTitle");
  fillPrivacyBody(t("privacyBody"));
  if (els.guideEn && els.guideSv) {
    const swedishGuide = currentLang === "sv";
    els.guideEn.hidden = swedishGuide;
    els.guideSv.hidden = !swedishGuide;
  }
  renderLangSwitch();
  renderBanners();
  renderList();
  renderSounds();
  renderClock();
}

function start() {
  if (running) return;
  primeAudio();
  running = true;
  phaseEndsAt = Date.now() + remainingMs;
  if (!ticker) ticker = setInterval(tick, 200);
  armPhaseTimer();
  renderClock();
}

function pause() {
  if (!running) return;
  catchUp(Date.now());
  running = false;
  disarm();
  if (phaseEndsAt != null) remainingMs = Math.max(0, phaseEndsAt - Date.now());
  phaseEndsAt = null;
  renderClock();
}

function reset() {
  running = false;
  disarm();
  phase = "focus";
  phaseEndsAt = null;
  remainingMs = minutesToMs(currentTimer().focusMinutes);
  renderClock();
}

function selectTimer(id) {
  if (id === state.selectedId) return;
  const exists = id === DEFAULT_ID || state.timers.some(function (timer) { return timer.id === id; });
  if (!exists) return;
  const previousId = state.selectedId;
  state.selectedId = id;
  if (!persist()) {
    state.selectedId = previousId;
    showError(t("errorSave"));
    return;
  }
  showError("");
  reset();
  renderList();
}

function deleteTimer(id) {
  if (id === DEFAULT_ID) return;
  const previousTimers = state.timers.slice();
  const previousId = state.selectedId;
  const wasSelected = previousId === id;
  state.timers = state.timers.filter(function (timer) { return timer.id !== id; });
  if (wasSelected) state.selectedId = DEFAULT_ID;
  if (!persist()) {
    state.timers = previousTimers;
    state.selectedId = previousId;
    showError(t("errorSave"));
    return;
  }
  showError("");
  if (wasSelected) reset();
  renderList();
}

function saveTimer(event) {
  event.preventDefault();
  const name = parseName(els.name.value);
  if (!name) {
    showError(t("errorName"), els.name);
    return;
  }
  if (name.length > 40) {
    showError(t("errorNameLong"), els.name);
    return;
  }
  const focusMinutes = parseMinutes(els.focus.value);
  if (focusMinutes == null) {
    showError(t("errorFocus"), els.focus);
    return;
  }
  const breakMinutes = parseMinutes(els.breakInput.value);
  if (breakMinutes == null) {
    showError(t("errorBreak"), els.breakInput);
    return;
  }
  if (nameTaken(name)) {
    showError(t("errorDuplicate"), els.name);
    return;
  }
  const timer = {
    id: newId(),
    name: name,
    focusMinutes: focusMinutes,
    breakMinutes: breakMinutes,
  };
  const previousId = state.selectedId;
  state.timers.push(timer);
  state.selectedId = timer.id;
  if (!persist()) {
    state.timers.pop();
    state.selectedId = previousId;
    showError(t("errorSave"));
    return;
  }
  els.form.reset();
  showError("");
  reset();
  renderList();
}

function init() {
  readPreferences();
  try {
    soundSettings = loadSoundSettings();
  } catch {
    soundSettings = { id: "soft-bell", volume: DEFAULT_VOLUME, muted: false };
  }
  remainingMs = minutesToMs(currentTimer().focusMinutes);
  renderStatic();
  document.documentElement.dataset.ready = "true";
  Promise.resolve().then(idbAll).then(function (records) {
    customSounds = Array.isArray(records) ? records.filter(function (record) {
      return record && typeof record.id === "string" && record.blob;
    }) : [];
  }).catch(function () {
    customSounds = [];
  }).then(function () {
    customSoundsReady = true;
    const before = soundSettings.id;
    normalizeSoundSettings();
    if (soundSettings.id !== before) persistSound();
    renderSounds();
  });

  els.toggle.addEventListener("click", function () {
    if (running) pause();
    else start();
  });
  els.reset.addEventListener("click", reset);
  els.form.addEventListener("submit", saveTimer);
  els.suggestYes.addEventListener("click", function () {
    if (suggestion) setLanguage(suggestion);
  });
  els.suggestNo.addEventListener("click", function () {
    setLanguage("en");
  });
  els.cookieAccept.addEventListener("click", function () {
    cookieOn = false;
    try { localStorage.setItem(COOKIE_KEY, "1"); } catch { /* still dismiss for this visit */ }
    renderBanners();
  });
  els.cookieMore.addEventListener("click", function () {
    const willOpen = els.cookieDetails.hidden;
    els.cookieDetails.hidden = !willOpen;
    els.cookieMore.setAttribute("aria-expanded", willOpen ? "true" : "false");
  });
  els.footerPrivacy.addEventListener("click", function () {
    els.privacy.hidden = false;
    els.privacy.scrollIntoView({ block: "nearest" });
  });
  els.soundMute.addEventListener("change", function () {
    soundSettings.muted = els.soundMute.checked;
    persistSound();
  });
  els.soundVolume.addEventListener("input", function () {
    const volume = Number(els.soundVolume.value);
    soundSettings.volume = Number.isInteger(volume) ? volume : DEFAULT_VOLUME;
    persistSound();
  });
  els.soundFile.addEventListener("change", function () {
    const file = els.soundFile.files && els.soundFile.files[0];
    els.soundFile.value = "";
    if (file) addSoundFile(file);
  });
  els.soundSelect.addEventListener("change", function () {
    soundSettings.id = els.soundSelect.value || "soft-bell";
    persistSound();
    const selected = els.soundSelect.selectedOptions[0];
    const name = selected ? selected.textContent : t("soundSoftBell");
    els.soundPreview.textContent = t("soundPreview");
    els.soundPreview.setAttribute("aria-label", t("soundPreviewNamed").replace("{name}", name));
    if (soundSettings.muted) {
      playGeneration += 1;
      stopActive();
      return;
    }
    playSound(soundSettings.id, true);
  });
  els.soundPreview.addEventListener("click", function () {
    playSound(soundSettings.id, true);
  });

  const inputs = [els.name, els.focus, els.breakInput];
  for (const input of inputs) {
    input.addEventListener("input", function () {
      if (!els.message.hidden) showError("");
    });
  }
  for (const input of [els.focus, els.breakInput]) {
    input.addEventListener("wheel", function () { input.blur(); }, { passive: true });
  }
  document.addEventListener("click", function (event) {
    if (!els.langSwitch.contains(event.target)) setLangOpen(false);
  });
  document.addEventListener("keydown", function (event) {
    const menu = document.querySelector("#lang-menu");
    const toggle = document.querySelector("#lang-toggle");
    if (!menu || menu.hidden) return;
    const flags = Array.from(menu.querySelectorAll(".flag"));
    if (!flags.length) return;
    const index = flags.indexOf(document.activeElement);
    if (event.key === "Escape") {
      setLangOpen(false);
      if (toggle) toggle.focus();
      event.preventDefault();
    } else if (event.key === "ArrowRight" || event.key === "ArrowDown" || event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      const backward = event.key === "ArrowLeft" || event.key === "ArrowUp";
      const next = index < 0
        ? (backward ? flags.length - 1 : 0)
        : (index + (backward ? -1 : 1) + flags.length) % flags.length;
      flags[next].focus();
      flags[next].scrollIntoView({ block: "nearest", inline: "nearest" });
    } else if (event.key === "Home") {
      event.preventDefault();
      flags[0].focus();
      flags[0].scrollIntoView({ block: "nearest", inline: "nearest" });
    } else if (event.key === "End") {
      event.preventDefault();
      flags[flags.length - 1].focus();
      flags[flags.length - 1].scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  });
  document.addEventListener("visibilitychange", function () {
    if (running) tick();
  });
  window.addEventListener("pageshow", function () {
    if (running) tick();
  });
}

init();
