/* YUSATIRUN_MEDIA_STORE_V1 — طبقة تخزين وقراءة موحّدة لوسائط الواجهة الرئيسية والصفحة الثانية
 *
 * مبادئ العمل:
 *  - المصدر الأساسي للملفات (صور/فيديوهات) هو IndexedDB: قاعدة YusatirunPlatformV2DB (الإصدار 4)
 *    والمخزن home_ui_slots (keyPath: key) — نفس القاعدة والمفاتيح القديمة حتى لا يتعطل أي كود قائم.
 *  - عند غياب IndexedDB أو فشل الحفظ فيه يتم حفظ احتياطي للملفات الصغيرة/المتوسطة كـ dataUrl في
 *    localStorage تحت المفتاح yusatirun_media_fallback_v1 (مع رفض الملفات الكبيرة برسالة واضحة).
 *  - لكل خانة (slot) مفتاح أساسي واحد canonical + مفاتيح مرآة (mirrors) تُكتب معه لتبقى الصفحات
 *    القديمة (index.html / second_hub.html القديمة) قادرة على قراءة نفس المحتوى، ومفاتيح قديمة
 *    (legacy) تُقرأ فقط عند عدم وجود أحدث منها.
 *  - القراءة الموحّدة تختار أحدث سجل غير فارغ من بين [الأساسي + المرايا + القديمة] حسب updatedAt
 *    (وعند تساوي الوقت يفوز المفتاح الأساسي). هكذا لا يُتجاهل ملف مرفوع حديثاً لصالح مسار قديم.
 *  - كل عملية حفظ/حذف:
 *      1) تكتب في IndexedDB (أو الاحتياط المحلي).
 *      2) تحدّث فهرس الميتاداتا localStorage: yusatirun_media_registry_v1.
 *      3) تطلق حدثاً محلياً (yusatirun:media-changed) ورسالة BroadcastChannel (yusatirun_media_sync_v1)
 *         لتعمل المزامنة الفورية بين التبويبات، كما يستمع المخزن لحدث storage نفسه.
 *  - نقطة ربط سحابية اختيارية ومنظمة: window.YusatirunMediaCloud.register(adapter) أو وجود
 *    window.YusatirunMediaCloudAdapter قبل التحميل. لا توجد أي تبعية سحابية إلزامية ولا يتأثر العمل
 *    المحلي بفشل السحابة إطلاقاً.
 *  - لا يُلمس أي مفتاح دخول/صلاحيات/مالك ولا تُحذف نسخ احتياطية.
 */
(function () {
  "use strict";
  if (window.YusatirunMediaStore) return;

  var VERSION = "1.0.0";
  var DB_NAME = "YusatirunPlatformV2DB";
  var DB_VERSION = 4;
  var STORE_NAME = "home_ui_slots";
  var REGISTRY_KEY = "yusatirun_media_registry_v1";
  var FALLBACK_KEY = "yusatirun_media_fallback_v1";
  var TEXT_BACKUP_KEY = "yusatirun_v2_home_ui_texts";
  var CONFIG_KEY = "yusatirun_second_hub_config";
  var CHANNEL_NAME = "yusatirun_media_sync_v1";
  var EVENT_NAME = "yusatirun:media-changed";
  var FALLBACK_MAX_BYTES = 1.5 * 1024 * 1024;

  var SERIES = [
    { slug: "tamhidi", label: "التمهيدي", hubSlot: "slot_0" },
    { slug: "naskh", label: "النسخ", hubSlot: "slot_1" },
    { slug: "imla", label: "الإملاء", hubSlot: "slot_2" },
    { slug: "qiraa", label: "القراءة", hubSlot: "slot_3" },
    { slug: "qawaid", label: "القواعد", hubSlot: "slot_4" },
    { slug: "tabir", label: "التعبير", hubSlot: "slot_5" },
    { slug: "balagha", label: "البلاغة", hubSlot: "slot_7" }
  ];

  /* ------------------------------------------------------------------ *
   *  تعريف الخانات الموحّدة
   *  primary: المفتاح الأساسي الذي يُكتب ويُقرأ أولاً
   *  mirrors: مفاتيح تُكتب مع الأساسي (للتوافق مع القراء القدامى)
   *  legacy: مفاتيح قديمة تُقرأ فقط (لا تُكتب)
   * ------------------------------------------------------------------ */
  var SLOT_DEFS = [];

  function addDef(def) {
    def.id = def.id || def.primary;
    def.mirrors = def.mirrors || [];
    def.legacy = def.legacy || [];
    def.kind = def.kind || "media";
    SLOT_DEFS.push(def);
    return def;
  }

  addDef({
    id: "publisher_logo",
    primary: "publisher_logo",
    mirrors: ["second_hub_publisher_logo", "home_publisher_logo"],
    legacy: ["logo", "pub_logo", "publisher_logo_img"],
    kind: "media",
    label: "شعار الناشر"
  });

  addDef({
    id: "group_logo",
    primary: "group_logo",
    mirrors: ["second_hub_brand_logo", "home_brand_logo", "yusatirun_logo"],
    legacy: ["brand_logo", "logo"],
    kind: "media",
    label: "شعار مجموعة يسطرون"
  });

  addDef({
    id: "group_ad",
    primary: "group_ad",
    mirrors: ["second_hub_center_img", "group_banner", "promo_group"],
    legacy: ["banner"],
    kind: "media",
    label: "إعلان / شعار الوسط"
  });

  addDef({
    id: "tagline",
    primary: "tagline",
    mirrors: ["subtitle"],
    legacy: [],
    kind: "text",
    label: "النص الأوسط"
  });

  addDef({
    id: "sattour",
    primary: "sattour",
    mirrors: ["satour"],
    legacy: [],
    kind: "media",
    label: "فيديو سطور"
  });

  addDef({
    id: "sattoura",
    primary: "sattoura",
    mirrors: ["satoura"],
    legacy: [],
    kind: "media",
    label: "فيديو ستورة"
  });

  addDef({
    id: "promo_offer",
    primary: "promo_offer",
    mirrors: ["promo"],
    legacy: [],
    kind: "both",
    label: "الإعلان الترويجي"
  });

  addDef({
    id: "extra_video_1",
    primary: "extra_video_1",
    mirrors: ["hub_promo_right", "second_hub_slot_6"],
    legacy: [],
    kind: "media",
    hubSlot: "slot_6",
    label: "فيديو إضافي 1"
  });

  addDef({
    id: "extra_video_2",
    primary: "extra_video_2",
    mirrors: ["hub_promo_left", "second_hub_slot_8"],
    legacy: [],
    kind: "media",
    hubSlot: "slot_8",
    label: "فيديو إضافي 2"
  });

  addDef({
    id: "extra_video_3",
    primary: "extra_video_3",
    mirrors: [],
    legacy: [],
    kind: "media",
    label: "فيديو إضافي 3"
  });

  SERIES.forEach(function (s) {
    var num = s.hubSlot.replace("slot_", "");
    addDef({
      id: s.slug,
      primary: s.slug,
      mirrors: [
        "second_hub_slot_" + num,
        "series_" + s.slug + "_main_media",
        "series_media_" + s.slug
      ],
      legacy: [
        "series_hero_promo_" + s.slug,
        "series_" + s.slug + "_cover",
        "series_cover_" + s.slug,
        "series_" + s.slug
      ],
      kind: "media",
      hubSlot: s.hubSlot,
      keepLegacyOnRemove: true,
      label: s.label
    });
  });

  function addAliases() {
    SLOT_DEFS.forEach(function (def) {
      DEF_BY_ID[def.id] = def;
      DEF_BY_PRIMARY[def.primary] = def;
      if (def.hubSlot) {
        DEF_BY_ID[def.hubSlot] = def;
        DEF_BY_HUB[def.hubSlot] = def;
      }
    });
  }

  var DEF_BY_ID = {};
  var DEF_BY_PRIMARY = {};
  var DEF_BY_HUB = {};
  addAliases();

  function resolveDef(name) {
    var n = String(name == null ? "" : name);
    if (DEF_BY_ID[n]) return DEF_BY_ID[n];
    if (DEF_BY_PRIMARY[n]) return DEF_BY_PRIMARY[n];
    return { id: n, primary: n, mirrors: [], legacy: [], kind: "media", label: n };
  }

  /* ------------------------------------------------------------------ *
   *  أدوات مساعدة
   * ------------------------------------------------------------------ */
  function safeParse(raw, fallback) {
    try {
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }

  function isNonEmptyString(v) {
    return typeof v === "string" && v.trim().length > 0;
  }

  function isBlobLike(v) {
    return !!(v && typeof v === "object" && typeof v.size === "number" && typeof v.slice === "function" && typeof v.type === "string");
  }

  function hasMedia(rec) {
    return !!(rec && (isBlobLike(rec.blob) || isNonEmptyString(rec.dataUrl) || isNonEmptyString(rec.url)));
  }

  function hasText(rec) {
    return !!(rec && typeof rec.text === "string" && rec.text.trim().length > 0);
  }

  var VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogv|3gp)(\?|#|$)/i;

  function kindOf(rec) {
    if (!rec) return "unknown";
    var mime = String(rec.fileType || rec.mime || (rec.blob && rec.blob.type) || "").toLowerCase();
    var dataUrl = String(rec.dataUrl || rec.url || "").toLowerCase();
    var name = String(rec.fileName || "").toLowerCase();
    if (mime.indexOf("video/") === 0) return "video";
    if (dataUrl.indexOf("data:video/") === 0) return "video";
    if (VIDEO_EXT_RE.test(name)) return "video";
    if (mime.indexOf("image/") === 0) return "image";
    if (dataUrl.indexOf("data:image/") === 0) return "image";
    if (/\.(png|jpe?g|gif|webp|svg|bmp|avif)(\?|#|$)/i.test(name)) return "image";
    if (hasMedia(rec)) return "file";
    if (hasText(rec)) return "text";
    return "unknown";
  }

  function mimeOf(rec) {
    if (!rec) return "";
    var mime = String(rec.fileType || rec.mime || (rec.blob && rec.blob.type) || "").toLowerCase();
    if (mime) return mime;
    var dataUrl = String(rec.dataUrl || rec.url || "");
    var m = /^data:([^;,]+)/i.exec(dataUrl);
    if (m) return m[1].toLowerCase();
    var k = kindOf(rec);
    if (k === "video") return "video/mp4";
    if (k === "image") return "image/png";
    return "";
  }

  function isVideoRec(rec) {
    return kindOf(rec) === "video";
  }

  function uniqueList(list) {
    var out = [];
    var seen = {};
    (list || []).forEach(function (k) {
      if (k == null) return;
      var s = String(k);
      if (!s || seen[s]) return;
      seen[s] = true;
      out.push(s);
    });
    return out;
  }

  function candidateKeys(def) {
    return uniqueList([def.primary].concat(def.mirrors || [], def.legacy || []));
  }

  function recUsable(rec, def) {
    if (!rec || typeof rec !== "object") return false;
    if (def.kind === "media") return hasMedia(rec);
    if (def.kind === "text") return hasText(rec);
    return hasMedia(rec) || hasText(rec);
  }

  function num(v) {
    var n = Number(v);
    return isFinite(n) && n > 0 ? n : 0;
  }

  function pickFromList(map, keys, def) {
    var best = null;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var rec = map[k];
      if (!recUsable(rec, def)) continue;
      var ts = num(rec.updatedAt);
      if (!best || ts > best.score) {
        best = { key: k, rec: rec, score: ts, index: i };
      }
    }
    return best;
  }

  // أولوية القراءة: (الأساسي + المرايا) الأحدث زمنياً، وإن لم يوجد شيء منها يُقرأ من المفاتيح القديمة
  function pickFromMap(map, def) {
    var best = pickFromList(map, uniqueList([def.primary].concat(def.mirrors || [])), def);
    if (best) return best;
    return pickFromList(map, uniqueList(def.legacy || []), def);
  }

  /* ------------------------------------------------------------------ *
   *  IndexedDB
   * ------------------------------------------------------------------ */
  function openDB() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB غير متاح"));
        return;
      }
      var req;
      try {
        req = window.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (e) {
        reject(e);
        return;
      }
      req.onupgradeneeded = function (ev) {
        try {
          var db = ev.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: "key" });
          }
        } catch (e) {}
      };
      req.onsuccess = function (ev) {
        resolve(ev.target.result);
      };
      req.onerror = function (ev) {
        reject((ev && ev.target && ev.target.error) || new Error("فشل فتح قاعدة البيانات"));
      };
      req.onblocked = function () {
        reject(new Error("قاعدة البيانات مشغولة في تبويب آخر"));
      };
    });
  }

  function closeDB(db) {
    try { if (db && typeof db.close === "function") db.close(); } catch (e) {}
  }

  function idbGetAll() {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        try {
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            closeDB(db);
            resolve([]);
            return;
          }
          var tx = db.transaction(STORE_NAME, "readonly");
          var req = tx.objectStore(STORE_NAME).getAll();
          req.onsuccess = function () {
            closeDB(db);
            resolve(req.result || []);
          };
          req.onerror = function () {
            closeDB(db);
            reject(req.error || new Error("فشل قراءة قاعدة البيانات"));
          };
          tx.onerror = function () {
            closeDB(db);
            reject(tx.error || new Error("فشل معاملة القراءة"));
          };
          tx.onabort = function () {
            closeDB(db);
            reject(tx.error || new Error("تم إلغاء القراءة"));
          };
        } catch (e) {
          closeDB(db);
          reject(e);
        }
      });
    });
  }

  function idbPutMany(records) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        try {
          var tx = db.transaction(STORE_NAME, "readwrite");
          var store = tx.objectStore(STORE_NAME);
          records.forEach(function (rec) {
            try { store.put(rec); } catch (e) { /* tx.onerror سيلتقط الخطأ */ }
          });
          tx.oncomplete = function () { closeDB(db); resolve(); };
          tx.onerror = function () { closeDB(db); reject(tx.error || new Error("فشل حفظ البيانات")); };
          tx.onabort = function () { closeDB(db); reject(tx.error || new Error("تم إلغاء حفظ البيانات")); };
        } catch (e) {
          closeDB(db);
          reject(e);
        }
      });
    });
  }

  function idbDeleteMany(keys) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        try {
          var tx = db.transaction(STORE_NAME, "readwrite");
          var store = tx.objectStore(STORE_NAME);
          keys.forEach(function (k) {
            try { store.delete(k); } catch (e) {}
          });
          tx.oncomplete = function () { closeDB(db); resolve(); };
          tx.onerror = function () { closeDB(db); reject(tx.error || new Error("فشل حذف البيانات")); };
          tx.onabort = function () { closeDB(db); reject(tx.error || new Error("تم إلغاء حذف البيانات")); };
        } catch (e) {
          closeDB(db);
          reject(e);
        }
      });
    });
  }

  /* ------------------------------------------------------------------ *
   *  التخزين الاحتياطي في localStorage (للملفات الصغيرة فقط)
   * ------------------------------------------------------------------ */
  function readFallback() {
    var obj = safeParse(readLocal(FALLBACK_KEY), {});
    return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
  }

  function writeFallback(map) {
    try {
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(map || {}));
      return true;
    } catch (e) {
      return false;
    }
  }

  function readLocal(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  function writeLocal(key, val) {
    try { localStorage.setItem(key, val); return true; } catch (e) { return false; }
  }

  function fileToDataUrl(file) {
    return new Promise(function (resolve, reject) {
      try {
        var Reader = window.FileReader || (typeof FileReader !== "undefined" ? FileReader : null);
        if (!Reader) {
          reject(new Error("FileReader غير متاح"));
          return;
        }
        var fr = new Reader();
        fr.onload = function () { resolve(String(fr.result || "")); };
        fr.onerror = function () { reject(fr.error || new Error("فشل قراءة الملف")); };
        fr.readAsDataURL(file);
      } catch (e) {
        reject(e);
      }
    });
  }

  function loadRawMap() {
    var map = {};
    var fb = readFallback();
    Object.keys(fb).forEach(function (k) {
      if (fb[k] && typeof fb[k] === "object") map[k] = fb[k];
    });
    return idbGetAll().then(function (rows) {
      rows.forEach(function (r) {
        if (r && r.key != null) map[String(r.key)] = r;
      });
      return { map: map, idb: true };
    }).catch(function () {
      return { map: map, idb: false };
    });
  }

  /* ------------------------------------------------------------------ *
   *  نصوص الواجهة الرئيسية (توافق قديم)
   * ------------------------------------------------------------------ */
  function getTextBackup() {
    var obj = safeParse(readLocal(TEXT_BACKUP_KEY), {});
    return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
  }

  function updateTextBackup(def, rec) {
    var name = def && (def.primary || def.id);
    if (name !== "tagline" && name !== "promo_offer") return;
    var map = getTextBackup();
    var t = rec && typeof rec.text === "string" ? rec.text.trim() : "";
    if (t) map[name] = t;
    else delete map[name];
    writeLocal(TEXT_BACKUP_KEY, JSON.stringify(map));
  }

  function getConfig() {
    var obj = safeParse(readLocal(CONFIG_KEY), {});
    return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
  }

  /* ------------------------------------------------------------------ *
   *  الفهرس (الميتاداتا) + أحداث المزامنة
   * ------------------------------------------------------------------ */
  function readRegistry() {
    var obj = safeParse(readLocal(REGISTRY_KEY), null);
    if (!obj || typeof obj !== "object") obj = { version: 1, slots: {} };
    if (!obj.slots || typeof obj.slots !== "object") obj.slots = {};
    return obj;
  }

  function writeRegistry(reg) {
    try {
      reg = reg || {};
      reg.version = 1;
      writeLocal(REGISTRY_KEY, JSON.stringify(reg));
    } catch (e) {}
  }

  var lastTs = 0;
  function nextTimestamp() {
    var now = Date.now();
    lastTs = now > lastTs ? now : lastTs + 1;
    return lastTs;
  }

  function updateRegistrySet(def, rec, meta) {
    var reg = readRegistry();
    var hasM = hasMedia(rec);
    var hasT = hasText(rec);
    reg.slots[def.id] = {
      slot: def.id,
      primary: def.primary,
      mirrors: (def.mirrors || []).slice(),
      updatedAt: rec.updatedAt || 0,
      rev: rec.rev || rec.updatedAt || 0,
      fileName: rec.fileName || "",
      fileType: rec.fileType || "",
      kind: kindOf(rec),
      size: rec.size || 0,
      hasMedia: hasM,
      hasText: hasT,
      textLength: typeof rec.text === "string" ? rec.text.length : 0,
      savedTo: (meta && meta.savedTo) || "idb",
      source: (meta && meta.source) || rec.source || ""
    };
    reg.rev = rec.rev || rec.updatedAt || 0;
    reg.updatedAt = reg.rev;
    reg.lastSlot = def.id;
    reg.source = (meta && meta.source) || rec.source || "";
    reg.keys = Object.keys(reg.slots).length;
    writeRegistry(reg);
  }

  function updateRegistryRemove(def, meta) {
    var reg = readRegistry();
    if (reg.slots && reg.slots[def.id]) delete reg.slots[def.id];
    reg.rev = nextTimestamp();
    reg.updatedAt = reg.rev;
    reg.lastSlot = def.id;
    reg.removedSlot = def.id;
    reg.source = (meta && meta.source) || "";
    reg.keys = Object.keys(reg.slots || {}).length;
    writeRegistry(reg);
  }

  function emitLocal(detail) {
    try {
      if (typeof window.CustomEvent === "function") {
        window.dispatchEvent(new window.CustomEvent(EVENT_NAME, { detail: detail || {} }));
      } else {
        var ev = document.createEvent("CustomEvent");
        ev.initCustomEvent(EVENT_NAME, false, false, detail || {});
        window.dispatchEvent(ev);
      }
    } catch (e) {
      try { window.dispatchEvent(new window.Event(EVENT_NAME)); } catch (e2) {}
    }
  }

  var channel = null;
  try {
    if (typeof window.BroadcastChannel === "function") {
      channel = new window.BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = function (ev) {
        var data = (ev && ev.data) || {};
        emitLocal(Object.assign({ remote: true, type: "media-changed" }, data));
      };
    }
  } catch (e) {
    channel = null;
  }

  function broadcast(detail) {
    try {
      if (channel) {
        channel.postMessage(Object.assign({ type: "media-changed", at: Date.now() }, detail || {}));
      }
    } catch (e) {}
  }

  function notifyChange(detail) {
    var d = Object.assign({ type: "refresh", source: "manual" }, detail || {});
    emitLocal(d);
    broadcast(d);
  }

  /* ------------------------------------------------------------------ *
   *  السحابة (اختيارية بالكامل — نقطة ربط واضحة ولا تكسر العمل المحلي)
   * ------------------------------------------------------------------ */
  var cloudAdapter = null;

  function registerCloudAdapter(adapter) {
    if (!adapter || typeof adapter !== "object") return false;
    if (typeof adapter.upload !== "function" && typeof adapter.push !== "function" && typeof adapter.remove !== "function") {
      return false;
    }
    cloudAdapter = adapter;
    return true;
  }

  function unregisterCloudAdapter() {
    cloudAdapter = null;
  }

  function cloudStatus() {
    return {
      configured: !!cloudAdapter,
      name: cloudAdapter ? String(cloudAdapter.name || "custom") : null,
      localAlwaysPrimary: true
    };
  }

  function cloudPush(action, payload) {
    if (!cloudAdapter) return;
    try {
      var fn = cloudAdapter[action];
      if (typeof fn !== "function" && action === "upload" && typeof cloudAdapter.push === "function") {
        fn = cloudAdapter.push;
      }
      if (typeof fn !== "function") return;
      var result = fn.call(cloudAdapter, payload);
      if (result && typeof result.catch === "function") {
        result.catch(function (err) {
          try { console.warn("[YusatirunMediaStore] تعذرت مزامنة السحابة (العمل المحلي مستمر):", err && err.message ? err.message : err); } catch (e) {}
        });
      }
    } catch (err) {
      try { console.warn("[YusatirunMediaStore] خطأ في محول السحابة (تم تجاهله):", err && err.message ? err.message : err); } catch (e) {}
    }
  }

  /* ------------------------------------------------------------------ *
   *  القراءة الموحّدة
   * ------------------------------------------------------------------ */
  function effectiveFromMap(map, backup) {
    var slots = {};
    var keys = {};
    SLOT_DEFS.forEach(function (def) {
      var chosen = pickFromMap(map, def);
      var rec = chosen ? chosen.rec : null;
      var key = chosen ? chosen.key : null;
      var backupText = backup && typeof backup[def.primary] === "string" ? backup[def.primary].trim() : "";
      if (backupText) {
        if (!rec) {
          rec = { key: def.primary, text: backupText, updatedAt: 0, synthetic: true };
          key = "text:" + def.primary;
        } else if (!hasText(rec) && (def.kind === "text" || def.kind === "both")) {
          rec = Object.assign({}, rec, { text: backupText });
        }
      }
      if (rec) {
        slots[def.id] = rec;
        keys[def.id] = key;
      }
    });
    return { slots: slots, keys: keys, raw: map };
  }

  function getEffective() {
    return loadRawMap().then(function (res) {
      return effectiveFromMap(res.map, getTextBackup());
    });
  }

  function getSlotRecord(name) {
    var def = resolveDef(name);
    return loadRawMap().then(function (res) {
      var eff = effectiveFromMap(res.map, getTextBackup());
      return eff.slots[def.id] || null;
    });
  }

  // اختيار أحدث سجل من قائمة مفاتيح محددة (تُستخدم لصفحات السلاسل والكتب: شعار السلسلة، غلاف الكتاب، ...)
  function pickByKeys(keys) {
    var list = uniqueList(keys || []);
    if (!list.length) return Promise.resolve(null);
    return loadRawMap().then(function (res) {
      // نسمح بالنصوص أيضاً لأن بعض الخانات قد تحمل نصاً/رابطاً
      var eff = effectiveFromMap(res.map, getTextBackup());
      var best = null;
      for (var i = 0; i < list.length; i++) {
        var k = list[i];
        var rec = eff.slots[k];
        if (!rec) {
          var raw = res.map[k];
          if (raw && (hasMedia(raw) || hasText(raw))) rec = raw;
        }
        if (!rec || (!hasMedia(rec) && !hasText(rec))) continue;
        var ts = num(rec.updatedAt);
        if (!best || ts > best.score) best = { key: k, rec: rec, score: ts, index: i };
      }
      if (!best) best = pickFromList(res.map, list, { kind: "any" });
      return best ? best.rec : null;
    });
  }

  /* ------------------------------------------------------------------ *
   *  الكتابة
   * ------------------------------------------------------------------ */
  function cleanRecord(rec) {
    var out = {};
    ["blob", "dataUrl", "url", "fileName", "fileType", "text", "size", "kind"].forEach(function (k) {
      if (rec[k] !== undefined) out[k] = rec[k];
    });
    if (out.text == null) out.text = "";
    if (out.fileName == null) out.fileName = "";
    if (out.fileType == null) out.fileType = "";
    return out;
  }

  function saveRecord(def, rawRec, opts) {
    opts = opts || {};
    var now = nextTimestamp();
    var base = cleanRecord(rawRec);
    base.updatedAt = now;
    base.rev = now;
    base.source = opts.source || "unknown";
    base.slot = def.id;
    base.kind = kindOf(base);
    if (!base.size && isBlobLike(base.blob)) base.size = base.blob.size || 0;

    var keys = uniqueList([def.primary].concat(def.mirrors || []));
    var savedRecord = null;
    var savedTo = "idb";

    var fallbackPayload = null;
    try {
      var records = keys.map(function (k) {
        var r = Object.assign({}, base, { key: k });
        return r;
      });
      savedRecord = records[0];
      return idbPutMany(records).then(function () {
        savedTo = "idb";
        return finishSave(def, savedRecord, rawRec, opts, savedTo, keys);
      }).catch(function (idbErr) {
        return saveToFallback(def, base, idbErr).then(function (fbRec) {
          savedTo = "localStorage";
          return finishSave(def, fbRec, rawRec, opts, savedTo, keys);
        });
      });
    } catch (e) {
      return Promise.reject(e);
    }
  }

  function saveToFallback(def, base, idbErr) {
    var rec = Object.assign({}, base, { key: def.primary });
    if (isBlobLike(rec.blob)) {
      if (rec.blob.size > FALLBACK_MAX_BYTES) {
        return Promise.reject(new Error("تعذر حفظ الملف في IndexedDB، وحجم الملف أكبر من الحد المسموح للتخزين الاحتياطي (" + Math.round(FALLBACK_MAX_BYTES / 1024) + " كيلوبايت). حاول مرة أخرى أو استخدم ملفاً أصغر."));
      }
      return fileToDataUrl(rec.blob).then(function (dataUrl) {
        if (dataUrl.length > FALLBACK_MAX_BYTES * 1.6) {
          throw new Error("حجم الملف بعد الترميز يتجاوز مساحة التخزين الاحتياطي المتاحة.");
        }
        delete rec.blob;
        rec.dataUrl = dataUrl;
        return storeFallbackRecord(def, rec);
      });
    }
    if (rec.dataUrl && rec.dataUrl.length > FALLBACK_MAX_BYTES * 1.6) {
      return Promise.reject(new Error("حجم الملف يتجاوز مساحة التخزين الاحتياطي المتاحة."));
    }
    return Promise.resolve(storeFallbackRecord(def, rec));
  }

  function storeFallbackRecord(def, rec) {
    var fb = readFallback();
    rec.fallback = true;
    fb[def.primary] = rec;
    if (!writeFallback(fb)) {
      throw new Error("تعذر حفظ الملف: مساحة التخزين المحلية ممتلئة أو محظورة.");
    }
    return rec;
  }

  function finishSave(def, savedRecord, rawRec, opts, savedTo, keys) {
    updateTextBackup(def, rawRec);
    updateRegistrySet(def, savedRecord, { savedTo: savedTo, source: opts.source || "unknown" });
    var detail = {
      type: "media-changed",
      action: "save",
      slot: def.id,
      primary: def.primary,
      keys: keys,
      savedTo: savedTo,
      fileName: savedRecord.fileName || "",
      fileType: savedRecord.fileType || "",
      kind: savedRecord.kind || kindOf(savedRecord),
      source: opts.source || "unknown",
      rev: savedRecord.rev || savedRecord.updatedAt || 0
    };
    emitLocal(detail);
    broadcast(detail);
    cloudPush("upload", {
      slot: def.id,
      key: def.primary,
      keys: keys,
      blob: rawRec && rawRec.blob ? rawRec.blob : null,
      fileName: savedRecord.fileName || "",
      fileType: savedRecord.fileType || "",
      text: savedRecord.text || "",
      record: cleanRecord(rawRec),
      source: opts.source || "unknown"
    });
    return savedRecord;
  }

  function putFile(name, file, opts) {
    opts = opts || {};
    if (!isBlobLike(file)) {
      return Promise.reject(new Error("لم يتم اختيار ملف صالح."));
    }
    var def = resolveDef(name);
    return getSlotRecord(def.id).catch(function () { return null; }).then(function (existing) {
      var rec = {
        key: def.primary,
        blob: file,
        dataUrl: "",
        url: "",
        fileName: opts.fileName || file.name || "",
        fileType: opts.fileType || file.type || "",
        text: opts.text !== undefined ? String(opts.text) : (existing && typeof existing.text === "string" ? existing.text : ""),
        size: file.size || 0
      };
      rec.kind = kindOf(rec);
      return saveRecord(def, rec, { source: opts.source || "unknown" });
    });
  }

  function putText(name, text, opts) {
    opts = opts || {};
    var def = resolveDef(name);
    var val = text == null ? "" : String(text);
    return getSlotRecord(def.id).catch(function () { return null; }).then(function (existing) {
      if (!existing && !val.trim()) {
        updateTextBackup(def, { text: "" });
        return null;
      }
      var rec = existing ? Object.assign({}, existing) : { key: def.primary };
      // نتخلص من الحقول المساعدة القادمة من الفهرس النصي
      delete rec.synthetic;
      rec.key = def.primary;
      rec.text = val;
      if (!rec.fileName) rec.fileName = "";
      if (!rec.fileType) rec.fileType = "";
      if (rec.blob === undefined && rec.dataUrl === undefined && rec.url === undefined) rec.blob = null;
      rec.kind = kindOf(rec);
      return saveRecord(def, rec, { source: opts.source || "unknown" });
    });
  }

  function remove(name, opts) {
    opts = opts || {};
    var def = resolveDef(name);
    var keys = uniqueList(
      [def.primary].concat(def.mirrors || [], def.keepLegacyOnRemove ? [] : (def.legacy || []))
    );
    var fb = readFallback();
    var fbChanged = false;
    keys.forEach(function (k) {
      if (fb[k]) {
        delete fb[k];
        fbChanged = true;
      }
    });
    if (fbChanged) writeFallback(fb);

    var p;
    try {
      p = idbDeleteMany(keys).catch(function () { return null; });
    } catch (e) {
      p = Promise.resolve();
    }
    return p.then(function () {
      updateTextBackup(def, { text: "" });
      updateRegistryRemove(def, { source: opts.source || "unknown" });
      var detail = {
        type: "media-changed",
        action: "remove",
        slot: def.id,
        primary: def.primary,
        keys: keys,
        source: opts.source || "unknown"
      };
      emitLocal(detail);
      broadcast(detail);
      cloudPush("remove", { slot: def.id, key: def.primary, keys: keys, source: opts.source || "unknown" });
      return true;
    });
  }

  function saveConfig(cfg, opts) {
    opts = opts || {};
    var value = Object.assign({}, cfg && typeof cfg === "object" ? cfg : {});
    value._updatedAt = Date.now();
    value._source = opts.source || "unknown";
    writeLocal(CONFIG_KEY, JSON.stringify(value));
    var detail = {
      type: "config-changed",
      slot: "__config__",
      source: opts.source || "unknown"
    };
    emitLocal(detail);
    broadcast(detail);
    return value;
  }

  /* ------------------------------------------------------------------ *
   *  الاشتراك في التغييرات
   * ------------------------------------------------------------------ */
  function subscribe(listener) {
    if (typeof listener !== "function") return function () {};
    function handler(ev) {
      try { listener((ev && ev.detail) || {}); } catch (e) {
        try { console.warn("[YusatirunMediaStore] خطأ في مستمع التغييرات:", e && e.message ? e.message : e); } catch (_) {}
      }
    }
    window.addEventListener(EVENT_NAME, handler);
    return function () { window.removeEventListener(EVENT_NAME, handler); };
  }

  window.addEventListener("storage", function (ev) {
    if (!ev || !ev.key) return;
    if (ev.key === REGISTRY_KEY || ev.key === FALLBACK_KEY || ev.key === CONFIG_KEY || ev.key === TEXT_BACKUP_KEY) {
      emitLocal({ type: "storage", key: ev.key, remote: true });
    }
  });

  window.addEventListener("focus", function () {
    emitLocal({ type: "refresh", reason: "focus", remote: true });
  });

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) emitLocal({ type: "refresh", reason: "visible", remote: true });
  });

  /* ------------------------------------------------------------------ *
   *  تصدير الواجهة
   * ------------------------------------------------------------------ */
  var SLOTS = {};
  SLOT_DEFS.forEach(function (d) { SLOTS[d.id] = d; });
  var HUB_SLOTS = {};
  Object.keys(DEF_BY_HUB).forEach(function (k) { HUB_SLOTS[k] = DEF_BY_HUB[k].id; });

  var store = {
    VERSION: VERSION,
    DB_NAME: DB_NAME,
    DB_VERSION: DB_VERSION,
    STORE_NAME: STORE_NAME,
    REGISTRY_KEY: REGISTRY_KEY,
    FALLBACK_KEY: FALLBACK_KEY,
    TEXT_BACKUP_KEY: TEXT_BACKUP_KEY,
    CONFIG_KEY: CONFIG_KEY,
    CHANNEL_NAME: CHANNEL_NAME,
    EVENT_NAME: EVENT_NAME,
    FALLBACK_MAX_BYTES: FALLBACK_MAX_BYTES,
    SLOTS: SLOTS,
    SLOT_DEFS: SLOT_DEFS,
    HUB_SLOTS: HUB_SLOTS,
    resolveDef: resolveDef,
    hasMedia: hasMedia,
    hasText: hasText,
    isBlobLike: isBlobLike,
    kindOf: kindOf,
    mimeOf: mimeOf,
    isVideoRec: isVideoRec,
    candidateKeys: candidateKeys,
    pickFromMap: pickFromMap,
    getEffective: getEffective,
    getSlotRecord: getSlotRecord,
    pickByKeys: pickByKeys,
    getRawMap: loadRawMap,
    putFile: putFile,
    putText: putText,
    remove: remove,
    saveConfig: saveConfig,
    getConfig: getConfig,
    getTextBackup: getTextBackup,
    subscribe: subscribe,
    notifyChange: notifyChange,
    registerCloudAdapter: registerCloudAdapter,
    unregisterCloudAdapter: unregisterCloudAdapter,
    cloudStatus: cloudStatus
  };

  window.YusatirunMediaStore = store;

  window.YusatirunMediaCloud = {
    register: function (adapter) { return registerCloudAdapter(adapter); },
    unregister: unregisterCloudAdapter,
    status: cloudStatus,
    get adapter() { return cloudAdapter; }
  };

  // محول سحابي اختياري يُعرَّف قبل تحميل هذا الملف (مثال: Supabase) — لا يُستدعى إطلاقاً إن لم يوجد
  try {
    if (window.YusatirunMediaCloudAdapter) {
      registerCloudAdapter(window.YusatirunMediaCloudAdapter);
    }
  } catch (e) {}
})();
