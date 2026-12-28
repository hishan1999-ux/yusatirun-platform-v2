/* YUSATIRUN_MEDIA_BRIDGE_V1 — جسر عرض الوسائط الموحّد للصفحة الثانية (وبوابة قراءة لبقية الصفحات)
 *
 * يعمل فوق js/yusatirun_media_store.js (window.YusatirunMediaStore) دون تعديل pages/second_hub.html:
 *  - يرسم الهيدر: شعار الناشر (#hubPublisherLogo)، شعار يسطرون (#hubBrandLogo)، الوسط (#hubCenterTitle).
 *  - يرسم بطاقات الشبكة التسع (.vid-card[data-hub-slot="slot_0..slot_8"]) بالترتيب الصحيح
 *    slot_0..slot_5 للسلاسل الست، slot_6 = extra_video_1، slot_7 = البلاغة، slot_8 = extra_video_2.
 *  - لا يخفي أي بطاقة فارغة (يزيل yus-hidden-empty-tile الذي كانت تضيفه السكربتات القديمة).
 *  - يفضّل الملف المرفوع (IndexedDB/الاحتياط) دائماً على النصوص أو مسارات index.html الثابتة القديمة.
 *  - يعرض الوسائط الإضافية غير الموضوعة في الشبكة (sattour/sattoura/extra_video_3/promo_offer)
 *    في شريط إضافي ديناميكي #yusMediaExtras أسفل الشبكة دون المساس ببنية الصفحة الأصلية.
 *  - يعيد الرسم تلقائياً عند: أي تغيير في المخزن (BroadcastChannel/storage/حدث محلي)، focus،
 *    visibilitychange، pageshow، وأي طفرة DOM تحاول السكربتات القديمة إحداثها (MutationObserver)
 *    مع إعادة رسم مجدولة بعد التحميل لضمان الأسبقية على السكربتات المتأخرة (fetch/IDB).
 *  - يطبّق ألوان وعناوين وروابط yusatirun_second_hub_config كما هي (لا يغيّر الإعدادات).
 */
(function () {
  "use strict";
  if (window.YusatirunMediaBridge) return;

  var STORE = null;
  var renderTimer = null;
  var renderSeq = 0;
  var urlCache = {}; // slotId -> { url, rec }
  var extrasSig = "";
  var booted = false;
  var observer = null;

  function getStore() {
    if (STORE) return STORE;
    STORE = window.YusatirunMediaStore || null;
    return STORE;
  }

  function byId(id) {
    return document.getElementById(id);
  }

  function num(v) {
    var n = Number(v);
    return isFinite(n) && n > 0 ? n : 0;
  }

  function hasMedia(rec) {
    var s = getStore();
    if (s && s.hasMedia) return s.hasMedia(rec);
    return !!(rec && (rec.blob || rec.dataUrl || rec.url));
  }

  function kindOf(rec) {
    var s = getStore();
    if (s && s.kindOf) return s.kindOf(rec);
    return "media";
  }

  function isBlobLike(v) {
    var s = getStore();
    if (s && s.isBlobLike) return s.isBlobLike(v);
    return !!(v && typeof v === "object" && typeof v.size === "number" && typeof v.type === "string");
  }

  function ensureStyle() {
    if (!document.head || byId("yus-media-bridge-style")) return;
    var st = document.createElement("style");
    st.id = "yus-media-bridge-style";
    // إبطال طبقة السكربت القديم (YUS_SECOND_HUB_MEDIA_SYNC_V2) التي كانت تربط البطاقات بمفاتيح خاطئة
    // وإبقاء البطاقات التسع ظاهرة دائماً حتى لو لم يُرفع لها ملف.
    st.textContent =
      "#yus-second-hub-media-layer{display:none !important;}\n" +
      ".videos-grid .vid-card.yus-hidden-empty-tile{display:flex !important;}\n" +
      "#yusMediaExtras{margin-top:-6px;}\n" +
      "#yusMediaExtras .vid-media-wrap video,#yusMediaExtras .vid-media-wrap img{max-width:100%;max-height:112px;border-radius:14px;object-fit:contain;display:block;}\n" +
      "#yusMediaExtras .yus-extra-text{padding:6px 12px;text-align:center;font-weight:800;font-size:clamp(13px,1.8vw,17px);color:#0f172a;line-height:1.5;white-space:pre-wrap;}";
    document.head.appendChild(st);
  }

  function revokeSlotUrl(key) {
    var entry = urlCache[key];
    if (entry && entry.url && entry.url.indexOf("blob:") === 0) {
      try { URL.revokeObjectURL(entry.url); } catch (e) {}
    }
    if (entry) delete urlCache[key];
  }

  function srcFor(key, rec) {
    if (!rec) return "";
    if (isBlobLike(rec.blob)) {
      var cur = urlCache[key];
      if (cur && cur.rec === rec) return cur.url;
      if (cur) {
        // نفس البلوب (نفس المرجع) لكن السجل تغيّر (مثلاً نص جديد) أعِد استخدام الرابط
        if (cur.rec && cur.rec.blob === rec.blob) {
          cur.rec = rec;
          return cur.url;
        }
        revokeSlotUrl(key);
      }
      var url = URL.createObjectURL(rec.blob);
      urlCache[key] = { url: url, rec: rec };
      return url;
    }
    if (typeof rec.dataUrl === "string" && rec.dataUrl) return rec.dataUrl;
    if (typeof rec.url === "string" && rec.url) return rec.url;
    return "";
  }

  function sigOf(rec) {
    if (!rec) return "";
    var k = kindOf(rec);
    var size = 0;
    try { size = (rec.size || (rec.blob && rec.blob.size) || 0); } catch (e) {}
    return [
      k,
      num(rec.rev || rec.updatedAt),
      rec.fileName || "",
      size,
      (typeof rec.text === "string" ? rec.text.length : 0),
      (rec.dataUrl ? rec.dataUrl.length : 0),
      (rec.url ? String(rec.url).length : 0)
    ].join("|");
  }

  function buildMediaEl(key, rec, opts) {
    opts = opts || {};
    var src = srcFor(key, rec);
    if (!src) return null;
    var isVid = kindOf(rec) === "video";
    var fit = opts.fit || "contain";
    var el;
    if (isVid) {
      el = document.createElement("video");
      el.src = src;
      el.autoplay = true;
      el.muted = true;
      el.defaultMuted = true;
      el.loop = true;
      el.playsInline = true;
      el.setAttribute("muted", "");
      el.setAttribute("autoplay", "");
      el.setAttribute("loop", "");
      el.setAttribute("playsinline", "");
      el.setAttribute("preload", "metadata");
      el.controls = false;
      el.removeAttribute("controls");
      el.style.cssText =
        "width:100%;height:100%;max-width:" + (opts.maxWidth || "100%") + ";max-height:" + (opts.maxHeight || "112px") +
        ";object-fit:" + fit + ";display:block;border-radius:" + (opts.radius || "14px") + ";background:#fff;";
    } else {
      el = document.createElement("img");
      el.src = src;
      el.alt = opts.alt || rec.fileName || "";
      el.style.cssText =
        "width:100%;height:100%;max-width:" + (opts.maxWidth || "100%") + ";max-height:" + (opts.maxHeight || "112px") +
        ";object-fit:" + fit + ";display:block;border-radius:" + (opts.radius || "14px") + ";background:#fff;";
    }
    try { if (isVid && typeof el.play === "function") { var p = el.play(); if (p && p.catch) p.catch(function () {}); } } catch (e) {}
    return el;
  }

  function directChildByAttr(el, attr) {
    if (!el) return null;
    for (var i = 0; i < el.children.length; i++) {
      if (el.children[i].hasAttribute(attr)) return el.children[i];
    }
    return null;
  }

  function directChildById(el, id) {
    if (!el) return null;
    for (var i = 0; i < el.children.length; i++) {
      if (el.children[i].id === id) return el.children[i];
    }
    return null;
  }

  // يرسم داخل الهدف فقط إذا تغيّر التوقيع أو أزالته سكربتات أخرى. يعيد true إن حدث تغيير.
  function paint(key, target, sig, buildFn) {
    if (!target) return false;
    var existing = directChildByAttr(target, "data-yus-bridge-content");
    if (existing && target.getAttribute("data-yus-bridge-sig") === sig) return false;
    target.innerHTML = "";
    target.setAttribute("data-yus-bridge-sig", sig);
    var node = buildFn();
    if (node) {
      node.setAttribute("data-yus-bridge-content", "1");
      target.appendChild(node);
    }
    return true;
  }

  function makeTextNode(text, styleCss) {
    var d = document.createElement("div");
    d.textContent = text;
    d.style.cssText = styleCss || "padding:4px 10px;text-align:center;font-weight:800;color:#0f172a;line-height:1.35;";
    return d;
  }

  function applyColors(cfg) {
    if (!cfg) return;
    try {
      if (cfg.principalColor) {
        document.querySelectorAll('[data-open-modal="principal"]').forEach(function (el) {
          el.style.setProperty("background", cfg.principalColor, "important");
          el.style.setProperty("border-color", cfg.principalColor, "important");
        });
      }
      if (cfg.teacherColor) {
        document.querySelectorAll('[data-open-modal="teacher"]').forEach(function (el) {
          el.style.setProperty("background", cfg.teacherColor, "important");
          el.style.setProperty("border-color", cfg.teacherColor, "important");
        });
      }
      if (cfg.subRoleColor) {
        document.querySelectorAll(".role-entry-btn.sub-role").forEach(function (el) {
          el.style.setProperty("background", cfg.subRoleColor, "important");
          el.style.setProperty("border-color", cfg.subRoleColor, "important");
        });
      }
    } catch (e) {}
  }

  function chooseCenterText(slots, cfg) {
    var cfgText = cfg && typeof cfg.centerTitle === "string" ? cfg.centerTitle.trim() : "";
    var cfgTs = num(cfg && cfg._updatedAt);
    var tag = slots && slots.tagline;
    var tagText = tag && typeof tag.text === "string" ? tag.text.trim() : "";
    var tagTs = num(tag && tag.updatedAt);
    if (tagText && (!cfgText || tagTs > cfgTs)) return tagText;
    if (cfgText) return cfgText;
    if (tagText) return tagText;
    return "";
  }

  function renderHeader(slots, cfg) {
    var pubEl = byId("hubPublisherLogo");
    if (pubEl) {
      var pubRec = slots.publisher_logo;
      if (pubRec && hasMedia(pubRec)) {
        paint("publisher_logo", pubEl, "pub|" + sigOf(pubRec), function () {
          return buildMediaEl("publisher_logo", pubRec, { fit: "contain", maxHeight: "60px", alt: "شعار الناشر" });
        });
      } else if (pubEl.getAttribute("data-yus-bridge-sig")) {
        paint("publisher_logo", pubEl, "pub|empty", function () { return makeTextNode("شعار الناشر", "padding:2px 6px;font-weight:900;"); });
      }
    }

    var brandEl = byId("hubBrandLogo");
    if (brandEl) {
      var brandRec = slots.group_logo;
      if (brandRec && hasMedia(brandRec)) {
        paint("group_logo", brandEl, "brand|" + sigOf(brandRec), function () {
          return buildMediaEl("group_logo", brandRec, { fit: "contain", maxHeight: "60px", alt: "شعار يسطرون" });
        });
      } else if (brandEl.getAttribute("data-yus-bridge-sig")) {
        paint("group_logo", brandEl, "brand|empty", function () { return makeTextNode("شعار يسطرون", "padding:2px 6px;font-weight:900;"); });
      }
    }

    var centerEl = byId("hubCenterTitle");
    if (centerEl) {
      // إزالة أي كلاس/طبقات تفرضها السكربتات القديمة (البانر المباشر)
      if (centerEl.classList.contains("yus-center-banner-ready")) centerEl.classList.remove("yus-center-banner-ready");
      ["yus-second-hub-banner-layer", "yus-center-banner-direct"].forEach(function (id) {
        var old = directChildById(centerEl, id);
        if (old && old.parentNode) old.parentNode.removeChild(old);
      });
      var bannerRec = slots.group_ad;
      if (bannerRec && hasMedia(bannerRec)) {
        paint("group_ad", centerEl, "center|" + sigOf(bannerRec), function () {
          return buildMediaEl("group_ad", bannerRec, {
            fit: "contain",
            maxHeight: "58px",
            maxWidth: "100%",
            radius: "10px",
            alt: (bannerRec.text && bannerRec.text.trim()) || "إعلان المجموعة"
          });
        });
      } else {
        var txt = chooseCenterText(slots, cfg);
        if (!txt) txt = "نص أو صورة لشعار مجموعة يسطرون";
        paint("tagline", centerEl, "center|text|" + txt.length + "|" + txt, function () {
          return makeTextNode(txt, "padding:2px 8px;font-weight:900;font-size:clamp(14px,2vw,20px);color:#0f172a;line-height:1.35;");
        });
      }
    }
  }

  function renderCards(slots, cfg) {
    var store = getStore();
    var hubSlots = (store && store.HUB_SLOTS) || {};
    var cards = document.querySelectorAll(".vid-card[data-hub-slot]");
    Array.prototype.forEach.call(cards, function (card) {
      var sid = card.getAttribute("data-hub-slot");
      if (!sid) return;
      if (card.classList.contains("yus-hidden-empty-tile")) card.classList.remove("yus-hidden-empty-tile");
      if (card.style.display === "none") card.style.display = "";
      // إزالة طبقة السكربت القديم الخاطئة إن وُجدت
      Array.prototype.slice.call(card.children).forEach(function (ch) {
        if (ch.id === "yus-second-hub-media-layer") ch.parentNode.removeChild(ch);
      });

      // العنوان والرابط من إعدادات الصفحة الثانية
      var info = cfg && cfg.slots ? cfg.slots[sid] : null;
      if (info) {
        var lbl = card.querySelector(".vid-label");
        if (lbl && typeof info.label === "string" && info.label.trim() && lbl.textContent !== info.label.trim()) {
          lbl.textContent = info.label.trim();
        }
        if (card.tagName === "A" && typeof info.href === "string") {
          var href = info.href.trim();
          if (href) {
            if (card.getAttribute("href") !== href) card.setAttribute("href", href);
          } else if (card.hasAttribute("href")) {
            card.removeAttribute("href");
          }
        }
      }

      var wrap = card.querySelector(".vid-media-wrap");
      if (!wrap) return;
      var defId = hubSlots[sid];
      var rec = defId ? slots[defId] : null;
      if (rec && hasMedia(rec)) {
        paint("card:" + sid, wrap, "card|" + sid + "|" + sigOf(rec), function () {
          return buildMediaEl(defId || sid, rec, { fit: "contain", maxHeight: "112px" });
        });
      } else if (wrap.getAttribute("data-yus-bridge-sig") || wrap.children.length) {
        // لا يوجد ملف مرفوع لهذه الخانة: أفرغ أي محتوى قديم/خاطئ
        wrap.innerHTML = "";
        wrap.removeAttribute("data-yus-bridge-sig");
      }
    });
  }

  function renderExtras(slots) {
    var grid = document.querySelector(".hub-frame .videos-grid");
    if (!grid) return;
    var defs = [
      { id: "sattoura", label: "ستورة" },
      { id: "sattour", label: "سطور" },
      { id: "extra_video_3", label: "فيديو إضافي 3" },
      { id: "promo_offer", label: "الإعلان الترويجي" }
    ];
    var items = [];
    defs.forEach(function (d) {
      var rec = slots[d.id];
      if (!rec) return;
      if (hasMedia(rec)) items.push({ id: d.id, label: d.label, rec: rec, text: "" });
      else if (d.id === "promo_offer" && typeof rec.text === "string" && rec.text.trim()) {
        items.push({ id: d.id, label: d.label, rec: rec, text: rec.text.trim() });
      }
    });
    // نص الإعلان الترويجي بجانب صورته/فيديوه، إن وُجد النص
    var promo = slots.promo_offer;
    if (promo && typeof promo.text === "string" && promo.text.trim() && hasMedia(promo)) {
      for (var i = 0; i < items.length; i++) {
        if (items[i].id === "promo_offer") { items[i].text = promo.text.trim(); break; }
      }
    }

    var strip = byId("yusMediaExtras");
    if (!items.length) {
      extrasSig = "";
      if (strip && strip.parentNode) strip.parentNode.removeChild(strip);
      return;
    }
    var sig = items.map(function (it) { return it.id + ":" + sigOf(it.rec) + ":" + (it.text ? it.text.length + it.text : ""); }).join("||");
    if (!strip) {
      strip = document.createElement("div");
      strip.id = "yusMediaExtras";
      strip.className = "videos-grid";
      strip.setAttribute("dir", "rtl");
      grid.parentNode.insertBefore(strip, grid.nextSibling);
      extrasSig = "";
    }
    if (sig === extrasSig && strip.getAttribute("data-yus-bridge-sig") === sig) return;
    extrasSig = sig;
    strip.setAttribute("data-yus-bridge-sig", sig);
    strip.innerHTML = "";
    items.forEach(function (it) {
      var tile = document.createElement("div");
      tile.className = "vid-card s-extra";
      tile.setAttribute("data-yus-extra", it.id);
      tile.setAttribute("data-yus-bridge-content", "1");
      var wrap = document.createElement("span");
      wrap.className = "vid-media-wrap";
      wrap.setAttribute("data-yus-bridge-content", "1");
      var mediaEl = hasMedia(it.rec) ? buildMediaEl(it.id, it.rec, { fit: "contain", maxHeight: "112px" }) : null;
      if (mediaEl) {
        mediaEl.setAttribute("data-yus-bridge-content", "1");
        wrap.appendChild(mediaEl);
      }
      tile.appendChild(wrap);
      if (it.text) {
        var tx = document.createElement("div");
        tx.className = "yus-extra-text";
        tx.textContent = it.text;
        tx.setAttribute("data-yus-bridge-content", "1");
        tile.appendChild(tx);
      }
      var lbl = document.createElement("span");
      lbl.className = "vid-label";
      lbl.style.cssText = "font-size:13px;color:#64748b;";
      lbl.textContent = it.label;
      tile.appendChild(lbl);
      strip.appendChild(tile);
    });
  }

  function renderAll(reason) {
    var store = getStore();
    if (!store || !document.body) return Promise.resolve(false);
    var seq = ++renderSeq;
    return store.getEffective().then(function (eff) {
      if (seq !== renderSeq) return false; // نتيجة قديمة — تجاهل
      if (!document.body) return false;
      var slots = (eff && eff.slots) || {};
      var cfg = {};
      try { cfg = store.getConfig() || {}; } catch (e) {}
      ensureStyle();
      applyColors(cfg);
      renderHeader(slots, cfg);
      renderCards(slots, cfg);
      renderExtras(slots);
      return true;
    }).catch(function () { return false; });
  }

  function schedule(delay) {
    if (renderTimer) clearTimeout(renderTimer);
    renderTimer = setTimeout(function () {
      renderTimer = null;
      renderAll("scheduled").catch(function () {});
    }, delay == null ? 30 : delay);
  }

  function armObserver() {
    if (observer || typeof MutationObserver !== "function") return;
    var root = document.querySelector(".hub-frame") || document.body;
    if (!root) return;
    observer = new MutationObserver(function () { schedule(40); });
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["class", "style", "href"]
    });
  }

  function init() {
    if (booted) return;
    var store = getStore();
    if (!store) return; // المخزن لم يُحمّل بعد — سيُستدعى init مرة أخرى عند جاهزيته
    booted = true;
    ensureStyle();
    armObserver();
    try {
      store.subscribe(function () { schedule(0); });
    } catch (e) {}
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        armObserver();
        renderAll("domcontentloaded").catch(function () {});
        [120, 450, 1000, 2000, 3500].forEach(function (ms) {
          setTimeout(function () { if (booted) renderAll("delayed").catch(function () {}); }, ms);
        });
      });
    } else {
      renderAll("init").catch(function () {});
      [120, 450, 1000, 2000, 3500].forEach(function (ms) {
        setTimeout(function () { if (booted) renderAll("delayed").catch(function () {}); }, ms);
      });
    }
    window.addEventListener("load", function () { schedule(0); setTimeout(function () { schedule(0); }, 400); });
    window.addEventListener("pageshow", function () { schedule(0); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) schedule(0); });
    window.addEventListener("focus", function () { schedule(0); });
  }

  window.YusatirunMediaBridge = {
    VERSION: "1.0.0",
    refresh: function () { return renderAll("manual"); },
    init: init,
    renderAll: renderAll
  };

  init();
  // في حال حُمّل الجسر قبل المخزن (مثلاً تحميل يدوي بترتيب مختلف)
  if (!booted) {
    window.addEventListener("load", function () { if (!booted) init(); });
    var tries = 0;
    var t = setInterval(function () {
      tries += 1;
      init();
      if (booted || tries > 40) clearInterval(t);
    }, 50);
  }
})();
