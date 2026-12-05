"use strict";

// These buttons only switch the English or Swedish text on this page.
// They do not write tomat-lang. The timer’s language menu is what stores it,
// including the 37 choices that have no translation of these pages.
var NAV = {
  en: {
    menu: "Site",
    timer: "Timer",
    guide: "Pomodoro guide",
    about: "About",
    contact: "Contact",
    privacy: "Privacy policy",
    note: "This page is written in English and Swedish. The timer offers 39 language choices. If you chose another language there, these pages stay in English."
  },
  sv: {
    menu: "Webbplats",
    timer: "Timer",
    guide: "Pomodoro-guiden",
    about: "Om oss",
    contact: "Kontakt",
    privacy: "Integritetspolicy",
    note: "Den här sidan är skriven på svenska och engelska. Timern har 39 språkval. Har du valt ett annat språk där visas de här sidorna på engelska."
  }
};

function storedLang() {
  try { return localStorage.getItem("tomat-lang") === "sv" ? "sv" : "en"; }
  catch (err) { return "en"; }
}

function apply(lang) {
  var sv = lang === "sv";
  var pack = sv ? NAV.sv : NAV.en;
  var english = document.getElementById("copy-en");
  var swedish = document.getElementById("copy-sv");
  if (english) english.hidden = sv;
  if (swedish) swedish.hidden = !sv;
  document.documentElement.lang = sv ? "sv" : "en";
  document.documentElement.dir = "ltr";
  var title = document.documentElement.getAttribute(sv ? "data-title-sv" : "data-title-en");
  if (title) document.title = title;
  var heading = document.getElementById("page-title");
  if (heading) {
    var label = heading.getAttribute(sv ? "data-sv" : "data-en");
    if (label) heading.textContent = label;
  }
  var desc = document.getElementById("page-desc");
  if (desc) {
    var text = desc.getAttribute(sv ? "data-sv" : "data-en");
    if (text) desc.setAttribute("content", text);
  }
  var note = document.getElementById("lang-note");
  if (note) note.textContent = pack.note;
  var navs = document.querySelectorAll(".site-nav");
  for (var i = 0; i < navs.length; i++) navs[i].setAttribute("aria-label", pack.menu);
  var links = document.querySelectorAll("[data-nav]");
  for (var j = 0; j < links.length; j++) {
    var key = links[j].getAttribute("data-nav");
    if (pack[key]) links[j].textContent = pack[key];
  }
  var enBtn = document.getElementById("lang-en");
  var svBtn = document.getElementById("lang-sv");
  if (enBtn) enBtn.setAttribute("aria-pressed", sv ? "false" : "true");
  if (svBtn) svBtn.setAttribute("aria-pressed", sv ? "true" : "false");
}

apply(storedLang());
var englishButton = document.getElementById("lang-en");
var swedishButton = document.getElementById("lang-sv");
if (englishButton) englishButton.addEventListener("click", function () { apply("en"); });
if (swedishButton) swedishButton.addEventListener("click", function () { apply("sv"); });
