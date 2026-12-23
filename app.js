"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const el = (tag, cls, txt) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (txt !== undefined) node.textContent = txt;
    return node;
  };
  const boardScene = $("brett-szene");
  const street = $("street-transition");
  const introScene = $("intro-scene");
  const dialog = $("reading");
  const readingContent = $("reading-content");
  const prefersMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let config, trigger = null, activeNotice = null;
  let soundEnabled = false, audioContext = null;
  let currentAnimation, stage = "board";
  const delay = ms => new Promise(resolve => setTimeout(resolve, prefersMotion.matches ? 0 : ms));
  const styles = new Set(["zeitung", "brief", "abgerissen", "quittung", "steckbrief", "altpapier", "wanted"]);

  // Erweiterung: eigene Aktion hier oder in einer separaten Datei registrieren.
  // Aufruf erhält den Aushang und eine kleine API, ohne die restliche UI zu ändern.
  const handlers = new Map([
    ["einladung", (notice, api) => api.open(notice, true)],
    ["lesen", (notice, api) => api.open(notice, false)]
  ]);
  window.NoticeBoard = {
    registerAction(name, handler) {
      if (typeof handler !== "function" || !name || name === "keine") throw new Error("Ungültige Aktion");
      handlers.set(name, handler);
      if (config) renderBoard();
    }
  };

  function line() { return el("div", "rule"); }
  function textForNotice(item, container, headingId, reading = false) {
    const h = el("h2", "", item.titel);
    if (headingId) h.id = headingId;
    container.append(h);
    if (item.stil === "wanted") {
      const portrait = el("div", "wanted-portrait");
      portrait.setAttribute("aria-hidden", "true");
      container.append(portrait);
    }
    const emphasis = item.stil === "steckbrief" || item.aktion === "einladung";
    if (emphasis) container.append(line());
    ((!reading && item.vorschauAbsaetze) || item.absaetze || []).forEach(p => container.append(el("p", "", p)));
    if (item.fuss) {
      if (emphasis) container.append(line());
      container.append(el("p", "reward", item.fuss));
    }
    // Neutrale dekorative Blindzeilen nur für ausdrücklich gekennzeichnete Platzhalter.
    if (!reading && item.aktion === "keine" && (item.absaetze || []).some(p => /^\[.*\]$/.test(p))) {
      const blank = el("div", "placeholder-lines");
      blank.setAttribute("aria-hidden", "true");
      container.append(blank);
    }
  }
  function pos(item, property, fallback, min, max) {
    const val = item.position?.[property];
    return typeof val === "number" && Number.isFinite(val) ? Math.min(max, Math.max(min, val)) : fallback;
  }
  function renderBoard() {
    const root = $("notices");
    root.replaceChildren();
    for (const [index, item] of config.aushaenge.entries()) {
      if (item.sichtbar === false) continue;
      const interactive = handlers.has(item.aktion);
      const style = styles.has(item.stil) ? item.stil : "brief";
      const card = el(interactive ? "button" : "article", "notice " + style);
      card.dataset.noticeId = item.id;
      card.style.setProperty("--x", pos(item, "x", 5 + (index * 17) % 70, 0, 98) + "%");
      card.style.setProperty("--y", pos(item, "y", 5 + (index * 14) % 65, 0, 90) + "%");
      card.style.setProperty("--w", pos(item, "breite", 25, 16, 95) + "%");
      card.style.setProperty("--h", pos(item, "hoehe", 30, 12, 95) + "%");
      const mobile = {position:item.position?.mobil};
      card.style.setProperty("--mx", pos(mobile, "x", pos(item,"x",5,0,98), 0, 98) + "%");
      card.style.setProperty("--my", pos(mobile, "y", pos(item,"y",5,0,90), 0, 95) + "%");
      card.style.setProperty("--mw", pos(mobile, "breite", 45, 16, 95) + "%");
      card.style.setProperty("--mh", pos(mobile, "hoehe", 25, 10, 95) + "%");
      card.style.setProperty("--mr", pos(mobile, "drehung", 0, -25, 25) + "deg");
      card.style.setProperty("--rot", pos(item, "drehung", 0, -25, 25) + "deg");
      card.style.setProperty("--z", pos(item, "ebene", index + 1, 0, 100));
      const firstPin = el("span", "pin");
      firstPin.setAttribute("aria-hidden", "true");
      const sheet = el("div", "paper-sheet paper-surface");
      const ink = el("div", "notice-ink");
      textForNotice(item, ink, "");
      sheet.append(ink);
      card.append(firstPin, sheet);
      if (style === "zeitung" || style === "quittung" || style === "steckbrief" || style === "wanted") {
        const secondPin = el("span", "pin secondary");
        secondPin.setAttribute("aria-hidden", "true");
        card.append(secondPin);
      }
      if (interactive) {
        card.type = "button";
        card.setAttribute("aria-haspopup", "dialog");
        card.setAttribute("aria-label", item.titel + " – " + config.seite.brettHinweis);
        card.addEventListener("click", () => {
          trigger = card;
          handlers.get(item.aktion)(item, { open: openNotice, accept: showIntro, close: closeNotice });
        });
      }
      root.append(card);
    }
    fitAll();
    document.fonts?.ready.then(fitAll);
  }
  function fitAll() {
    document.querySelectorAll(".notice .paper-sheet").forEach(sheet => {
      const ink = sheet.firstElementChild;
      if (!ink || !sheet.clientHeight) return;
      const cs = getComputedStyle(sheet);
      const available = sheet.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const needed = ink.scrollHeight;
      ink.style.setProperty("--ink-scale", Math.min(1, available / Math.max(needed, 1)));
    });
  }
  window.addEventListener("resize", fitAll);
  function makeButton(text, cls, action) {
    const button = el("button", cls, text);
    button.type = "button";
    button.addEventListener("click", action);
    return button;
  }
  function openNotice(item, invitation = false) {
    if (dialog.open) return;
    activeNotice = item;
    readingContent.replaceChildren();
    const paper = el("article", "reading-paper paper-surface");
    textForNotice(item, paper, "reading-title", true);
    const decision = el("section", "decision paper-surface");
    if (invitation) decision.append(el("p", "", config.seite.frage));
    const actions = el("div", "actions");
    if (invitation) actions.append(
      makeButton(config.seite.annehmen, "ink-choice primary", showIntro),
      makeButton(config.seite.ablehnen, "ink-choice", closeNotice)
    );
    else actions.append(makeButton(config.seite.schliessen, "ink-choice", closeNotice));
    decision.append(actions);
    readingContent.append(paper, decision);
    const start = trigger?.getBoundingClientRect();
    dialog.showModal();
    dialog.scrollTop = 0;
    const heading = $("reading-title");
    heading.tabIndex = -1;
    heading.focus({preventScroll:true});
    const end = readingContent.getBoundingClientRect();
    if (start && end.width && !prefersMotion.matches && readingContent.animate) {
      const dx = start.left + start.width / 2 - (end.left + end.width / 2);
      const dy = start.top + start.height / 2 - (end.top + end.height / 2);
      const scale = Math.min(start.width / end.width, .92);
      currentAnimation = readingContent.animate([
        { transform: "translate(" + dx + "px," + dy + "px) scale(" + scale + ") rotate(" + (item.position?.drehung || 0) + "deg)", opacity: .75 },
        { transform: "none", opacity: 1 }
      ], {duration:430,easing:"cubic-bezier(.18,.75,.22,1)"});
    }
    rustle();
  }
  function closeNotice() {
    if (!dialog.open) return;
    currentAnimation?.cancel();
    dialog.close();
    rustle();
  }
  dialog.addEventListener("close", () => {
    if (stage === "board" && !boardScene.hidden && trigger?.isConnected) trigger.focus({preventScroll:true});
    activeNotice = null;
  });
  dialog.addEventListener("click", event => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closeNotice();
  });
  // Escape uses the native dialog behavior and restores focus.
  async function showIntro() {
    if (stage !== "board") return;
    stage = "transition";
    rustle(true);
    currentAnimation?.cancel();
    if (dialog.open) dialog.close();
    if (!prefersMotion.matches) {
      // The street is a short, noninteractive crossfade, not a separate scene.
      boardScene.inert = true;
      street.hidden = false;
      document.body.classList.add("cinematic");
      await delay(30);
      street.classList.add("visible");
      await delay(750);
    }
    boardScene.hidden = true;
    boardScene.inert = false;
    introScene.hidden = false;
    window.scrollTo(0,0);
    if (!prefersMotion.matches) {
      await delay(420);
      street.classList.remove("visible");
      await delay(1050);
    }
    street.hidden = true;
    document.body.classList.remove("cinematic");
    stage = "intro";
    $("intro-title").focus({preventScroll:true});
  }
  function showBoard() {
    if (stage !== "intro") return;
    stage = "board";
    street.hidden = true;
    introScene.hidden = true;
    boardScene.hidden = false;
    boardScene.inert = false;
    fitAll();
    window.scrollTo(0,0);
    trigger?.focus({preventScroll:true});
  }
  $("return-board").addEventListener("click", showBoard);

  // Kurzes, rein lokal synthetisiertes Papierrauschen, ohne Musik oder Downloads.
  function rustle(longer = false) {
    if (!soundEnabled || !audioContext || audioContext.state !== "running") return;
    const now = audioContext.currentTime, duration = longer ? .6 : .32;
    const buffer = audioContext.createBuffer(1, Math.ceil(audioContext.sampleRate * duration), audioContext.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i=0; i<samples.length; i++) {
      const t = i/samples.length;
      const pulse = Math.sin(t*Math.PI) * (.5+.5*Math.sin(t*37)**2);
      samples[i] = (Math.random()*2-1) * pulse;
    }
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    const filter = audioContext.createBiquadFilter();
    filter.type = "bandpass"; filter.frequency.value = 1400; filter.Q.value = .6;
    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(.055,now);
    source.connect(filter).connect(gain).connect(audioContext.destination);
    source.start();
  }
  $("sound").addEventListener("click", async () => {
    if (!soundEnabled) {
      try {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return;
        audioContext ??= new Context();
        await audioContext.resume();
        soundEnabled = audioContext.state === "running";
        if (soundEnabled) rustle();
      } catch (e) { soundEnabled = false; console.warn("Audio nicht verfügbar", e); }
    } else {
      soundEnabled = false;
      await audioContext?.suspend().catch(() => {});
    }
    $("sound").setAttribute("aria-pressed", String(soundEnabled));
    $("sound-label").textContent = soundEnabled ? config.seite.tonAn : config.seite.tonAus;
  });
  // A font-family CSS value alone is not proof that a font actually loaded.
  // Verify usable font faces, then re-fit text once the real glyph metrics are known.
  async function prepareFonts() {
    if (!document.fonts?.load) return;
    const required = [
      ['OldStandard-Regular', '400 20px "OldStandard"', 'Mutige Männer und Frauen'],
      ['OldStandard-Bold', '700 24px "OldStandard"', 'GESUCHT! GOLDSTÜCKE'],
      ['OldStandard-Italic', 'italic 400 20px "OldStandard"', 'Der Wirt'],
      ['Rye', '400 24px "Rye"', 'WANTED'],
      ['Cormorant', '650 28px "Cormorant"', 'No Saints West of Eden']
    ];
    const job=Promise.all(required.map(async ([name, spec, sample]) => {
      try {
        const faces=await document.fonts.load(spec,sample);
        return name+':'+(faces.length && faces.every(f=>f.status==="loaded") ? "loaded" : "missing");
      } catch { return name+":error"; }
    })).then(statuses=>{
      document.documentElement.dataset.fontStatus=statuses.join(",");
      fitAll();
      if(statuses.some(s=>!s.endsWith(":loaded"))) console.warn("Lokale Schriftdateien:",statuses);
    });
    await Promise.race([job,new Promise(resolve=>setTimeout(resolve,1500))]);
  }
  async function init() {
    try {
      const response = await fetch("texte.json?v=7", {cache:"no-cache"});
      if (!response.ok) throw new Error("texte.json: " + response.status);
      config = await response.json();
      const page = config.seite;
      document.title = page.browserTitel;
      $("board-title").textContent = page.brettTitel;
      $("board-hint").textContent = page.brettHinweis;
      $("sound-label").textContent = page.tonAus;
      $("credits").textContent = page.quellen;
      $("return-board").textContent = page.schliessen;
      $("intro-title").textContent = config.einfuehrung.titel;
      config.einfuehrung.absaetze.forEach(text => $("world-text").append(el("p", "", text)));
      const call = config.einfuehrung.charakteraufruf;
      if (call?.titel && Array.isArray(call.absaetze)) {
        const section = el("section", "character-call");
        const heading = el("h2", "", call.titel);
        heading.id = "character-call-title";
        section.setAttribute("aria-labelledby", heading.id);
        section.append(heading);
        call.absaetze.forEach(text => section.append(el("p", "", text)));
        $("world-text").after(section);
      }
      await prepareFonts();
      renderBoard();
    } catch (err) {
      console.error(err);
      $("error").textContent = config?.seite?.ladefehler || "Die Konfigurationsdatei texte.json konnte nicht geladen werden. Starte die Website über start-local.cmd oder einen lokalen Webserver.";
      $("error").hidden = false;
      $("sound").disabled = true;
    }
  }
  init();
})();
