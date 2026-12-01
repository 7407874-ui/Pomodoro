"use strict";

const STORAGE_KEY = "pomodoro";
const MAX_MINUTES = 180;
const DEFAULT_ID = "default";
const DEFAULT_TIMER = {
  id: DEFAULT_ID,
  name: "Standard",
  focusMinutes: 25,
  breakMinutes: 5,
};

const els = {
  phase: document.querySelector("#phase"),
  phaseText: document.querySelector("#phase-text"),
  time: document.querySelector("#time"),
  toggle: document.querySelector("#toggle"),
  reset: document.querySelector("#reset"),
  list: document.querySelector("#timer-list"),
  form: document.querySelector("#save-form"),
  name: document.querySelector("#timer-name"),
  focus: document.querySelector("#focus-minutes"),
  breakInput: document.querySelector("#break-minutes"),
  message: document.querySelector("#message"),
};

let state = loadState();
let phase = "focus";
let running = false;
let phaseEndsAt = null;
let remainingMs = minutesToMs(currentTimer().focusMinutes);
let ticker = null;
let phaseTimer = null;
let audioCtx = null;

function minutesToMs(minutes) {
  return minutes * 60 * 1000;
}

function formatRemaining(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return String(minutes).padStart(2, "0") + ":" + String(seconds).padStart(2, "0");
}

function phaseName() {
  return phase === "focus" ? "Fokus" : "Rast";
}

function labelFor(timer) {
  return timer.name + " (" + timer.focusMinutes + " + " + timer.breakMinutes + " min)";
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
  if (state.selectedId === DEFAULT_ID) return DEFAULT_TIMER;
  return state.timers.find((timer) => timer.id === state.selectedId) || DEFAULT_TIMER;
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
  const key = name.toLocaleLowerCase("sv");
  if (key === DEFAULT_TIMER.name.toLocaleLowerCase("sv")) return true;
  return state.timers.some((timer) => timer.name.toLocaleLowerCase("sv") === key);
}

function primeAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === "suspended") audioCtx.resume().catch(function () {});
}

function beep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    const startTone = function () {
      const t = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.12, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    };
    if (audioCtx.state === "suspended") audioCtx.resume().then(startTone).catch(function () {});
    else startTone();
  } catch {
    // The phase change still applies if the browser blocks sound.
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

function renderClock() {
  const text = formatRemaining(remainingMs);
  const name = phaseName();
  const title = text + " · " + name;
  if (els.time.textContent !== text) els.time.textContent = text;
  if (els.phaseText.textContent !== name) els.phaseText.textContent = name;
  els.phase.dataset.phase = phase;
  document.body.dataset.phase = phase;
  document.body.dataset.running = running ? "true" : "false";
  const toggleLabel = running ? "Pausa" : "Start";
  if (els.toggle.textContent !== toggleLabel) els.toggle.textContent = toggleLabel;
  els.toggle.setAttribute("aria-pressed", running ? "true" : "false");
  if (document.title !== title) document.title = title;
}

function renderList() {
  const selected = currentTimer();
  els.list.replaceChildren();
  const timers = [DEFAULT_TIMER].concat(state.timers);
  for (const timer of timers) {
    const item = document.createElement("li");
    item.className = "timer-row" + (timer.id === DEFAULT_ID ? " single" : "");
    const choice = document.createElement("button");
    choice.type = "button";
    choice.className = "choice";
    choice.textContent = labelFor(timer);
    choice.setAttribute("aria-pressed", timer.id === selected.id ? "true" : "false");
    choice.addEventListener("click", function () { selectTimer(timer.id); });
    item.append(choice);
    if (timer.id !== DEFAULT_ID) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn danger";
      remove.textContent = "Ta bort";
      remove.setAttribute("aria-label", "Ta bort " + timer.name);
      remove.addEventListener("click", function () { deleteTimer(timer.id); });
      item.append(remove);
    }
    els.list.append(item);
  }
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
    showError("Kunde inte spara valet i webbläsaren.");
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
    showError("Kunde inte spara i webbläsaren.");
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
    showError("Skriv ett namn.", els.name);
    return;
  }
  if (name.length > 40) {
    showError("Namnet får vara högst 40 tecken.", els.name);
    return;
  }
  const focusMinutes = parseMinutes(els.focus.value);
  if (focusMinutes == null) {
    showError("Fokus måste vara hela minuter från 1 till 180.", els.focus);
    return;
  }
  const breakMinutes = parseMinutes(els.breakInput.value);
  if (breakMinutes == null) {
    showError("Rast måste vara hela minuter från 1 till 180.", els.breakInput);
    return;
  }
  if (nameTaken(name)) {
    showError("En timer med det namnet finns redan.", els.name);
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
    showError("Kunde inte spara i webbläsaren.");
    return;
  }
  els.form.reset();
  showError("");
  reset();
  renderList();
}

function init() {
  renderList();
  renderClock();
  document.documentElement.dataset.ready = "true";
  els.toggle.addEventListener("click", function () {
    if (running) pause();
    else start();
  });
  els.reset.addEventListener("click", reset);
  els.form.addEventListener("submit", saveTimer);
  const inputs = [els.name, els.focus, els.breakInput];
  for (const input of inputs) {
    input.addEventListener("input", function () {
      if (!els.message.hidden) showError("");
    });
  }
  for (const input of [els.focus, els.breakInput]) {
    input.addEventListener("wheel", function () { input.blur(); }, { passive: true });
  }
  document.addEventListener("visibilitychange", function () {
    if (running) tick();
  });
  window.addEventListener("pageshow", function () {
    if (running) tick();
  });
}

init();
