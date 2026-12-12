(function () {
  "use strict";

  var TOOL_KEY = "smartstitch_web_tool_v1";
  var OCR_PATH = "/ocr/";
  var TITLES = {
    smartstitch: "SmartStitch Web",
    ocr: "VAN OCR – Image to Text Extractor · SmartStitch"
  };

  function normalizeTool(value) {
    return String(value || "").toLowerCase() === "ocr" ? "ocr" : "smartstitch";
  }

  function toolFromLocation() {
    try {
      var query = new URLSearchParams(window.location.search);
      var fromQuery = query.get("tool") || query.get("tab") || "";
      if (fromQuery) return normalizeTool(fromQuery);
      var hash = (window.location.hash || "").replace(/^#\/?/, "").split(/[?&#]/)[0];
      if (hash === "ocr" || hash === "smartstitch") return hash;
    } catch (e) { /* URLSearchParams tidak tersedia */ }
    return null;
  }

  function storedTool() {
    try { return normalizeTool(localStorage.getItem(TOOL_KEY)); }
    catch (e) { return "smartstitch"; }
  }

  var tabs = Array.prototype.slice.call(document.querySelectorAll(".tool-tab[data-tool]"));
  var panels = {
    smartstitch: document.getElementById("tool-smartstitch"),
    ocr: document.getElementById("tool-ocr")
  };
  var ocrFrame = document.getElementById("ocrFrame");
  var ocrLoading = document.getElementById("ocrLoading");
  var currentTool = "smartstitch";
  var ocrLoaded = false;

  function loadOcrFrame() {
    if (!ocrFrame || ocrLoaded) return;
    ocrLoaded = true;
    ocrFrame.addEventListener("load", function () {
      if (ocrLoading) ocrLoading.classList.add("done");
    }, { once: true });
    // Dimuat malas pada aktivasi pertama agar tab SmartStitch tetap ringan,
    // lalu iframe dipertahankan agar state VAN-OCR (riwayat, pengaturan) utuh
    // saat pengguna bolak-balik antar-tab.
    ocrFrame.src = OCR_PATH;
  }

  function setTool(tool, options) {
    var next = normalizeTool(tool);
    var opts = options || {};
    currentTool = next;

    document.documentElement.setAttribute("data-tool", next);
    document.title = TITLES[next];

    tabs.forEach(function (tab) {
      var active = tab.getAttribute("data-tool") === next;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
    });

    Object.keys(panels).forEach(function (key) {
      var panel = panels[key];
      if (panel) panel.hidden = key !== next;
    });

    if (next === "ocr") loadOcrFrame();

    if (!opts.skipPersist) {
      try { localStorage.setItem(TOOL_KEY, next); } catch (e) { /* abaikan */ }
    }
    if (!opts.skipHash) {
      try {
        var url = window.location.pathname + "#" + next;
        window.history.replaceState(window.history.state, "", url);
      } catch (e) { /* abaikan */ }
    }
    if (opts.focus) {
      var activeTab = tabs.filter(function (t) { return t.getAttribute("data-tool") === next; })[0];
      if (activeTab) activeTab.focus();
    }
    return next;
  }

  tabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      setTool(tab.getAttribute("data-tool"), { focus: false });
    });
  });

  var tablist = document.querySelector(".tool-tabs");
  if (tablist) {
    tablist.addEventListener("keydown", function (event) {
      var index = tabs.indexOf(document.activeElement);
      if (index < 0) return;
      var nextIndex = null;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (index + 1) % tabs.length;
      else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = tabs.length - 1;
      if (nextIndex === null) return;
      event.preventDefault();
      setTool(tabs[nextIndex].getAttribute("data-tool"), { focus: true });
    });
  }

  document.addEventListener("keydown", function (event) {
    if (!event.altKey || event.ctrlKey || event.metaKey) return;
    var target = event.target;
    var tag = target && target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (target && target.isContentEditable)) return;
    if (event.key === "1") { event.preventDefault(); setTool("smartstitch", { focus: true }); }
    else if (event.key === "2") { event.preventDefault(); setTool("ocr", { focus: true }); }
  });

  window.addEventListener("hashchange", function () {
    var tool = toolFromLocation();
    if (tool && tool !== currentTool) setTool(tool, { skipHash: true, skipPersist: true });
  });

  var initial = toolFromLocation() || document.documentElement.getAttribute("data-tool") || storedTool();
  setTool(initial, { skipHash: !!toolFromLocation(), skipPersist: false });
  try {
    if (toolFromLocation()) window.history.replaceState(window.history.state, "", window.location.pathname + "#" + currentTool);
  } catch (e) { /* abaikan */ }

  window.SmartStitchTools = {
    setTool: function (tool) { return setTool(tool); },
    getTool: function () { return currentTool; }
  };
})();
