(function () {
  const DB_NAME = "YusatirunPlatformV2DB";
  const DB_VER = 4;
  const STORE = "home_ui_slots";

  function seriesKey() {
    const k = new URLSearchParams(location.search).get("series") || "tamhidi";
    return k.toLowerCase().trim() || "tamhidi";
  }

  function openDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("no indexedDB"));
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "key" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function getAllSlots() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  function isVideo(rec) {
    const mime = String((rec && (rec.fileType || rec.type || (rec.blob && rec.blob.type))) || "").toLowerCase();
    const name = String((rec && rec.fileName) || "").toLowerCase();
    const url = String((rec && (rec.dataUrl || rec.url)) || "").toLowerCase();
    return mime.startsWith("video/") || /\.(mp4|webm|mov|m4v)(\?|$)/.test(name) || url.startsWith("data:video/");
  }

  function isBlobLike(v) {
    return !!(v && typeof v === "object" && typeof v.size === "number" && typeof v.slice === "function" && typeof v.type === "string");
  }

  function renderInto(el, rec) {
    if (!el || !rec) return;
    const src = isBlobLike(rec.blob) ? URL.createObjectURL(rec.blob) : (rec.dataUrl || rec.url || "");
    if (!src) return;
    if (isVideo(rec)) {
      const cur = el.querySelector("video[data-yus-core='1']");
      if (cur && cur.getAttribute("data-src") === src) return;
      el.innerHTML = "";
      const v = document.createElement("video");
      v.src = src;
      v.controls = false;
      v.removeAttribute("controls");
      v.playsInline = true;
      v.muted = true;
      v.loop = true;
      v.autoplay = true;
      v.preload = "metadata";
      v.setAttribute("data-yus-core", "1");
      v.setAttribute("data-src", src);
      v.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:12px;display:block;";
      el.appendChild(v);
    } else {
      el.innerHTML = "";
      const img = document.createElement("img");
      img.src = src;
      img.alt = rec.fileName || "";
      img.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:12px;display:block;";
      el.appendChild(img);
    }
  }

  // اختيار أحدث سجل مرفوع من بين المفاتيح: يعتمد على طبقة الوسائط الموحّدة (updatedAt) إن وُجدت
  // ثم يرجع إلى الأولوية الثابتة القديمة حتى لا تتعطل الصفحة دون الطبقة.
  async function pick(byKey, keys) {
    const store = window.YusatirunMediaStore;
    if (store && typeof store.pickByKeys === "function") {
      try {
        const rec = await store.pickByKeys(keys);
        if (rec) return rec;
      } catch (_) {}
    }
    for (const k of keys) {
      const rec = byKey.get(k);
      if (rec && (isBlobLike(rec.blob) || rec.dataUrl || rec.url)) return rec;
    }
    return null;
  }

  async function hydrateSeriesView() {
    const sKey = seriesKey();
    let rows = [];
    try { rows = await getAllSlots(); } catch (_) { rows = []; }
    const byKey = new Map(rows.filter(r => r && r.key).map(r => [String(r.key), r]));

    // الشعارات (يمين/يسار) — الأحدث زمنياً يفوز عند وجود أكثر من مفتاح
    const pubRec = await pick(byKey, ["publisher_logo", "second_hub_publisher_logo", "pub_logo", "logo"]);
    if (pubRec) renderInto(document.getElementById("pubSlot"), pubRec);
    const brandRec = await pick(byKey, ["series_logo_" + sKey, "series_" + sKey + "_logo", sKey + "_logo", "group_logo", "logo"]);
    if (brandRec) renderInto(document.getElementById("brandSlot"), brandRec);

    // وسائط السلسلة: المربع الرئيسي والمربع الجانبي
    const heroRec = await pick(byKey, [
      "series_hero_promo_" + sKey,
      "series_title_media_" + sKey,
      "series_" + sKey + "_cover",
      "series_" + sKey + "_promo_ad",
      "series_top_promo_" + sKey,
      "series_promo_mid_" + sKey,
      "promo_" + sKey
    ]);
    if (heroRec) {
      renderInto(document.getElementById("heroSlot"), heroRec);
      renderInto(document.querySelector("[data-slot='series_hero_promo']"), heroRec);
    }

    const hubSlotNum = { tamhidi: 0, naskh: 1, imla: 2, qiraa: 3, qawaid: 4, tabir: 5, balagha: 7 }[sKey];
    const sideKeys = [
      "series_media_" + sKey,
      "series_" + sKey + "_main_media",
      sKey,
      "series_bottom_promo_" + sKey,
      "series_promo_bottom_" + sKey
    ];
    if (hubSlotNum !== undefined) sideKeys.splice(3, 0, "second_hub_slot_" + hubSlotNum);
    const sideRec = (await pick(byKey, sideKeys)) || heroRec;
    if (sideRec) {
      renderInto(document.getElementById("seriesMediaSlot"), sideRec);
      renderInto(document.querySelector("[data-slot='series_media']"), sideRec);
    }

    // نص «شرح عن السلسلة» من بيانات المالك
    try {
      const meta = JSON.parse(localStorage.getItem("yusatirun_series_meta_" + sKey) || "{}");
      const about = document.getElementById("seriesAboutSlot");
      if (about && meta && meta.about) about.textContent = meta.about;
    } catch (_) {}

    // أغلفة الكتب (كل المفاتيح التي تستخدمها صفحات التحكم)
    for (let n = 1; n <= 9; n++) {
      const rec = await pick(byKey, [
        "book_cover_" + sKey + "_" + n,
        "book_front_" + sKey + "_" + n,
        sKey + "_book_" + n + "_cover",
        sKey + "_book_" + n + "_front",
        "series_" + sKey + "_book_" + n + "_cover"
      ]);
      const thumbs = [
        document.getElementById("bookThumb_" + sKey + "_" + n),
        document.getElementById("bookThumb" + n),
        document.querySelector("[data-book-cover='" + n + "']")
      ].filter(Boolean);

      if (rec) thumbs.forEach(el => renderInto(el, rec));
    }
  }

  let coreBound = false;
  function bindSeriesCore() {
    if (!location.pathname.includes("series_view")) return;
    hydrateSeriesView();
    setTimeout(hydrateSeriesView, 500);
    setTimeout(hydrateSeriesView, 1500);
    setTimeout(hydrateSeriesView, 2600);
    if (coreBound) return;
    coreBound = true;
    try {
      if (window.YusatirunMediaStore && typeof window.YusatirunMediaStore.subscribe === "function") {
        window.YusatirunMediaStore.subscribe(function () { hydrateSeriesView(); });
      }
    } catch (_) {}
    window.addEventListener("focus", function () { hydrateSeriesView(); });
  }

  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", bindSeriesCore);
  } else {
    bindSeriesCore();
  }
})();
