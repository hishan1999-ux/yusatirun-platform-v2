/* YUSATIRUN_VIDEO_CLEAN_V1 — كل فيديو في المنصة يعمل تلقائياً بلا أي أزرار أدوات */
(function () {
  if (window.__yusVideoCleanV1) return;
  window.__yusVideoCleanV1 = true;

  function lockVideo(v) {
    if (!v || v.tagName !== "VIDEO") return;
    try {
      v.controls = false;
      if (v.hasAttribute("controls")) v.removeAttribute("controls");
      v.muted = true;
      v.defaultMuted = true;
      v.loop = true;
      v.autoplay = true;
      v.playsInline = true;
      v.setAttribute("muted", "");
      v.setAttribute("loop", "");
      v.setAttribute("autoplay", "");
      v.setAttribute("playsinline", "");
      v.setAttribute("disablepictureinpicture", "");
      v.setAttribute("controlslist", "nodownload nofullscreen noremoteplayback noplaybackrate");
      v.disablePictureInPicture = true;
      const pr = v.play();
      if (pr && typeof pr.catch === "function") pr.catch(function () {});
    } catch (_) {}
  }

  function sweep() {
    document.querySelectorAll("video").forEach(lockVideo);
  }

  function start() {
    sweep();
    setTimeout(sweep, 200);
    setTimeout(sweep, 700);
    setTimeout(sweep, 1800);

    const obs = new MutationObserver(function (mutations) {
      let needSweep = false;
      for (const m of mutations) {
        if (m.type === "attributes" && m.target && m.target.tagName === "VIDEO") {
          if (m.attributeName === "controls") {
            const v = m.target;
            v.controls = false;
            if (v.hasAttribute("controls")) v.removeAttribute("controls");
          }
          continue;
        }
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.tagName === "VIDEO") { lockVideo(n); continue; }
          if (n.querySelectorAll) {
            const list = n.querySelectorAll("video");
            for (let i = 0; i < list.length; i++) lockVideo(list[i]);
          }
          if (n.querySelectorAll && n.querySelectorAll("[controls]").length) needSweep = true;
        }
      }
      if (needSweep) sweep();
    });

    obs.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["controls"]
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
