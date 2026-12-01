var API_URL = "https://yellow-sky-4436.prathmeshhande75.workers.dev";
var $ = function (id) { return document.getElementById(id); };

// 1. LIVE CLOCK & BATTERY
(function () {
  var tick = function () { if ($("clock")) $("clock").textContent = new Date().toTimeString().slice(0, 8); };
  tick(); setInterval(tick, 1000);
  if ($("power") && navigator.getBattery) {
    navigator.getBattery().then(function (b) {
      var u = function () { $("power").textContent = Math.round(b.level * 100) + "%"; };
      u(); b.addEventListener("levelchange", u);
    }).catch(function () { $("power").textContent = "100%"; });
  } else if ($("power")) $("power").textContent = "100%";
})();

var lang = "en-IN", hf = false, wakeMode = false, sfxOn = true, listening = false, manualInterrupt = false, rec = null;
var notes = JSON.parse(localStorage.getItem("jarvis_notes") || "[]");
var memory = JSON.parse(localStorage.getItem("jarvis_mem") || "[]");
var att = null, swInt = null, swSec = 0, swLaps = [], defPrompt = null, cachedVoices = [];
var VOX = [
  { t: "UK", n: "British Jarvis", l: ["en-GB", "en-AU"], p: 0.94, r: 1.0, idx: 0 },
  { t: "V5", n: "Deep Mark V", l: ["en-GB", "en-US"], p: 0.78, r: 0.93, idx: 1 },
  { t: "TAC", n: "Crisp Tactical", l: ["en-US", "en-CA"], p: 1.02, r: 1.08, idx: 0 },
  { t: "ADV", n: "Calm Indian", l: ["en-IN", "en-GB"], p: 0.96, r: 0.96, idx: 0 },
  { t: "HST", n: "Dynamic Host", l: ["en-AU", "en-US"], p: 1.12, r: 1.05, idx: 1 }
];
var voxIdx = +localStorage.getItem("jv_vox") || 0;

function loadVoices() {
  if ("speechSynthesis" in window) cachedVoices = speechSynthesis.getVoices() || [];
}
loadVoices();
if ("speechSynthesis" in window) speechSynthesis.onvoiceschanged = loadVoices;

function beep(f, d) {
  if (!sfxOn) return;
  try {
    var ctx = new (window.AudioContext || window.webkitAudioContext)(), o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = f; g.gain.value = 0.06; o.connect(g); g.connect(ctx.destination);
    o.start(); setTimeout(function () { o.stop(); ctx.close(); }, d || 90);
  } catch (e) {}
}

function setState(st) {
  $("state").textContent = st;
  $("orb").className = "orb" + (st === "LISTENING" ? " listening" : st === "SPEAKING" ? " speaking" : "");
  $("orbSub").textContent = st === "LISTENING" ? "LISTENING..." : st === "THINKING" ? "PROCESSING..." : "TAP OR SAY JARVIS";
}

function stopSpeech() {
  if ("speechSynthesis" in window && (speechSynthesis.speaking || speechSynthesis.pending)) {
    manualInterrupt = true;
    speechSynthesis.cancel();
  }
}

function speak(txt) {
  $("banner").textContent = txt;
  if (!("speechSynthesis" in window)) return;
  manualInterrupt = false;
  speechSynthesis.cancel();
  var u = new SpeechSynthesisUtterance(txt.replace(/[*#_`]/g, ""));
  var v = VOX[voxIdx % VOX.length];
  var voices = cachedVoices.length ? cachedVoices : speechSynthesis.getVoices();
  var norm = function (s) { return (s || "").replace("_", "-").toLowerCase(); };
  var match = null;

  if (lang !== "en-IN") {
    match = voices.find(function (x) { return norm(x.lang).indexOf(norm(lang).slice(0, 2)) === 0; });
    u.lang = lang;
  } else {
    var pool = [];
    v.l.forEach(function (loc) {
      voices.forEach(function (x) { if (norm(x.lang).indexOf(norm(loc)) === 0 && pool.indexOf(x) === -1) pool.push(x); });
    });
    if (!pool.length) pool = voices.filter(function (x) { return norm(x.lang).indexOf("en") === 0; });
    if (pool.length) match = pool[v.idx % pool.length];
    u.lang = match ? match.lang : v.l[0];
  }

  if (match) u.voice = match;
  u.pitch = v.p;
  u.rate = v.r;
  u.onstart = function () { setState("SPEAKING"); };
  u.onend = function () {
    if (manualInterrupt) { manualInterrupt = false; return; }
    setState("STANDBY");
    if (hf || wakeMode) startRec();
  };
  speechSynthesis.speak(u);
}

// 2. DOWNLOAD HELPERS (JPG, PNG, PDF, CSV, TXT, HTML, JSON)
function triggerDownload(blob, filename) {
  var url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 2000);
}

function downloadPngFromJpg(dataUrl, filename) {
  var img = new Image();
  img.onload = function () {
    var c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    c.getContext("2d").drawImage(img, 0, 0);
    c.toBlob(function (b) { if (b) triggerDownload(b, filename); }, "image/png");
  };
  img.src = dataUrl;
}

function buildPdfBlob(title, body) {
  if (!window.jspdf || !window.jspdf.jsPDF) return new Blob([title + "\n\n" + body], { type: "text/plain" });
  var doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });
  var w = doc.internal.pageSize.getWidth(), h = doc.internal.pageSize.getHeight();
  doc.setFillColor(12, 18, 38); doc.rect(0, 0, w, 66, "F");
  doc.setTextColor(56, 189, 248); doc.setFontSize(9); doc.text("J.A.R.V.I.S. MARK V · GENERATED DOCUMENT", 40, 25);
  doc.setTextColor(255, 255, 255); doc.setFontSize(15); doc.text(String(title || "Report").slice(0, 62), 40, 48);
  doc.setTextColor(30, 41, 59); doc.setFontSize(11);
  var y = 94, lines = doc.splitTextToSize(String(body || ""), w - 80);
  for (var i = 0; i < lines.length; i++) {
    if (y > h - 48) { doc.addPage(); y = 48; }
    doc.text(lines[i], 40, y); y += 16;
  }
  return doc.output("blob");
}

function addLog(who, text, extra) {
  var d = document.createElement("div"); d.className = "msg" + (who === "JARVIS" ? " ai" : "");
  var tag = document.createElement("div"); tag.className = "msg-tag"; tag.textContent = who;
  var body = document.createElement("div"); body.textContent = text;
  d.appendChild(tag); d.appendChild(body);

  if (extra && extra.imageOut) {
    var img = document.createElement("img"); img.src = extra.imageOut; img.className = "gen-img";
    var row = document.createElement("div"); row.className = "dl-row";
    var bJpg = document.createElement("a"); bJpg.className = "dl-btn"; bJpg.href = extra.imageOut;
    bJpg.download = "jarvis_" + Date.now() + ".jpg"; bJpg.textContent = "⬇ Save JPG";
    var bPng = document.createElement("button"); bPng.className = "dl-btn"; bPng.textContent = "⬇ Save PNG";
    bPng.onclick = function () { downloadPngFromJpg(extra.imageOut, "jarvis_" + Date.now() + ".png"); };
    row.appendChild(bJpg); row.appendChild(bPng); d.appendChild(img); d.appendChild(row);
  }

  if (extra && extra.fileOut) {
    var fo = extra.fileOut, ext = fo.ext || "pdf", fname = (fo.title || "JARVIS_Doc").replace(/\s+/g, "_") + "." + ext;
    var box = document.createElement("div"); box.className = "file-box";
    var prev = document.createElement("div"); prev.style.fontSize = "0.78rem";
    prev.textContent = "📄 " + fname + " (" + fo.content.length + " chars)";
    var btn = document.createElement("button"); btn.className = "dl-btn"; btn.style.marginTop = "7px";
    btn.textContent = "⬇ Download " + ext.toUpperCase();
    btn.onclick = function () {
      var blob = ext === "pdf" ? buildPdfBlob(fo.title, fo.content) : new Blob([fo.content], { type: ext === "csv" ? "text/csv" : "text/plain" });
      triggerDownload(blob, fname);
    };
    box.appendChild(prev); box.appendChild(btn); d.appendChild(box);
  }

  $("log").appendChild(d); $("log").scrollTop = $("log").scrollHeight;
}

// 3. NOTES & KV SYNC
function renderNotes() {
  $("noteCount").textContent = notes.length + " SAVED";
  localStorage.setItem("jarvis_notes", JSON.stringify(notes));
  if (!notes.length) { $("notesList").textContent = 'No notes. Say "add a note..."'; return; }
  $("notesList").innerHTML = "";
  notes.forEach(function (n, idx) {
    var r = document.createElement("div"); r.className = "note-item";
    r.innerHTML = "<span>" + (idx + 1) + ". " + n.replace(/</g, "&lt;") + "</span>";
    var b = document.createElement("button"); b.className = "mini-x"; b.textContent = "✕";
    b.onclick = function () { notes.splice(idx, 1); renderNotes(); syncKV(true); };
    r.appendChild(b); $("notesList").appendChild(r);
  });
}

function syncKV(save) {
  fetch(API_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: save ? "kv_save" : "kv_load", notes: notes, memory: memory }) })
    .then(function (r) { return r.json(); })
    .then(function (d) { if (!save && d && Array.isArray(d.notes) && d.notes.length) { notes = d.notes; renderNotes(); } })
    .catch(function () {});
}
renderNotes(); syncKV(false);

// 4. ATTACHMENTS (PHOTO, VIDEO STORYBOARD, DOCUMENT)
function clearAtt() { att = null; $("attBar").hidden = true; $("camIn").value = ""; $("galIn").value = ""; $("docIn").value = ""; }
$("attClear").onclick = clearAtt;

function handleImage(file) {
  var r = new FileReader();
  r.onload = function () {
    var img = new Image();
    img.onload = function () {
      var c = document.createElement("canvas"), scale = Math.min(1, 900 / Math.max(img.width, img.height));
      c.width = img.width * scale; c.height = img.height * scale;
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      att = { image: c.toDataURL("image/jpeg", 0.82) };
      $("attName").textContent = "🖼️ " + file.name; $("attBar").hidden = false;
    };
    img.src = r.result;
  };
  r.readAsDataURL(file);
}

function handleVideo(file) {
  var v = document.createElement("video"); v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(file);
  v.onloadedmetadata = function () {
    var dur = v.duration || 3, times = [dur * 0.15, dur * 0.5, dur * 0.85], c = document.createElement("canvas"), ctx = c.getContext("2d"), idx = 0;
    c.width = 960; c.height = 240;
    v.onseeked = function () {
      ctx.drawImage(v, idx * 320, 0, 320, 240); idx++;
      if (idx < 3) v.currentTime = times[idx];
      else { att = { image: c.toDataURL("image/jpeg", 0.8) }; $("attName").textContent = "🎬 " + file.name + " (3 frames)"; $("attBar").hidden = false; URL.revokeObjectURL(v.src); }
    };
    v.currentTime = times[0];
  };
}

$("camIn").onchange = function (e) { if (e.target.files[0]) handleImage(e.target.files[0]); };
$("galIn").onchange = function (e) { var f = e.target.files[0]; if (f) (f.type.indexOf("video/") === 0 ? handleVideo(f) : handleImage(f)); };
$("docIn").onchange = function (e) {
  var f = e.target.files[0]; if (!f) return;
  var r = new FileReader();
  r.onload = function () { att = { fileData: r.result, fileName: f.name, fileType: f.type }; $("attName").textContent = "📎 " + f.name; $("attBar").hidden = false; };
  r.readAsDataURL(f);
};
// 5. COMMAND-BASED STOPWATCH & FX CURRENCY ENGINE
function fmtSw(s) {
  var m = Math.floor(s / 60), sec = s % 60;
  return String(m).padStart(2, "0") + ":" + String(sec).padStart(2, "0");
}
function spokenSw(s) {
  var m = Math.floor(s / 60), sec = s % 60;
  return (m ? m + (m === 1 ? " minute " : " minutes ") : "") + sec + (sec === 1 ? " second" : " seconds");
}
function renderSwLive() {
  var dr = $("drawer");
  if (!swInt && swSec === 0) { dr.hidden = true; dr.innerHTML = ""; return; }
  dr.hidden = false;
  var lapTxt = swLaps.length ? " · Lap " + swLaps.length + ": " + fmtSw(swLaps[swLaps.length - 1]) : "";
  dr.innerHTML = '<div style="color:#38bdf8;font-weight:700">⏱️ STOPWATCH ' + (swInt ? "(RUNNING)" : "(PAUSED)") + ': ' + fmtSw(swSec) + lapTxt + '</div>';
}
function handleStopwatchCmd(low) {
  if (!/(stopwatch|\blap\b|elapsed time)/i.test(low)) return false;
  var reply = "";
  if (/(\breset\b|\bclear\b|\brestart\b)/i.test(low)) {
    clearInterval(swInt); swInt = null; swSec = 0; swLaps = [];
    renderSwLive();
    reply = "Stopwatch reset to zero, sir.";
  } else if (/(\bstop\b|\bpause\b|\bhalt\b|\bend\b)/i.test(low)) {
    if (swInt) { clearInterval(swInt); swInt = null; }
    renderSwLive();
    reply = "Stopwatch stopped at " + spokenSw(swSec) + ", sir.";
  } else if (/(\blap\b)/i.test(low)) {
    swLaps.push(swSec);
    renderSwLive();
    reply = "Lap " + swLaps.length + " recorded at " + spokenSw(swSec) + ", sir.";
  } else if (/(check|status|time|how much|what is)/i.test(low) && !/(\bstart\b|\bresume\b|\bbegin\b|\bgo\b)/i.test(low) && (swInt || swSec > 0)) {
    reply = "Stopwatch is " + (swInt ? "running" : "paused") + " at " + spokenSw(swSec) + ", sir.";
  } else {
    if (swInt) {
      reply = "Stopwatch is already running at " + spokenSw(swSec) + ", sir.";
    } else {
      var resumed = swSec > 0;
      swInt = setInterval(function () { swSec++; renderSwLive(); }, 1000);
      renderSwLive();
      reply = resumed ? "Stopwatch resumed at " + spokenSw(swSec) + ", sir." : "Stopwatch started, sir.";
    }
  }
  addLog("JARVIS", reply);
  speak(reply);
  return true;
}


var CUR_MAP = {
  usd: "USD", dollar: "USD", dollars: "USD",
  inr: "INR", rupee: "INR", rupees: "INR", rs: "INR",
  eur: "EUR", euro: "EUR", euros: "EUR",
  gbp: "GBP", pound: "GBP", pounds: "GBP",
  aed: "AED", dirham: "AED", dirhams: "AED",
  sar: "SAR", riyal: "SAR", riyals: "SAR",
  jpy: "JPY", yen: "JPY",
  cad: "CAD", aud: "AUD", sgd: "SGD", cny: "CNY", yuan: "CNY",
  chf: "CHF", kwd: "KWD", dinar: "KWD", qar: "QAR", rub: "RUB"
};

function handleFxCmd(raw) {
  var low = raw.toLowerCase();
  var tokens = low.replace(/[^a-z0-9. ]/g, " ").split(/\s+/);
  var found = [];
  tokens.forEach(function (t) {
    if (CUR_MAP[t] && found.indexOf(CUR_MAP[t]) === -1) found.push(CUR_MAP[t]);
  });
  var explicitFx = /^(\/fx|fx\b|convert\b|exchange rate\b)/i.test(low);
  if (found.length < 2 && !(explicitFx && found.length === 1)) return false;

  var fromCur = found[0];
  var toCur = found[1] || (fromCur === "INR" ? "USD" : "INR");
  var numMatch = raw.replace(/,/g, "").match(/(\d+(\.\d+)?)/);
  var amt = numMatch ? parseFloat(numMatch[1]) : 1;

  setState("THINKING");
  fetch("https://open.er-api.com/v6/latest/" + fromCur)
    .then(function (r) { return r.json(); })
    .then(function (d) {
      var rate = d && d.rates && d.rates[toCur];
      if (!rate) throw new Error("Rate unavailable");
      var total = (amt * rate).toLocaleString("en-IN", { maximumFractionDigits: 2 });
      var reply = amt + " " + fromCur + " equals " + total + " " + toCur + " (1 " + fromCur + " = " + rate.toFixed(2) + " " + toCur + "), sir.";
      addLog("JARVIS", reply);
      speak(reply);
    })
    .catch(function () {
      setState("STANDBY");
      var err = "Live exchange rate for " + fromCur + " to " + toCur + " is unavailable right now, sir.";
      addLog("JARVIS", err);
      speak(err);
    });
  return true;
}
// 5B. VOICE MUSIC PLAYER WITH MULTI-MATCH DISAMBIGUATION
var aud = new Audio(), playlist = [], curSongIdx = -1, lastMatches = [], pendingChoices = [];
aud.onended = function () { if (playlist.length) playTrack((curSongIdx + 1) % playlist.length, false); };

function cleanSongName(name) {
  return name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
}

function renderPlayerBar() {
  var dr = $("drawer");
  if (!playlist.length && !pendingChoices.length) return;
  dr.hidden = false;
  if (pendingChoices.length) {
    dr.innerHTML = '<div style="color:#38bdf8;font-weight:700">🎵 MULTIPLE MATCHES — SAY NUMBER OR TAP:</div>' +
      pendingChoices.map(function (idx, n) {
        return '<div class="note-item" style="cursor:pointer" onclick="playTrack(' + idx + ',true)"><span>' + (n + 1) + '. ' + playlist[idx].title + '</span><span>▶</span></div>';
      }).join("");
    return;
  }
  var t = playlist[curSongIdx];
  if (!t) return;
  dr.innerHTML = '<div class="top-flex"><span style="color:#38bdf8;font-weight:700">🎵 ' + (aud.paused ? "PAUSED" : "PLAYING") + ': ' + t.title + '</span>' +
    '<div class="dl-row" style="margin:0"><button class="mini-x" onclick="playTrack(' + ((curSongIdx - 1 + playlist.length) % playlist.length) + ',true)">⏮</button>' +
    '<button class="mini-x" onclick="toggleAud()">' + (aud.paused ? "▶" : "⏸") + '</button>' +
    '<button class="mini-x" onclick="playTrack(' + ((curSongIdx + 1) % playlist.length) + ',true)">⏭</button></div></div>';
}

function toggleAud() {
  if (!playlist.length) return;
  if (aud.paused) aud.play(); else aud.pause();
  renderPlayerBar();
}

function playTrack(idx, announce) {
  if (!playlist[idx]) return;
  pendingChoices = [];
  curSongIdx = idx;
  aud.src = playlist[idx].url;
  aud.play().catch(function () {});
  renderPlayerBar();
  if ("mediaSession" in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: playlist[idx].title, artist: "J.A.R.V.I.S. Audio" });
    navigator.mediaSession.setActionHandler("play", function () { aud.play(); renderPlayerBar(); });
    navigator.mediaSession.setActionHandler("pause", function () { aud.pause(); renderPlayerBar(); });
    navigator.mediaSession.setActionHandler("nexttrack", function () { playTrack((curSongIdx + 1) % playlist.length, false); });
    navigator.mediaSession.setActionHandler("previoustrack", function () { playTrack((curSongIdx - 1 + playlist.length) % playlist.length, false); });
  }
  if (announce) {
    var r = "Playing " + playlist[idx].title + ", sir.";
    addLog("JARVIS", r); speak(r);
  }
}

$("songIn").onchange = function (e) {
  var files = Array.from(e.target.files || []);
  if (!files.length) return;
  playlist.forEach(function (x) { URL.revokeObjectURL(x.url); });
  playlist = files.map(function (f) { return { title: cleanSongName(f.name), raw: f.name.toLowerCase(), url: URL.createObjectURL(f) }; });
  curSongIdx = 0; pendingChoices = []; lastMatches = [];
  renderPlayerBar();
  var r = playlist.length + " songs loaded into memory, sir. Say 'play' or name any track.";
  addLog("JARVIS", r); speak(r);
};

function handleMusicCmd(raw) {
  var low = raw.toLowerCase().trim();

  // 1. Handle numbered choice when multiple songs matched ("1", "play 2", "number 2")
  if (pendingChoices.length) {
    var num = low.match(/^(?:play\s+|number\s+|option\s+)?([1-9])$/);
    if (num && pendingChoices[+num[1] - 1] !== undefined) {
      playTrack(pendingChoices[+num[1] - 1], true);
      return true;
    }
  }

    // 2. Playback controls (Pause, Resume, Next, Prev, Wrong Song, Volume)
  if (/^(pause|stop)(\s+(the\s+)?(song|music|track|audio|video|stream|it))?$/i.test(low)) {
    if ($("ytFrame")) {
      $("ytFrame").contentWindow.postMessage('{"event":"command","func":"pauseVideo","args":""}', "*");
      addLog("JARVIS", "Stream paused, sir."); speak("Stream paused, sir."); return true;
    }
    if (!playlist.length) return false;
    aud.pause(); renderPlayerBar();
    addLog("JARVIS", "Music paused, sir."); speak("Music paused, sir."); return true;
  }
  if (/^(resume|continue|unpause)(\s+(the\s+)?(song|music|track|audio|video|stream|it))?$/i.test(low)) {
    if ($("ytFrame")) {
      $("ytFrame").contentWindow.postMessage('{"event":"command","func":"playVideo","args":""}', "*");
      addLog("JARVIS", "Resuming stream, sir."); speak("Resuming stream, sir."); return true;
    }
    if (!playlist.length) return false;
    aud.play(); renderPlayerBar();
    addLog("JARVIS", "Resuming playback, sir."); speak("Resuming playback, sir."); return true;
  }
  if (/(next song|next track|skip song|change song|change the song)/i.test(low)) {
    if (!playlist.length) return false;
    playTrack((curSongIdx + 1) % playlist.length, true); return true;
  }
  if (/(previous song|prev song|previous track|last song)/i.test(low)) {
    if (!playlist.length) return false;
    playTrack((curSongIdx - 1 + playlist.length) % playlist.length, true); return true;
  }
  if (/(wrong song|other one|different version|not this one|next match)/i.test(low) && lastMatches.length > 1) {
    var nextM = lastMatches[(lastMatches.indexOf(curSongIdx) + 1) % lastMatches.length];
    playTrack(nextM, true); return true;
  }
  if (/(volume up|louder|increase volume)/i.test(low)) {
    aud.volume = Math.min(1, +(aud.volume + 0.25).toFixed(2));
    addLog("JARVIS", "Volume at " + Math.round(aud.volume * 100) + "%, sir."); return true;
  }
  if (/(volume down|quieter|lower volume|decrease volume)/i.test(low)) {
    aud.volume = Math.max(0.1, +(aud.volume - 0.25).toFixed(2));
    addLog("JARVIS", "Volume at " + Math.round(aud.volume * 100) + "%, sir."); return true;
  }

    // 3. Play local song OR fallback to online stream / YouTube search
  if (!/^play\b/i.test(low)) return false;
  var query = low.replace(/^play\s+(the\s+)?(song\s+|track\s+|music\s+)?/i, "").trim();

  // Built-in free online streams when no local files are loaded
  var ONLINE_STREAMS = [
    { title: "Online Lofi Beats Radio", url: "https://streams.ilovemusic.de/iloveradio17.mp3" },
    { title: "Online Chillhop Stream", url: "https://streams.ilovemusic.de/iloveradio2.mp3" }
  ];

  if (!playlist.length && (!query || /^(songs|music|radio|lofi|chill|anything|something)$/i.test(query))) {
    playlist = ONLINE_STREAMS.map(function (s) { return { title: s.title, raw: s.title.toLowerCase(), url: s.url }; });
    playTrack(0, true);
    return true;
  }

  var words = query.split(/\s+/).filter(function (w) { return w !== "by" && w !== "version"; });
  var matches = [];
  playlist.forEach(function (t, i) {
    if (words.every(function (w) { return t.raw.indexOf(w) > -1; })) matches.push(i);
  });

  if (matches.length === 1) {
    playTrack(matches[0], true);
    return true;
  }
  if (matches.length > 1) {
    lastMatches = matches;
    pendingChoices = matches.slice(0, 5);
    renderPlayerBar();
    var listTxt = pendingChoices.map(function (idx, n) { return (n + 1) + ", " + playlist[idx].title; }).join(". ");
    var ask = "I found " + matches.length + " matching tracks, sir: " + listTxt + ". Which number shall I play?";
    addLog("JARVIS", ask); speak(ask);
    return true;
  }
      // If song isn't on your phone, resolve a real YouTube video ID via Worker and play in HUD
  var dr = $("drawer");
  dr.hidden = false;
  dr.innerHTML = '<div style="color:#38bdf8;font-weight:700">🔎 SEARCHING STREAM: ' + query.toUpperCase() + '...</div>';
    // If song isn't on your phone, resolve a real YouTube video ID quickly and play in HUD
  var dr = $("drawer");
  dr.hidden = false;
  dr.innerHTML = '<div style="color:#38bdf8;font-weight:700">🔎 LOADING STREAM: ' + query.toUpperCase() + '...</div>';
  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, 5000);

  fetch(API_URL, {
    method: "POST",
    signal: ctrl.signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "ytsearch", prompt: query })
  }).then(function (r) { return r.json(); }).then(function (d) {
    clearTimeout(timer);
    if (!d.videoId) throw new Error("No videoId");
    dr.innerHTML =
      '<div class="top-flex" style="margin-bottom:6px"><span style="color:#38bdf8;font-weight:700">▶️ ONLINE STREAM: ' + query.toUpperCase() + '</span>' +
      '<button class="mini-x" onclick="$(\'drawer\').hidden=true;$(\'drawer\').innerHTML=\'\'">✕</button></div>' +
      '<iframe id="ytFrame" width="100%" height="180" style="border:0;border-radius:10px" allow="autoplay; encrypted-media" ' +
      'src="https://www.youtube.com/embed/' + d.videoId + '?autoplay=1&enablejsapi=1"></iframe>';
  }).catch(function () {
    clearTimeout(timer);
    dr.innerHTML = '<div class="top-flex"><span style="color:#f87171">Stream blocked or timed out.</span>' +
      '<a class="mini-x" style="text-decoration:none" target="_blank" href="https://music.youtube.com/search?q=' + encodeURIComponent(query) + '">Open YT Music ↗</a></div>';
  });
  var msg = "Loading " + query + ", sir.";
  addLog("JARVIS", msg); speak(msg);
  return true;
}



// 6. INTENT DETECTION & COMMAND ROUTER
function detectIntent(raw) {
  var low = raw.toLowerCase().trim();
  if (/^(\/img|img:|generate (an? )?(image|photo|poster|logo|wallpaper)|create (an? )?(image|photo|poster|logo|wallpaper)|draw |make (an? )?(image|photo|poster)|imagine )/i.test(low)) {
    return { mode: "image", prompt: raw.replace(/^(\/img|img:|generate (an? )?(image|photo|poster|logo|wallpaper)( of)?|create (an? )?(image|photo|poster|logo|wallpaper)( of)?|draw|make (an? )?(image|photo|poster)( of)?|imagine)\s*/i, "").trim() || raw };
  }
  if (/^(\/pdf|make (a )?pdf|create (a )?pdf|generate (a )?pdf|write (a )?pdf|export pdf|save as pdf|pdf (on|about|for))/i.test(low)) {
    return { mode: "docgen", fileExt: "pdf", prompt: raw.replace(/^(\/pdf|make (a )?pdf|create (a )?pdf|generate (a )?pdf|write (a )?pdf|export pdf|save as pdf)\s*(on|about|of|for)?\s*/i, "").trim() || raw };
  }
  if (/^(\/csv|make (a )?(csv|spreadsheet)|create (a )?(csv|spreadsheet)|generate (a )?csv|export csv|excel sheet)/i.test(low)) {
    return { mode: "docgen", fileExt: "csv", prompt: raw.replace(/^(\/csv|make (a )?(csv|spreadsheet)|create (a )?(csv|spreadsheet)|generate (a )?csv|export csv|excel sheet)\s*(on|about|of|for)?\s*/i, "").trim() || raw };
  }
  if (/^(\/file|make (a )?(txt|text file|html|json)|create (a )?(txt|text file|html|json|file)|save as (txt|html|json))/i.test(low)) {
    var ext = /html/i.test(low) ? "html" : /json/i.test(low) ? "json" : "txt";
    return { mode: "docgen", fileExt: ext, prompt: raw };
  }
  return null;
}

async function runCmd(text) {
  var q = (text || $("cmd").value).trim();
  if (!q && !att) return;
  if (!q && att) q = "Analyze this attachment in detail.";
  $("cmd").value = ""; addLog("YOU", q); beep(660, 70);

  var low = q.toLowerCase();
  if (low.indexOf("add a note") === 0 || low.indexOf("add note") === 0 || low.indexOf("note:") === 0) {
    var item = q.replace(/^(add a note|add note|note:)\s*/i, "").trim();
    if (item) { notes.push(item); renderNotes(); syncKV(true); var r1 = "Note saved, sir: " + item; addLog("JARVIS", r1); speak(r1); return; }
  }
  if (low === "clear notes") { notes = []; renderNotes(); syncKV(true); addLog("JARVIS", "All notes cleared, sir."); speak("All notes cleared, sir."); return; }

  if (!att && handleStopwatchCmd(low)) return;
  if (!att && handleFxCmd(q)) return;
    if (!att && handleMusicCmd(q)) return;


  setState("THINKING");
  var payload = { message: q, lang: lang, memory: notes };
  var intent = !att ? detectIntent(q) : null;
  if (intent) { payload.mode = intent.mode; payload.prompt = intent.prompt; if (intent.fileExt) payload.fileExt = intent.fileExt; }
  if (att) { Object.assign(payload, att); clearAtt(); }

  try {
    var res = await fetch(API_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    var data = await res.json();
    var reply = data.reply || "Command processed, sir.";
    addLog("JARVIS", reply, data);
    speak(reply);
  } catch (e) {
    setState("STANDBY");
    var err = "Unable to reach neural server, sir. Check your internet connection.";
    addLog("JARVIS", err); speak(err);
  }
}

// 7. UI CONTROLS, VOICE RECOGNITION & QR UTILITY
$("sendBtn").onclick = function () { runCmd(); };
$("cmd").onkeydown = function (e) { if (e.key === "Enter") runCmd(); };
$("stopBtn").onclick = function () { stopSpeech(); setState("STANDBY"); };
$("clearLog").onclick = function () { $("log").innerHTML = ""; };

function setLang(l, btnId) {
  lang = l; $("langBadge").textContent = l;
  ["langEN", "langHI", "langMR"].forEach(function (id) { $(id).classList.toggle("active", id === btnId); });
}
$("langEN").onclick = function () { setLang("en-IN", "langEN"); };
$("langHI").onclick = function () { setLang("hi-IN", "langHI"); };
$("langMR").onclick = function () { setLang("mr-IN", "langMR"); };
$("sfxBtn").onclick = function () { sfxOn = !sfxOn; $("sfxBtn").classList.toggle("active", sfxOn); };
$("hfBtn").onclick = function () { hf = !hf; $("hfBtn").classList.toggle("active", hf); };
$("wakeBtn").onclick = function () { wakeMode = !wakeMode; $("wakeBtn").classList.toggle("active", wakeMode); if (wakeMode) startRec(); };
$("voxBtn").onclick = function () {
  voxIdx = (voxIdx + 1) % VOX.length;
  localStorage.setItem("jv_vox", voxIdx);
  $("voxBtn").textContent = VOX[voxIdx].t;
  beep(740, 70);
  speak(VOX[voxIdx].n + " voice active, sir.");
};
$("voxBtn").textContent = VOX[voxIdx % VOX.length].t;

document.querySelectorAll("[data-q]").forEach(function (b) { b.onclick = function () { runCmd(b.getAttribute("data-q")); }; });
document.querySelectorAll("[data-pre]").forEach(function (b) { b.onclick = function () { $("cmd").value = b.getAttribute("data-pre"); $("cmd").focus(); }; });
document.querySelectorAll("[data-tool]").forEach(function (b) {
  b.onclick = function () {
    var t = b.getAttribute("data-tool"), dr = $("drawer");
    if (t === "qr") {
      dr.hidden = false;
      dr.innerHTML = '<div class="cmd-row"><input class="cmd-in" id="qrTxt" placeholder="URL or text for QR..." /><button class="send-btn" id="qrGo">GEN</button></div><div id="qrOut"></div>';
      $("qrGo").onclick = function () {
        var u = "https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=" + encodeURIComponent($("qrTxt").value || "https://jarvi---s.pages.dev");
        $("qrOut").innerHTML = '<img src="' + u + '" style="border-radius:10px;margin-top:6px" />';
      };
    }
  };
});

function startRec() {
  stopSpeech();
  if (!aud.paused) { aud.pause(); renderPlayerBar(); }
  if ($("ytFrame")) $("ytFrame").contentWindow.postMessage('{"event":"command","func":"pauseVideo","args":""}', "*");
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR || listening) return;
  rec = new SR(); rec.lang = lang; rec.interimResults = false;
  rec.onstart = function () { listening = true; setState("LISTENING"); beep(520, 70); };
  rec.onresult = function (e) {
    var said = e.results[0][0].transcript;
    if (wakeMode && !hf && said.toLowerCase().indexOf("jarvis") === -1) return;
    runCmd(said.replace(/^jarvis[, ]*/i, ""));
  };
  rec.onend = function () { listening = false; if ($("state").textContent === "LISTENING") setState("STANDBY"); };
  rec.start();
}

$("orb").onclick = function () {
  stopSpeech();
  if (listening && rec) {
    try { rec.stop(); } catch (e) {}
    listening = false;
    setState("STANDBY");
    return;
  }
  startRec();
};

window.addEventListener("beforeinstallprompt", function (e) {
  e.preventDefault(); defPrompt = e; $("instBtn").hidden = false;
  $("instBtn").onclick = function () { if (defPrompt) defPrompt.prompt(); };
});
