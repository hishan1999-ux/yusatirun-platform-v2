/* Delegated strictly to yusatirun_role_router.js */
/* YUSATIRUN_MEDIA_NAV_BOOTSTRAP_V1:
 * يحمّل طبقة الوسائط الموحّدة (المخزن + الجسر) في صفحات العرض التي تعتمد هذا الملف
 * (pages/second_hub.html) دون تعديل HTML الصفحة نفسها. التحميل متسلسل: المخزن ثم الجسر،
 * وفشل أي ملف لا يؤثر على بقية الصفحة أو على توجيه الأدوار. */
(function () {
  if (window.__yusMediaNavBootstrapLoaded) return;
  window.__yusMediaNavBootstrapLoaded = true;
  try {
    var cs = document.currentScript;
    var base = "../js/";
    if (cs && cs.src) {
      base = String(cs.src).replace(/[?#].*$/, "").replace(/[^\/]*$/, "");
    }
    function loadScript(src, onDone) {
      try {
        var s = document.createElement("script");
        s.src = src;
        s.async = false;
        s.setAttribute("data-yus-media-loader", "1");
        s.onload = function () { if (typeof onDone === "function") onDone(true); };
        s.onerror = function () { if (typeof onDone === "function") onDone(false); };
        (document.head || document.documentElement).appendChild(s);
      } catch (e) {
        if (typeof onDone === "function") onDone(false);
      }
    }
    loadScript(base + "yusatirun_media_store.js?v=20261228a", function () {
      loadScript(base + "yusatirun_media_bridge.js?v=20261228a", function () {});
    });
  } catch (e) {}
})();
