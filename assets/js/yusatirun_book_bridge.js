/* YUSATIRUN_BOOK_BRIDGE_V1 — ربط موحّد بين الداشبورد وصفحة الكتاب وصفحة الدرس */
(function () {
  if (window.__yusBookBridgeV1) return;
  window.__yusBookBridgeV1 = true;

  const DB_NAME = "YusatirunPlatformV2DB";
  const DB_VER = 4;
  const STORE = "home_ui_slots";
  const MAX_LESSONS = 30;

  function openDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("no indexedDB"));
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "key" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function readAllSlots() {
    try {
      const db = await openDB();
      return await new Promise((resolve) => {
        let settled = false;
        const finish = (ok, rows) => {
          if (settled) return;
          settled = true;
          resolve({ ok, rows: rows || [] });
        };
        try {
          const tx = db.transaction(STORE, "readonly");
          const req = tx.objectStore(STORE).getAll();
          req.onsuccess = () => finish(true, req.result || []);
          req.onerror = () => finish(false, []);
          tx.onerror = () => finish(false, []);
          tx.onabort = () => finish(false, []);
        } catch (_) {
          finish(false, []);
        }
      });
    } catch (_) {
      return { ok: false, rows: [] };
    }
  }

  async function getAllSlots() {
    return (await readAllSlots()).rows;
  }

  // قراءة مفتاح/مفاتيح محددة كلٌّ في معاملة مستقلة: أي سجل قديم تالف لا يُسقط بقية الكتاب
  async function getSlotsSafe(keys) {
    const out = {};
    let db;
    try {
      db = await openDB();
    } catch (_) {
      return out;
    }
    const CHUNK = 15;
    const getOne = (key) => new Promise((resolve) => {
      let settled = false;
      const finish = (v) => {
        if (settled) return;
        settled = true;
        resolve(v || null);
      };
      try {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).get(key);
        req.onsuccess = () => finish(req.result || null);
        req.onerror = () => finish(null);
        tx.onerror = () => finish(null);
        tx.onabort = () => finish(null);
      } catch (_) {
        finish(null);
      }
    });
    for (let i = 0; i < keys.length; i += CHUNK) {
      const chunk = keys.slice(i, i + CHUNK);
      const recs = await Promise.all(chunk.map(getOne));
      chunk.forEach((k, idx) => { if (recs[idx]) out[k] = recs[idx]; });
    }
    return out;
  }

  function putSlot(key, payload) {
    return new Promise((resolve) => {
      if (!window.indexedDB) return resolve();
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "key" });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(Object.assign({ key, updatedAt: Date.now() }, payload));
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      };
      req.onerror = () => resolve();
    });
  }

  function isBlob(v) {
    return typeof Blob !== "undefined" && v instanceof Blob;
  }

  function recHasContent(rec) {
    return !!(rec && (isBlob(rec.blob) || rec.dataUrl || rec.url || String(rec.text || rec.value || "").trim()));
  }

  function pick(map, keys) {
    for (const k of keys) {
      const rec = map[k];
      if (recHasContent(rec)) return rec;
    }
    return null;
  }

  function isVideoRec(rec) {
    if (!rec) return false;
    const mime = String(rec.fileType || rec.type || (rec.blob && rec.blob.type) || "").toLowerCase();
    const name = String(rec.fileName || "").toLowerCase();
    const url = String(rec.dataUrl || rec.url || "").toLowerCase();
    return mime.indexOf("video/") === 0 || /\.(mp4|webm|mov|m4v|gif)(\?|$)/.test(name) || url.indexOf("data:video/") === 0;
  }

  function renderMedia(el, rec, keepFrameless) {
    if (!el || !rec) return false;
    if (isBlob(rec.blob) || rec.dataUrl || rec.url) {
      const url = isBlob(rec.blob) ? URL.createObjectURL(rec.blob) : (rec.dataUrl || rec.url);
      el.innerHTML = "";
      if (isVideoRec(rec)) {
        const v = document.createElement("video");
        v.src = url;
        v.controls = false;
        v.removeAttribute("controls");
        v.autoplay = true;
        v.muted = true;
        v.defaultMuted = true;
        v.loop = true;
        v.playsInline = true;
        v.setAttribute("muted", "");
        v.setAttribute("autoplay", "");
        v.setAttribute("loop", "");
        v.setAttribute("playsinline", "");
        v.setAttribute("disablepictureinpicture", "");
        v.style.cssText = keepFrameless
          ? "width:100%;height:auto;max-height:420px;object-fit:contain;display:block;"
          : "width:100%;height:100%;object-fit:cover;display:block;";
        if (v.play) { const pr = v.play(); if (pr && pr.catch) pr.catch(() => {}); }
        el.appendChild(v);
      } else {
        const img = document.createElement("img");
        img.src = url;
        img.alt = rec.fileName || "";
        img.style.cssText = keepFrameless
          ? "width:100%;height:auto;max-height:420px;object-fit:contain;display:block;"
          : "width:100%;height:100%;object-fit:cover;display:block;";
        el.appendChild(img);
      }
      return true;
    }
    const text = String(rec.text || rec.value || "").trim();
    if (text) {
      el.textContent = text;
      return true;
    }
    return false;
  }

  function aliases(s, b) {
    const sKey = String(s || "tamhidi").toLowerCase();
    const bNum = String(b || "1");
    return {
      pubLogo: ["second_hub_publisher_logo", "publisher_logo", "pub_logo", "logo"],
      seriesLogo: ["series_logo_" + sKey, sKey + "_logo", "group_logo", "yusatirun_logo"],
      front: [
        "book_" + sKey + "_" + bNum + "_front",
        "book_front_" + sKey + "_" + bNum,
        "front_cover_" + sKey + "_" + bNum,
        sKey + "_book_" + bNum + "_front",
        "series_" + sKey + "_book_" + bNum + "_front_cover",
        "book_cover_" + sKey + "_" + bNum,
        "series_" + sKey + "_book_" + bNum + "_cover",
        sKey + "_book_" + bNum + "_cover"
      ],
      back: [
        "book_" + sKey + "_" + bNum + "_back",
        "book_back_" + sKey + "_" + bNum,
        "back_cover_" + sKey + "_" + bNum,
        sKey + "_book_" + bNum + "_back",
        "series_" + sKey + "_book_" + bNum + "_back_cover"
      ],
      bookVideo: [
        "book_" + sKey + "_" + bNum + "_media",
        "book_video_" + sKey + "_" + bNum,
        sKey + "_book_" + bNum + "_video",
        "series_book_video_" + sKey + "_" + bNum,
        "book_" + sKey + "_" + bNum + "_ad"
      ],
      bookTitle: ["book_" + sKey + "_" + bNum + "_title"],
      bookAd: ["book_" + sKey + "_" + bNum + "_ad", "book_promo_video_" + sKey + "_" + bNum],
      lessonImage: (n) => [
        "lesson_image_" + sKey + "_" + bNum + "_" + n,
        "lesson_img_" + sKey + "_" + bNum + "_" + n,
        "lesson_" + sKey + "_" + bNum + "_" + n + "_img"
      ],
      lessonText: (n) => [
        "lesson_text_img_" + sKey + "_" + bNum + "_" + n,
        "lesson_text_image_" + sKey + "_" + bNum + "_" + n,
        "lesson_text_" + sKey + "_" + bNum + "_" + n,
        "lesson_text_" + sKey + "_" + bNum + "_" + n + "_img"
      ],
      lessonQuestions: (n) => [
        "lesson_q_img_" + sKey + "_" + bNum + "_" + n,
        "lesson_question_img_" + sKey + "_" + bNum + "_" + n,
        "lesson_questions_" + sKey + "_" + bNum + "_" + n,
        "lesson_questions_img_" + sKey + "_" + bNum + "_" + n
      ],
      lessonVideo: (n) => [
        "lesson_video_" + sKey + "_" + bNum + "_" + n,
        "lesson_" + sKey + "_" + bNum + "_" + n + "_video",
        "lesson_promo_" + sKey + "_" + bNum + "_" + n
      ]
    };
  }

  function fallbackKeys(s, b) {
    const keys = ["book_lessons_bundle_" + s + "_b" + b];
    for (let n = 1; n <= MAX_LESSONS; n++) {
      keys.push("lesson_image_" + s + "_" + b + "_" + n);
      keys.push("lesson_img_" + s + "_" + b + "_" + n);
      keys.push("lesson_text_img_" + s + "_" + b + "_" + n);
      keys.push("lesson_text_image_" + s + "_" + b + "_" + n);
      keys.push("lesson_q_img_" + s + "_" + b + "_" + n);
      keys.push("lesson_video_" + s + "_" + b + "_" + n);
    }
    return keys;
  }

  function normalizeQuestions(list) {
    if (!Array.isArray(list)) return [];
    return list.slice(0, 20).map((q) => {
      if (typeof q === "string") return { text: q.trim(), options: [], correctIndex: 0 };
      if (!q || typeof q !== "object") return null;
      const options = Array.isArray(q.options) ? q.options.slice(0, 4).map((o) => String(o == null ? "" : o)) : [];
      let cIdx = 0;
      if (Number.isFinite(Number(q.correctIndex))) cIdx = Number(q.correctIndex);
      else if (Number.isFinite(Number(q.correct))) cIdx = Math.max(0, Number(q.correct) - 1);
      cIdx = Math.max(0, Math.min(options.length ? options.length - 1 : 0, Math.trunc(cIdx) || 0));
      return {
        text: String(q.text || q.q || q.question || "").trim(),
        options,
        correctIndex: cIdx
      };
    }).filter((q) => q && q.text);
  }

  function collectQuestions(part) {
    const fromQuestions = normalizeQuestions(part.questions);
    const fromQuiz = normalizeQuestions(part.quiz);
    const qHasOpts = fromQuestions.some((q) => q.options.length > 0);
    const zHasOpts = fromQuiz.some((q) => q.options.length > 0);
    if (qHasOpts) return fromQuestions;
    if (zHasOpts) return fromQuiz;
    return fromQuestions.length ? fromQuestions : fromQuiz;
  }

  function asRec(value, name, type) {
    if (!value) return null;
    if (isBlob(value)) {
      return { blob: value, fileName: name || value.name || "", fileType: type || value.type || "" };
    }
    if (typeof value === "object" && recHasContent(value)) return value;
    return null;
  }

  function recOf(part, recField, blobField, nameField, typeField) {
    if (part[recField]) {
      const r = asRec(part[recField]);
      if (r) return r;
    }
    if (part[blobField]) return asRec(part[blobField], part[nameField], part[typeField]);
    return null;
  }

  function setRec(target, recKey, blobKey, rec) {
    if (!rec || target[recKey]) return false;
    target[recKey] = rec;
    if (isBlob(rec.blob) && !target[blobKey]) target[blobKey] = rec.blob;
    return true;
  }

  function mergeLesson(target, part) {
    if (!part || typeof part !== "object") return;

    setRec(target, "imageRec", "imageBlob",
      recOf(part, "imageRec", "imageBlob", "imageName", "imageType")
      || (part.imageUrl ? asRec({ dataUrl: part.imageUrl }) : null)
      || asRec(part.image));
    setRec(target, "textRec", "textImageBlob",
      recOf(part, "textRec", "textImageBlob", "textImageName", "textImageType")
      || (part.textImageUrl ? asRec({ dataUrl: part.textImageUrl }) : null)
      || asRec(part.textImage));
    setRec(target, "questionRec", "questionImageBlob",
      recOf(part, "questionRec", "questionImageBlob", "questionImageName", "questionImageType")
      || (part.questionImageUrl ? asRec({ dataUrl: part.questionImageUrl }) : null)
      || asRec(part.questionImage));
    setRec(target, "videoRec", "videoBlob",
      recOf(part, "videoRec", "videoBlob", "videoName", "videoType")
      || (part.videoUrl ? asRec({ dataUrl: part.videoUrl }) : null)
      || asRec(part.video));

    if (typeof part.text === "string" && part.text.trim() && !target.text) target.text = part.text.trim();
    if (target.title === "الدرس " + target.number) {
      const t = String(part.title || part.lessonTitle || "").trim();
      if (t) target.title = t;
    }
    const qs = collectQuestions(part);
    if (qs.length && !target.questions.length) target.questions = qs;
    const plainQs = (Array.isArray(part.questions) ? part.questions : []).map((q) => {
      if (typeof q === "string") return q.trim();
      if (q && typeof q === "object" && !(Array.isArray(q.options) && q.options.length)) {
        return String(q.text || q.q || q.question || "").trim();
      }
      return "";
    }).filter(Boolean).slice(0, 20);
    if (plainQs.length && !target.questionTexts.length) target.questionTexts = plainQs;
  }

  function makeLesson(n) {
    return {
      number: n,
      title: "الدرس " + n,
      text: "",
      questions: [],
      questionTexts: [],
      imageRec: null,
      textRec: null,
      questionRec: null,
      videoRec: null,
      imageBlob: null,
      textImageBlob: null,
      questionImageBlob: null,
      videoBlob: null
    };
  }

  function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  async function load(sKey, bookNum) {
    const s = String(sKey || "tamhidi").toLowerCase();
    const b = String(bookNum || "1");
    const all = await readAllSlots();
    const map = {};
    all.rows.forEach((r) => { if (r && r.key) map[String(r.key)] = r; });
    const a = aliases(s, b);
    // إن فشلت قراءة كل السجلات (مثلاً لوجود سجل قديم تالف)، نقرأ مفاتيح هذا الكتاب فقط
    // حتى تظهر الدروس المحفوظة فعلياً في book_lessons.html و lesson_view.html.
    if (!all.ok) {
      const extra = await getSlotsSafe(fallbackKeys(s, b));
      Object.keys(extra).forEach((k) => { map[k] = extra[k]; });
    }

    const out = {
      map,
      aliases: a,
      pubLogo: pick(map, a.pubLogo),
      seriesLogo: pick(map, a.seriesLogo),
      frontCover: pick(map, a.front),
      backCover: pick(map, a.back),
      bookVideo: pick(map, a.bookVideo),
      bookTitle: pick(map, a.bookTitle),
      bookAd: pick(map, a.bookAd),
      lessons: []
    };

    // نُنشئ الدروس الثلاثين دائماً (1–30) ثم نملؤها من كل المصادر دون حذف أي محتوى محفوظ
    const byNum = {};
    for (let n = 1; n <= MAX_LESSONS; n++) byNum[n] = makeLesson(n);
    function getOrCreate(n) {
      const num = Math.min(Math.max(parseInt(n, 10) || 1, 1), MAX_LESSONS);
      return byNum[num];
    }

    // ١) الحزمة الموحّدة التي يحفظها «تحميل دروس الكتاب» في الداشبورد
    const bundle = map["book_lessons_bundle_" + s + "_b" + b];
    if (bundle && Array.isArray(bundle.lessons)) {
      bundle.lessons.slice(0, MAX_LESSONS).forEach((item, idx) => {
        if (!item) return;
        mergeLesson(getOrCreate(item.number || (idx + 1)), item);
      });
    }

    // ٢) بيانات لوحة التحكم القديمة في localStorage
    const lsLists = [
      "yusatirun_lessons_" + s + "_" + b,
      "yusatirun_lessons_" + s + "_b" + b
    ];
    lsLists.forEach((lsKey) => {
      try {
        const lsList = JSON.parse(localStorage.getItem(lsKey) || "[]");
        if (!Array.isArray(lsList)) return;
        lsList.slice(0, MAX_LESSONS).forEach((item, idx) => {
          if (!item) return;
          const t = getOrCreate(item.number || (idx + 1));
          if (item.title) mergeLesson(t, { title: item.title });
          mergeLesson(t, item);
        });
      } catch (_) {}
    });
    for (let n = 1; n <= MAX_LESSONS; n++) {
      try {
        const raw = localStorage.getItem("yusatirun_lesson_data_" + s + "_" + b + "_" + n);
        if (raw) mergeLesson(byNum[n], JSON.parse(raw) || {});
      } catch (_) {}
    }

    // ٣) أي مفاتيح دروس محفوظة مباشرة في IndexedDB (حتى ٣٠ درساً)
    const directRe = new RegExp("^(?:lesson_text_img_|lesson_text_image_|lesson_text_|lesson_q_img_|lesson_question_img_|lesson_questions_|lesson_image_|lesson_img_|lesson_video_|lesson_promo_|book_lesson_|lesson_)"
      + escapeRegExp(s) + "_" + escapeRegExp(b) + "_(\\d{1,2})(?:_|$)");
    Object.keys(map).forEach((k) => {
      const m = k.match(directRe);
      if (!m) return;
      const n = parseInt(m[1], 10);
      if (n < 1 || n > MAX_LESSONS) return;
      const rec = map[k];
      if (!rec) return;
      const t = byNum[n];
      if (rec.lessonTitle && t.title === "الدرس " + t.number) {
        t.title = String(rec.lessonTitle).trim() || t.title;
      }
      const mediaRec = asRec(rec);
      if (!mediaRec) return;
      if (k.indexOf("lesson_text") === 0) setRec(t, "textRec", "textImageBlob", mediaRec);
      else if (k.indexOf("lesson_q") === 0 || k.indexOf("lesson_question") === 0) setRec(t, "questionRec", "questionImageBlob", mediaRec);
      else if (k.indexOf("lesson_video") === 0 || k.indexOf("lesson_promo") === 0) setRec(t, "videoRec", "videoBlob", mediaRec);
      else setRec(t, "imageRec", "imageBlob", mediaRec);
    });

    // تغطية الخانات المفقودة من المفاتيح البديلة + إخراج الدروس الثلاثين كاملة
    for (let n = 1; n <= MAX_LESSONS; n++) {
      const t = byNum[n];
      if (!t.imageRec) { const r = pick(map, a.lessonImage(n)); if (r) setRec(t, "imageRec", "imageBlob", r); }
      if (!t.textRec) { const r = pick(map, a.lessonText(n)); if (r) setRec(t, "textRec", "textImageBlob", r); }
      if (!t.questionRec) { const r = pick(map, a.lessonQuestions(n)); if (r) setRec(t, "questionRec", "questionImageBlob", r); }
      if (!t.videoRec) { const r = pick(map, a.lessonVideo(n)); if (r) setRec(t, "videoRec", "videoBlob", r); }
      out.lessons.push(t);
    }

    return out;
  }

  window.YusatirunBookBridge = { openDB, getAllSlots, putSlot, pick, isVideoRec, renderMedia, aliases, load };
})();
