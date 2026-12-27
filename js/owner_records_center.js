/*!
 * مركز السجلات والبطاقات — لوحة المالك (التحكم بالزوار وأولياء الأمور والطلاب)
 * ملف مستقل ومعزول النطاق. لا يعدل أي مفتاح قديم في localStorage:
 *   - يقرأ المفاتيح القديمة قراءةً آمنة فقط.
 *   - يحفظ الحالات والملاحظات الداخلية والربط اليدوي في مفتاحه الخاص:
 *     yusatirun_owner_records_center_v1
 */
(function (global) {
  "use strict";

  if (global.YusatirunOwnerRecordsCenter) return;

  var doc = global.document;

  var KEYS = Object.freeze({
    schools: "yusatirun_schools_system_v1",
    visitorsLog: "yusatirun_visitors_log",
    visitorV1: "yusatirun_visitor_log_v1",
    ledger: "yusatirun_platform_activity_ledger_v1",
    parentsLog: "yusatirun_parents_log",
    suggestions: "yusatirun_suggestions_log",
    schoolMsg: "yusatirun_school_messages",
    publisherMsg: "yusatirun_publisher_messages",
    messagesV1: "yusatirun_messages_v1",
    topInbox: "yusatirun_top_inbox_boards_v1",
    extra: "yusatirun_records_extra_v1",
    state: "yusatirun_owner_records_center_v1"
  });

  var STATUS_BY_KIND = Object.freeze({
    visitor: ["جديد", "تمت المتابعة", "مغلق"],
    parent: ["جديد", "تمت المتابعة", "مغلق"],
    suggestion: ["جديد", "قيد المراجعة", "مغلق"],
    schoolMsg: ["جديدة", "مقروءة", "تم الرد", "مغلقة"],
    publisherMsg: ["جديدة", "قيد المراجعة", "تم الرد", "مغلقة"]
  });

  var TAB_DEFS = [
    { id: "visitors", label: "سجلات الزوار", kind: "visitor" },
    { id: "parents", label: "سجلات أولياء الأمور", kind: "parent" },
    { id: "suggestions", label: "سجلات الاقتراحات", kind: "suggestion" },
    { id: "schoolMsgs", label: "رسائل المدارس", kind: "schoolMsg" },
    { id: "publisherMsgs", label: "رسائل الناشر", kind: "publisherMsg" },
    { id: "cards", label: "بطاقات سريعة", kind: "card" }
  ];

  var CARD_TYPES = {
    SC: { label: "مدرسة", cls: "sc" },
    PR: { label: "مدير مدرسة", cls: "pr" },
    TC: { label: "أستاذ", cls: "tc" },
    ST: { label: "طالب", cls: "st" }
  };

  /* ------------------------------------------------------------------ */
  /* أدوات مساعدة عامة                                                    */
  /* ------------------------------------------------------------------ */

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function norm(v) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim();
  }

  function normKey(v) {
    return norm(v).replace(/^مدرسة\s+/, "").toLowerCase();
  }

  function hashStr(str) {
    var s = String(str == null ? "" : str);
    var h = 5381;
    for (var i = 0; i < s.length; i++) {
      h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    }
    return (h >>> 0).toString(36);
  }

  function truncate(s, n) {
    var t = norm(s);
    if (!t) return "";
    return t.length > n ? t.slice(0, Math.max(1, n - 1)) + "…" : t;
  }

  function pad2(n) { return n < 10 ? "0" + n : String(n); }

  function toArabicDigits(str) {
    return String(str == null ? "" : str)
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); });
  }

  function toTs(v) {
    if (v == null || v === "") return 0;
    if (typeof v === "number") {
      if (!isFinite(v) || v <= 0) return 0;
      if (v > 1e11) return v;
      if (v > 1e9) return v * 1000;
      return 0;
    }
    var s = String(v).trim();
    if (/^\d{10,}$/.test(s)) {
      var n = Number(s);
      if (!isFinite(n)) return 0;
      return n > 1e11 ? n : n * 1000;
    }
    var p = Date.parse(s);
    if (isFinite(p)) return p;
    // تواريخ محلية مثل: ٢٧‏/١٢‏/٢٠٢٦، ٠٧:٢٣ ص
    var west = toArabicDigits(s).replace(/[\u200e\u200f\u202a-\u202e]/g, "").trim();
    var m = west.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})(?:[،,]?\s*(\d{1,2}):(\d{2})(?:\s*(ص|م))?)?/);
    if (m) {
      var hh = m[4] ? Number(m[4]) : 0;
      var mm = m[5] ? Number(m[5]) : 0;
      if (m[6] === "م" && hh < 12) hh += 12;
      if (m[6] === "ص" && hh === 12) hh = 0;
      var dt = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), hh, mm, 0, 0);
      var tv = dt.getTime();
      if (isFinite(tv)) return tv;
    }
    return 0;
  }

  function fmtTs(ts) {
    if (!ts) return "";
    try {
      return new Date(ts).toLocaleString("ar-SA-u-ca-gregory", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch (e) {
      try { return new Date(ts).toISOString().slice(0, 16).replace("T", " "); } catch (_) { return ""; }
    }
  }

  function dateKeyOf(ts) {
    if (!ts) return "";
    try {
      var d = new Date(ts);
      return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    } catch (e) { return ""; }
  }

  function readJson(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      if (raw == null || raw === "") return fallback;
      var parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (e) {
      return fallback;
    }
  }

  function asArray(v) {
    if (Array.isArray(v)) return v;
    if (v && typeof v === "object") {
      // بعض المفاتيح قد تحفظ كائنًا يحتوي مصفوفة فرعية
      var known = ["items", "list", "records", "data", "messages", "suggestions"];
      for (var i = 0; i < known.length; i++) {
        if (Array.isArray(v[known[i]])) return v[known[i]];
      }
    }
    return [];
  }

  function firstNonEmpty() {
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (v != null && String(v).trim() !== "") return v;
    }
    return "";
  }

  /* ------------------------------------------------------------------ */
  /* الرموز والبطاقات (SC_ / PR_ / TC_ / ST_)                             */
  /* ------------------------------------------------------------------ */

  function codeFor(prefix, id, fallback) {
    var raw = norm(id).replace(/^(?:sch|tch|std)[_-]/i, "");
    raw = raw.replace(/[^A-Za-z0-9_-]/g, "");
    if (!raw) raw = "x" + hashStr(norm(id) + "|" + normKey(fallback || ""));
    return prefix + "_" + raw.slice(0, 36);
  }

  function extractCodes(text) {
    var out = [];
    var re = /\b(?:SC|PR|TC|ST)_[A-Za-z0-9_-]+/g;
    var m;
    var src = String(text || "");
    while ((m = re.exec(src))) {
      if (out.indexOf(m[0]) === -1) out.push(m[0]);
      if (out.length >= 8) break;
    }
    return out;
  }

  function buildIndex(store) {
    var byId = { school: Object.create(null), teacher: Object.create(null), student: Object.create(null) };
    var byName = { school: Object.create(null), teacher: Object.create(null), student: Object.create(null) };
    var schools = [];
    var teachers = [];
    var students = [];
    var principals = [];

    asArray(store.schools).forEach(function (s, i) {
      if (!s || typeof s !== "object") return;
      var name = norm(firstNonEmpty(s.schoolName, s.name)) || ("مدرسة " + (i + 1));
      var id = norm(firstNonEmpty(s.id, s.schoolId));
      var existingCode = norm(s.code);
      var code = /^SC_/i.test(existingCode) ? existingCode.toUpperCase() : codeFor("SC", id, name);
      var item = {
        kind: "SC",
        code: code,
        id: id,
        name: name,
        nameKey: normKey(name),
        city: norm(firstNonEmpty(s.schoolCity, s.city)),
        address: norm(firstNonEmpty(s.schoolAddress, s.address)),
        phone: norm(firstNonEmpty(s.schoolPhone, s.phone)),
        principalName: norm(firstNonEmpty(s.principalName, s.managerName)),
        principalPhone: norm(firstNonEmpty(s.principalPhone, s.managerPhone)),
        principalUsername: norm(firstNonEmpty(s.principalUsername, s.managerUsername))
      };
      schools.push(item);
      if (id && !byId.school[id]) byId.school[id] = item;
      if (item.nameKey && !byName.school[item.nameKey]) byName.school[item.nameKey] = item;
    });

    asArray(store.teachers).forEach(function (t, i) {
      if (!t || typeof t !== "object") return;
      var name = norm(firstNonEmpty(t.name, t.teacherName)) || ("أستاذ " + (i + 1));
      var id = norm(t.id);
      var code = codeFor("TC", id, name);
      var rawSchoolId = norm(firstNonEmpty(t.schoolId, t.schoolName));
      var school = (rawSchoolId && byId.school[rawSchoolId]) || byName.school[normKey(t.schoolName)] || null;
      var item = {
        kind: "TC",
        code: code,
        id: id,
        name: name,
        nameKey: normKey(name),
        schoolCode: school ? school.code : "",
        schoolName: school ? school.name : norm(t.schoolName),
        schoolId: school ? school.id : rawSchoolId,
        subject: norm(t.subject),
        phone: norm(firstNonEmpty(t.phone, t.mobile)),
        username: norm(firstNonEmpty(t.username, t.phone)),
        address: norm(t.address)
      };
      teachers.push(item);
      if (id && !byId.teacher[id]) byId.teacher[id] = item;
      if (item.nameKey && !byName.teacher[item.nameKey]) byName.teacher[item.nameKey] = item;
    });

    asArray(store.students).forEach(function (s, i) {
      if (!s || typeof s !== "object") return;
      var name = norm(firstNonEmpty(s.name, s.studentName)) || ("طالب " + (i + 1));
      var id = norm(s.id);
      var code = codeFor("ST", id, name);
      var school = byId.school[norm(s.schoolId)] || null;
      var teacher = byId.teacher[norm(s.teacherId)] || null;
      var item = {
        kind: "ST",
        code: code,
        id: id,
        name: name,
        nameKey: normKey(name),
        grade: norm(s.grade),
        notes: norm(s.notes),
        username: norm(firstNonEmpty(s.username, s.name)),
        schoolCode: school ? school.code : "",
        schoolName: school ? school.name : norm(s.schoolName),
        schoolId: school ? school.id : norm(s.schoolId),
        teacherCode: teacher ? teacher.code : "",
        teacherName: teacher ? teacher.name : norm(s.teacherName)
      };
      students.push(item);
      if (id && !byId.student[id]) byId.student[id] = item;
      if (item.nameKey && !byName.student[item.nameKey]) byName.student[item.nameKey] = item;
    });

    schools.forEach(function (s) {
      if (!s.principalName && !s.principalUsername) return;
      principals.push({
        kind: "PR",
        code: codeFor("PR", s.id, s.name),
        id: "pr_" + (s.id || hashStr(s.nameKey)),
        name: s.principalName || ("مدير " + s.name),
        nameKey: normKey(s.principalName || ""),
        schoolCode: s.code,
        schoolName: s.name,
        schoolId: s.id,
        username: s.principalUsername,
        phone: s.principalPhone
      });
    });

    return {
      schools: schools,
      teachers: teachers,
      students: students,
      principals: principals,
      byId: byId,
      byName: byName
    };
  }

  function matchSchool(index, info) {
    info = info || {};
    var id = norm(firstNonEmpty(info.schoolId, info.school_id));
    if (id && index.byId.school[id]) return index.byId.school[id];
    var rawName = norm(firstNonEmpty(info.schoolName, info.school));
    var key = normKey(rawName);
    if (!key) return null;
    if (index.byName.school[key]) return index.byName.school[key];
    var hits = index.schools.filter(function (s) {
      return s.nameKey && (s.nameKey.indexOf(key) !== -1 || key.indexOf(s.nameKey) !== -1);
    });
    return hits.length === 1 ? hits[0] : null;
  }

  function resolveContext(opts, index) {
    opts = opts || {};
    var mode = opts.mode === "principal" ? "principal" : "owner";
    var schoolId = norm(firstNonEmpty(opts.schoolId, opts.school_id));
    var schoolName = norm(opts.schoolName);
    var schoolCode = "";
    if (mode === "principal") {
      var school = matchSchool(index, { schoolId: schoolId, schoolName: schoolName });
      if (school) {
        schoolId = schoolId || school.id;
        schoolName = school.name;
        schoolCode = school.code;
      } else if (schoolId) {
        schoolCode = codeFor("SC", schoolId, schoolName);
      }
    }
    return { mode: mode, schoolId: schoolId, schoolName: schoolName, schoolCode: schoolCode };
  }

  function makeId(prefix, parts) {
    return prefix + "_" + hashStr(parts.join("|"));
  }

  function setRecordDate(rec) {
    rec.dateLabel = rec.ts ? fmtTs(rec.ts) : (rec.dateText || "—");
    rec.dateKey = dateKeyOf(rec.ts);
  }

  function addCode(rec, code) {
    if (!code) return;
    if (!rec.codes) rec.codes = [];
    if (rec.codes.indexOf(code) === -1) rec.codes.push(code);
  }

  function attachNameCodes(rec, index) {
    var key = rec.nameKey || normKey(rec.name);
    if (!key) return;
    var st = index.byName.student[key];
    if (st) { addCode(rec, st.code); if (!rec.schoolCode && st.schoolCode) { rec.schoolCode = st.schoolCode; rec.schoolName = rec.schoolName || st.schoolName; } }
    var tc = index.byName.teacher[key];
    if (tc) addCode(rec, tc.code);
    for (var i = 0; i < index.principals.length; i++) {
      var p = index.principals[i];
      if (p.nameKey && p.nameKey === key) { addCode(rec, p.code); break; }
    }
  }

  /* ------------------------------------------------------------------ */
  /* حالة المركز الخاصة (مفتاح جديد مستقل)                                 */
  /* ------------------------------------------------------------------ */

  function readState() {
    var raw = readJson(KEYS.state, {});
    var items = raw && typeof raw.items === "object" && raw.items ? raw.items : {};
    var links = raw && typeof raw.links === "object" && raw.links ? raw.links : {};
    return { version: 1, items: items, links: links };
  }

  function writeState(st) {
    try {
      global.localStorage.setItem(KEYS.state, JSON.stringify({
        version: 1,
        items: st.items || {},
        links: st.links || {}
      }));
      return true;
    } catch (e) {
      return false;
    }
  }

  function itemMeta(state, id) {
    var m = state && state.items ? state.items[id] : null;
    return m && typeof m === "object" ? m : {};
  }

  function statusOptionsFor(kind) {
    return STATUS_BY_KIND[kind] || ["جديد"];
  }

  function statusOf(item, state) {
    var opts = statusOptionsFor(item.kind);
    var meta = itemMeta(state, item.id);
    var raw = norm(meta.status || item.status || "");
    return opts.indexOf(raw) !== -1 ? raw : opts[0];
  }

  function isUnread(item, state) {
    if (!item || item.demo || item.kind === "card") return false;
    var meta = itemMeta(state, item.id);
    if (meta.readAt) return false;
    var opts = statusOptionsFor(item.kind);
    if (item.status && statusOf(item, state) !== opts[0]) return false;
    return statusOf(item, state) === opts[0];
  }

  function patchItemMeta(id, patch) {
    var st = readState();
    var prev = st.items[id] && typeof st.items[id] === "object" ? st.items[id] : {};
    var next = {};
    Object.keys(prev).forEach(function (k) { next[k] = prev[k]; });
    Object.keys(patch || {}).forEach(function (k) { next[k] = patch[k]; });
    next.updatedAt = Date.now();
    st.items[id] = next;
    writeState(st);
    return st;
  }

  function setLinks(parentId, ids) {
    var st = readState();
    if (ids && ids.length) st.links[parentId] = ids;
    else delete st.links[parentId];
    writeState(st);
    return st;
  }

  /* ------------------------------------------------------------------ */
  /* بناء السجلات من المفاتيح القديمة (قراءة فقط)                          */
  /* ------------------------------------------------------------------ */

  function readStore() {
    var raw = readJson(KEYS.schools, null);
    var data = raw && typeof raw === "object" ? raw : {};
    return {
      schools: asArray(data.schools),
      teachers: asArray(data.teachers),
      students: asArray(data.students),
      marks: asArray(data.marks),
      absences: asArray(data.absences),
      rewards: asArray(data.rewards)
    };
  }

  function inferActivity(text) {
    var t = norm(text);
    if (/اقتراح/.test(t)) return "اقتراح";
    if (/الناشر/.test(t)) return "رسالة للناشر";
    if (/المدرسة/.test(t)) return "رسالة للمدرسة";
    if (/دخول/.test(t)) return "دخول";
    return "نشاط زائر";
  }

  function isGenericActivity(a) {
    return !a || /^(زائر|زيارة|دخول|نشاط زائر|دخول زائر|—)$/.test(norm(a));
  }

  function isLoginVisitorRec(r) {
    return /^(زائر|دخول|زيارة)$/.test(norm(r.activity)) || /^دخول\b/.test(norm(r.message));
  }

  function buildVisitors(index) {
    var out = [];

    function add(raw) {
      var name = norm(raw.name) || "زائر";
      var rec = {
        id: raw.id,
        tab: "visitors",
        kind: "visitor",
        typeLabel: "زائر",
        name: name,
        nameKey: normKey(name),
        ts: toTs(raw.ts) || 0,
        dateText: norm(raw.dateText),
        activity: norm(raw.activity) || "زيارة",
        message: norm(raw.message) || "—",
        page: norm(raw.page) || "—",
        device: norm(raw.device) || "غير متوفر",
        schoolName: norm(raw.schoolName),
        schoolId: norm(raw.schoolId),
        schoolCode: "",
        codes: [],
        demo: false
      };
      if (!rec.ts && rec.dateText) rec.ts = toTs(rec.dateText);
      setRecordDate(rec);
      var school = matchSchool(index, { schoolId: rec.schoolId, schoolName: rec.schoolName });
      if (school) {
        rec.schoolCode = school.code;
        rec.schoolName = school.name;
        if (!rec.schoolId) rec.schoolId = school.id;
        addCode(rec, school.code);
      }
      attachNameCodes(rec, index);
      extractCodes(rec.message).forEach(function (c) { addCode(rec, c); });

      var dup = null;
      for (var i = 0; i < out.length; i++) {
        var x = out[i];
        if (x.nameKey === rec.nameKey && x.ts && rec.ts && Math.abs(x.ts - rec.ts) <= 2000 &&
          (x.activity === rec.activity || x.message === rec.message || isLoginVisitorRec(x) || isLoginVisitorRec(rec))) {
          dup = x;
          break;
        }
      }
      if (dup) {
        if (isGenericActivity(dup.activity) && !isGenericActivity(rec.activity)) dup.activity = rec.activity;
        if ((!dup.message || dup.message === "—" || /^دخول\s/.test(dup.message)) && rec.message && rec.message !== "—" && !/^دخول\s/.test(rec.message)) dup.message = rec.message;
        if ((!dup.page || dup.page === "—") && rec.page && rec.page !== "—") dup.page = rec.page;
        if ((!dup.device || dup.device === "غير متوفر") && rec.device && rec.device !== "غير متوفر") dup.device = rec.device;
        if (!dup.schoolCode && rec.schoolCode) { dup.schoolCode = rec.schoolCode; dup.schoolName = rec.schoolName; }
        rec.codes.forEach(function (c) { addCode(dup, c); });
        return;
      }
      out.push(rec);
    }

    // 1) سجل الزوار العام: { name, visitorName, roleLabel, enteredAt, ts }
    asArray(readJson(KEYS.visitorsLog, [])).forEach(function (e) {
      if (!e || typeof e !== "object") return;
      var label = norm(firstNonEmpty(e.roleLabel, e.role, "زائر"));
      if (/ولي\s*أمر/.test(label)) return; // يُعرض في تبويب أولياء الأمور
      var ts = toTs(e.ts) || toTs(e.enteredAt);
      var msg = norm(firstNonEmpty(e.message, e.details, "دخول " + label));
      add({
        id: "vis_" + (ts || hashStr(label)) + "_" + hashStr(normKey(firstNonEmpty(e.visitorName, e.name)) + "|" + normKey(msg).slice(0, 60)),
        name: firstNonEmpty(e.visitorName, e.name, "زائر"),
        ts: ts,
        dateText: e.enteredAt,
        activity: label,
        message: msg,
        page: firstNonEmpty(e.page, e.pageName, e.series, e.seriesName, e.section, e.context),
        device: firstNonEmpty(e.device, e.source, e.userAgent),
        schoolName: e.schoolName,
        schoolId: e.schoolId
      });
    });

    // 2) سجل نشاط الزوار: { id, visitorName, activityType, message, ts, timeLabel }
    asArray(readJson(KEYS.visitorV1, [])).forEach(function (e) {
      if (!e || typeof e !== "object") return;
      var act = norm(firstNonEmpty(e.activityType, "زيارة"));
      if (/ولي\s*أمر/.test(act)) return;
      var ts = toTs(e.ts) || toTs(e.timeLabel);
      var msg = norm(firstNonEmpty(e.message, act));
      add({
        id: "vis_" + (ts || hashStr(act)) + "_" + hashStr(normKey(firstNonEmpty(e.visitorName, e.name)) + "|" + normKey(msg).slice(0, 60)),
        name: firstNonEmpty(e.visitorName, e.name, "زائر"),
        ts: ts,
        dateText: e.timeLabel,
        activity: act,
        message: msg,
        page: firstNonEmpty(e.page, e.pageName, e.series, e.seriesName, e.context),
        device: firstNonEmpty(e.device, e.source, e.userAgent),
        schoolName: e.schoolName,
        schoolId: e.schoolId
      });
    });

    // 3) السجل الكامل للحركات (فئة الزوار فقط)
    asArray(readJson(KEYS.ledger, [])).forEach(function (e) {
      if (!e || typeof e !== "object" || e.category !== "visitor") return;
      var details = norm(firstNonEmpty(e.details, e.message, ""));
      var extra = norm(e.extraInfo);
      var act = extra && extra !== "—" ? extra : inferActivity(details);
      var ts = toTs(e.loginTs) || toTs(e.ts);
      var msg = details || act;
      add({
        id: "vis_" + (ts || hashStr(act)) + "_" + hashStr(normKey(e.personName) + "|" + normKey(msg).slice(0, 60)),
        name: firstNonEmpty(e.personName, "زائر"),
        ts: ts,
        dateText: e.loginLabel,
        activity: act,
        message: msg,
        page: firstNonEmpty(e.page, e.series),
        device: firstNonEmpty(e.device, e.source, e.userAgent),
        schoolName: e.schoolName && e.schoolName !== "—" ? e.schoolName : ""
      });
    });

    return out;
  }

  function buildParents(index, state) {
    var groups = Object.create(null);
    var list = [];

    function addEvent(ev) {
      var name = norm(ev.name) || "ولي أمر";
      var key = normKey(name);
      var ts = toTs(ev.ts) || 0;
      var rec = groups[key];
      if (!rec) {
        rec = {
          id: "par_" + hashStr(key),
          tab: "parents",
          kind: "parent",
          typeLabel: "ولي أمر",
          name: name,
          nameKey: key,
          phone: "",
          parentRef: "",
          schoolId: "",
          schoolName: "",
          schoolCode: "",
          children: [],
          manualLinks: [],
          events: [],
          codes: [],
          ts: 0,
          dateLabel: "—",
          dateKey: "",
          sessions: 0,
          demo: false
        };
        groups[key] = rec;
        list.push(rec);
      }
      var dateText = norm(ev.dateText);
      if (!ts && dateText) ts = toTs(dateText);
      if (ev.phone && !rec.phone) rec.phone = ev.phone;
      if (ev.parentRef && !rec.parentRef) rec.parentRef = ev.parentRef;
      if (ev.schoolId && !rec.schoolId) rec.schoolId = ev.schoolId;
      if (ev.schoolName && !rec.schoolName) rec.schoolName = ev.schoolName;
      if (!rec.studentNames) rec.studentNames = [];
      if (!rec.studentIds) rec.studentIds = [];
      if (ev.studentName && rec.studentNames.indexOf(ev.studentName) === -1) rec.studentNames.push(ev.studentName);
      if (ev.studentId && rec.studentIds.indexOf(ev.studentId) === -1) rec.studentIds.push(ev.studentId);

      var dup = null;
      for (var i = 0; i < rec.events.length; i++) {
        var x = rec.events[i];
        if (x.ts && ts && Math.abs(x.ts - ts) <= 1500) { dup = x; break; }
      }
      if (dup) {
        if (!dup.studentName && ev.studentName) dup.studentName = ev.studentName;
        if (!dup.schoolName && ev.schoolName) dup.schoolName = ev.schoolName;
        if (!dup.phone && ev.phone) dup.phone = ev.phone;
        if (!dup.parentRef && ev.parentRef) dup.parentRef = ev.parentRef;
      } else {
        rec.events.push({
          ts: ts,
          label: ts ? fmtTs(ts) : (dateText || "—"),
          details: norm(ev.details) || "دخول ولي أمر",
          studentName: norm(ev.studentName),
          schoolName: norm(ev.schoolName),
          phone: norm(ev.phone),
          parentRef: norm(ev.parentRef)
        });
      }
      if (ts > rec.ts) rec.ts = ts;
    }

    // 1) سجل أولياء الأمور من الصفحة الثانية: { name, roleLabel, enteredAt }
    asArray(readJson(KEYS.parentsLog, [])).forEach(function (e) {
      if (!e || typeof e !== "object") return;
      addEvent({
        name: firstNonEmpty(e.name, e.parentName, e.visitorName, "ولي أمر"),
        ts: firstNonEmpty(e.ts, e.lastLogin, e.enteredAt, e.date),
        dateText: firstNonEmpty(e.enteredAt, e.date),
        details: "دخول ولي أمر",
        phone: norm(firstNonEmpty(e.phone, e.parentPhone, e.mobile, e.contact)),
        parentRef: norm(firstNonEmpty(e.parentId, e.id, e.nationalId, e.ref)),
        schoolId: norm(e.schoolId),
        schoolName: norm(e.schoolName),
        studentName: norm(firstNonEmpty(e.studentName, e.childName)),
        studentId: norm(firstNonEmpty(e.studentId, e.childId))
      });
    });

    // 2) مدخلات ولي الأمر في سجل الزوار العام
    asArray(readJson(KEYS.visitorsLog, [])).forEach(function (e) {
      if (!e || typeof e !== "object") return;
      var label = norm(firstNonEmpty(e.roleLabel, e.role, ""));
      if (!/ولي\s*أمر/.test(label)) return;
      addEvent({
        name: firstNonEmpty(e.visitorName, e.name, "ولي أمر"),
        ts: firstNonEmpty(e.ts, e.enteredAt),
        dateText: e.enteredAt,
        details: "دخول ولي أمر (سجل الزوار)",
        phone: norm(firstNonEmpty(e.phone, e.mobile, e.contact)),
        parentRef: norm(firstNonEmpty(e.parentId, e.id)),
        schoolId: norm(e.schoolId),
        schoolName: norm(e.schoolName),
        studentName: norm(firstNonEmpty(e.studentName, e.childName)),
        studentId: norm(firstNonEmpty(e.studentId, e.childId))
      });
    });

    // 3) السجل الكامل للحركات (فئة أولياء الأمور)
    asArray(readJson(KEYS.ledger, [])).forEach(function (e) {
      if (!e || typeof e !== "object" || e.category !== "parent") return;
      var extra = norm(e.extraInfo);
      var m = extra.match(/^الطالب\s*:\s*(.+)$/);
      addEvent({
        name: firstNonEmpty(e.personName, "ولي أمر"),
        ts: firstNonEmpty(e.loginTs, e.ts),
        dateText: e.loginLabel,
        details: norm(firstNonEmpty(e.details, "دخول ولي أمر")),
        studentName: m ? norm(m[1]) : "",
        schoolName: e.schoolName && e.schoolName !== "—" ? norm(e.schoolName) : ""
      });
    });

    list.forEach(function (rec) {
      rec.events.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
      rec.sessions = rec.events.length;
      if (!rec.ts && rec.events.length) rec.ts = rec.events[0].ts || 0;
      rec.dateLabel = rec.ts ? fmtTs(rec.ts) : (rec.events[0] ? rec.events[0].label : "—");
      rec.dateKey = dateKeyOf(rec.ts);
      rec.phone = rec.phone || "—";
      rec.parentRef = rec.parentRef || "—";

      var school = matchSchool(index, { schoolId: rec.schoolId, schoolName: rec.schoolName });
      if (school) {
        rec.schoolCode = school.code;
        rec.schoolName = school.name;
        rec.schoolId = rec.schoolId || school.id;
        addCode(rec, school.code);
      }

      var seenChild = Object.create(null);
      function addChild(student) {
        if (!student || seenChild[student.code]) return;
        seenChild[student.code] = true;
        rec.children.push({ code: student.code, name: student.name, id: student.id, schoolCode: student.schoolCode, schoolName: student.schoolName });
      }
      (rec.studentIds || []).forEach(function (sid) {
        var st = index.byId.student[norm(sid)];
        if (st) addChild(st);
      });
      (rec.studentNames || []).forEach(function (sname) {
        var st = index.byName.student[normKey(sname)];
        if (st) addChild(st);
      });
      rec.events.forEach(function (ev) {
        if (ev.studentName) {
          var st2 = index.byName.student[normKey(ev.studentName)];
          if (st2) addChild(st2);
        }
      });
      var manual = state && state.links ? state.links[rec.id] : null;
      rec.manualLinks = Array.isArray(manual) ? manual.slice() : [];
      rec.manualLinks.forEach(function (sid) {
        var st3 = index.byId.student[norm(sid)] || null;
        if (!st3) {
          for (var k = 0; k < index.students.length; k++) {
            if (index.students[k].code === sid || index.students[k].id === sid) { st3 = index.students[k]; break; }
          }
        }
        if (st3 && !seenChild[st3.code]) {
          rec.children.push({ code: st3.code, name: st3.name, id: st3.id, schoolCode: st3.schoolCode, schoolName: st3.schoolName, manual: true });
          seenChild[st3.code] = true;
        }
      });
      if (!rec.schoolCode && rec.children.length && rec.children[0].schoolCode) {
        rec.schoolCode = rec.children[0].schoolCode;
        rec.schoolName = rec.schoolName || rec.children[0].schoolName;
      }
      rec.children.forEach(function (c) { addCode(rec, c.code); });
      attachNameCodes(rec, index);
      delete rec.studentNames;
      delete rec.studentIds;
    });

    return list;
  }

  function mergeSuggestionTextDup(dup, rec) {
    if (isGenericCategory(dup.category) && !isGenericCategory(rec.category)) dup.category = rec.category;
    if (!dup.ts && rec.ts) { dup.ts = rec.ts; dup.dateLabel = rec.dateLabel; dup.dateKey = rec.dateKey; }
    (rec.codes || []).forEach(function (c) { addCode(dup, c); });
  }

  function isGenericCategory(c) {
    return !c || /^(اقتراح عام|اقتراح|—)$/.test(norm(c));
  }

  function buildSuggestions(index) {
    var out = [];

    function add(raw) {
      var name = norm(raw.name) || "زائر";
      var text = norm(raw.text) || "—";
      var rec = {
        id: raw.id || makeId("sug", [normKey(name), normKey(text).slice(0, 140)]),
        tab: "suggestions",
        kind: "suggestion",
        typeLabel: "اقتراح",
        name: name,
        nameKey: normKey(name),
        text: text,
        category: norm(raw.category) || "اقتراح عام",
        ts: toTs(raw.ts) || toTs(raw.dateText) || 0,
        dateText: norm(raw.dateText),
        status: norm(raw.status),
        codes: extractCodes(text + " " + name),
        demo: false
      };
      setRecordDate(rec);
      attachNameCodes(rec, index);

      var probe = normKey(text).slice(0, 80);
      var dup = null;
      for (var i = 0; i < out.length; i++) {
        var x = out[i];
        if (x.nameKey !== rec.nameKey) continue;
        if (x.text === rec.text || x.id === rec.id || (probe.length > 16 && (normKey(x.text).slice(0, 80) === probe || normKey(x.text).indexOf(probe) !== -1 || normKey(rec.text).indexOf(normKey(x.text).slice(0, 60)) !== -1))) {
          dup = x;
          break;
        }
      }
      if (dup) { mergeSuggestionTextDup(dup, rec); return; }
      out.push(rec);
    }

    // 1) سجل الاقتراحات من الصفحة الثانية: { suggesterName, suggestionText, sentAt }
    asArray(readJson(KEYS.suggestions, [])).forEach(function (e) {
      if (!e || typeof e !== "object") return;
      add({
        name: firstNonEmpty(e.suggesterName, e.senderName, e.name, "زائر"),
        text: firstNonEmpty(e.suggestionText, e.message, e.text, e.body),
        category: firstNonEmpty(e.topic, e.category, e.section),
        ts: firstNonEmpty(e.ts, e.sentAt, e.date),
        status: e.status
      });
    });

    // 2) الرسائل القديمة: type = suggestion
    asArray(readJson(KEYS.messagesV1, [])).forEach(function (e) {
      if (!e || typeof e !== "object" || e.type !== "suggestion") return;
      add({
        name: firstNonEmpty(e.name, e.senderName, "زائر"),
        text: firstNonEmpty(e.message, e.text),
        ts: e.ts,
        status: e.status
      });
    });

    // 3) لوحات الوارد: bucket = suggestion
    asArray(readJson(KEYS.topInbox, [])).forEach(function (e) {
      if (!e || typeof e !== "object" || e.bucket !== "suggestion") return;
      add({
        name: firstNonEmpty(e.senderName, e.name, "زائر"),
        text: firstNonEmpty(e.text, e.message),
        category: firstNonEmpty(e.category, e.topic),
        ts: firstNonEmpty(e.ts, e.timeLabel),
        status: e.status
      });
    });

    // 4) الاقتراحات المحفوظة في owner_records: { author, topic, body, date }
    var extra = readJson(KEYS.extra, {});
    asArray(extra && extra.suggestions).forEach(function (e) {
      if (!e || typeof e !== "object") return;
      add({
        name: firstNonEmpty(e.author, e.sender, "زائر"),
        text: firstNonEmpty(e.body, e.text, e.suggestion),
        category: firstNonEmpty(e.topic, e.category),
        dateText: firstNonEmpty(e.date, e.ts),
        ts: e.ts
      });
    });

    return out;
  }

  function buildSchoolMessages(index, ctx) {
    var out = [];

    function add(raw) {
      var name = norm(raw.name) || "زائر";
      var text = norm(raw.text) || "—";
      var rawSchoolName = norm(raw.schoolName);
      var rawSchoolId = norm(raw.schoolId);
      var school = matchSchool(index, { schoolId: rawSchoolId, schoolName: rawSchoolName });
      var rec = {
        id: makeId("smsg", [normKey(name), normKey(text).slice(0, 140), normKey(rawSchoolName || rawSchoolId)]),
        tab: "schoolMsgs",
        kind: "schoolMsg",
        typeLabel: "رسالة مدرسة",
        name: name,
        nameKey: normKey(name),
        roleLabel: norm(raw.roleLabel),
        email: norm(raw.email),
        schoolId: school ? school.id : rawSchoolId,
        schoolName: school ? school.name : rawSchoolName,
        schoolCode: school ? school.code : "",
        rawSchoolKey: normKey(rawSchoolName),
        subject: norm(raw.subject),
        text: text,
        ts: toTs(raw.ts) || toTs(raw.dateText) || 0,
        dateText: norm(raw.dateText),
        status: norm(raw.status),
        codes: extractCodes(text + " " + name),
        demo: false
      };
      setRecordDate(rec);
      if (school) {
        addCode(rec, school.code);
        index.principals.forEach(function (p) { if (p.schoolId && p.schoolId === school.id) addCode(rec, p.code); });
      }
      attachNameCodes(rec, index);

      var probe = normKey(text).slice(0, 80);
      var dup = null;
      for (var i = 0; i < out.length; i++) {
        var x = out[i];
        if (x.nameKey !== rec.nameKey) continue;
        if (x.text === rec.text || x.id === rec.id || (probe.length > 16 && (normKey(x.text).slice(0, 80) === probe || normKey(x.text).indexOf(probe) !== -1))) { dup = x; break; }
      }
      if (dup) {
        if (!dup.schoolCode && rec.schoolCode) { dup.schoolCode = rec.schoolCode; dup.schoolName = rec.schoolName; dup.schoolId = rec.schoolId || dup.schoolId; }
        if (!dup.rawSchoolKey && rec.rawSchoolKey) dup.rawSchoolKey = rec.rawSchoolKey;
        if (!dup.subject && rec.subject) dup.subject = rec.subject;
        if (!dup.ts && rec.ts) { dup.ts = rec.ts; setRecordDate(dup); }
        rec.codes.forEach(function (c) { addCode(dup, c); });
        return;
      }
      out.push(rec);
    }

    // 1) رسائل المدارس من الصفحة الثانية: { senderName, schoolName, message, sentAt }
    asArray(readJson(KEYS.schoolMsg, [])).forEach(function (e) {
      if (!e || typeof e !== "object") return;
      add({
        name: firstNonEmpty(e.senderName, e.name, "زائر"),
        roleLabel: firstNonEmpty(e.roleLabel, e.role),
        email: e.email,
        schoolId: firstNonEmpty(e.schoolId, e.schoolCode, e.SC),
        schoolName: firstNonEmpty(e.schoolName, e.school),
        subject: firstNonEmpty(e.subject, e.title, e.topic),
        text: firstNonEmpty(e.message, e.text, e.body),
        ts: firstNonEmpty(e.ts, e.sentAt, e.date),
        status: e.status || e.readState
      });
    });

    // 2) الرسائل القديمة: type = school
    asArray(readJson(KEYS.messagesV1, [])).forEach(function (e) {
      if (!e || typeof e !== "object" || e.type !== "school") return;
      add({ name: firstNonEmpty(e.name, e.senderName, "زائر"), text: firstNonEmpty(e.message, e.text), ts: e.ts, status: e.status });
    });

    // 3) لوحات الوارد: bucket = school
    asArray(readJson(KEYS.topInbox, [])).forEach(function (e) {
      if (!e || typeof e !== "object" || e.bucket !== "school") return;
      add({ name: firstNonEmpty(e.senderName, e.name, "زائر"), roleLabel: e.roleLabel, text: firstNonEmpty(e.text, e.message), ts: firstNonEmpty(e.ts, e.timeLabel), status: e.status });
    });

    // 4) رسائل الزوار العامة المحفوظة في owner_records (بدون مدرسة محددة)
    var extra = readJson(KEYS.extra, {});
    asArray(extra && extra.messages).forEach(function (e) {
      if (!e || typeof e !== "object") return;
      add({
        name: firstNonEmpty(e.sender, e.name, "زائر"),
        roleLabel: firstNonEmpty(e.role, e.roleLabel),
        text: firstNonEmpty(e.body, e.message, e.text),
        dateText: firstNonEmpty(e.date, e.ts),
        ts: e.ts
      });
    });

    // العزل: عند العرض من سياق مدير مدرسة تظهر رسائل مدرسته فقط
    if (ctx && ctx.mode === "principal") {
      var tId = norm(ctx.schoolId);
      var tCode = norm(ctx.schoolCode);
      var tName = normKey(ctx.schoolName);
      out = out.filter(function (m) {
        if (tId && m.schoolId && m.schoolId === tId) return true;
        if (tCode && m.schoolCode && m.schoolCode === tCode) return true;
        if (tName && m.rawSchoolKey && m.rawSchoolKey === tName) return true;
        return false;
      });
    }

    return out;
  }

  function buildPublisherMessages(index) {
    var out = [];

    function add(raw) {
      var name = norm(raw.name) || "زائر";
      var text = norm(raw.text) || "—";
      var rec = {
        id: makeId("pmsg", [normKey(name), normKey(text).slice(0, 140)]),
        tab: "publisherMsgs",
        kind: "publisherMsg",
        typeLabel: "رسالة للناشر",
        name: name,
        nameKey: normKey(name),
        roleLabel: norm(raw.roleLabel) || "زائر",
        phone: norm(raw.phone) || "—",
        subject: norm(raw.subject),
        text: text,
        ts: toTs(raw.ts) || toTs(raw.dateText) || 0,
        dateText: norm(raw.dateText),
        status: norm(raw.status),
        codes: extractCodes(text + " " + name),
        demo: false
      };
      setRecordDate(rec);
      attachNameCodes(rec, index);

      var probe = normKey(text).slice(0, 80);
      var dup = null;
      for (var i = 0; i < out.length; i++) {
        var x = out[i];
        if (x.nameKey !== rec.nameKey) continue;
        if (x.text === rec.text || x.id === rec.id || (probe.length > 16 && (normKey(x.text).slice(0, 80) === probe || normKey(x.text).indexOf(probe) !== -1))) { dup = x; break; }
      }
      if (dup) {
        if ((!dup.phone || dup.phone === "—") && rec.phone && rec.phone !== "—") dup.phone = rec.phone;
        if (!dup.subject && rec.subject) dup.subject = rec.subject;
        if ((!dup.roleLabel || dup.roleLabel === "زائر") && rec.roleLabel && rec.roleLabel !== "زائر") dup.roleLabel = rec.roleLabel;
        if (!dup.ts && rec.ts) { dup.ts = rec.ts; setRecordDate(dup); }
        rec.codes.forEach(function (c) { addCode(dup, c); });
        return;
      }
      out.push(rec);
    }

    // 1) رسائل الناشر من الصفحة الثانية: { senderName, phone, message, sentAt }
    asArray(readJson(KEYS.publisherMsg, [])).forEach(function (e) {
      if (!e || typeof e !== "object") return;
      add({
        name: firstNonEmpty(e.senderName, e.name, "زائر"),
        roleLabel: firstNonEmpty(e.roleLabel, e.role, e.job, e.roleTitle),
        phone: firstNonEmpty(e.phone, e.mobile, e.contact),
        subject: firstNonEmpty(e.subject, e.title, e.topic),
        text: firstNonEmpty(e.message, e.text, e.body),
        ts: firstNonEmpty(e.ts, e.sentAt, e.date),
        status: e.status || e.replyStatus
      });
    });

    // 2) الرسائل القديمة: type = publisher
    asArray(readJson(KEYS.messagesV1, [])).forEach(function (e) {
      if (!e || typeof e !== "object" || e.type !== "publisher") return;
      add({ name: firstNonEmpty(e.name, e.senderName, "زائر"), text: firstNonEmpty(e.message, e.text), ts: e.ts, status: e.status });
    });

    // 3) لوحات الوارد: bucket = publisher
    asArray(readJson(KEYS.topInbox, [])).forEach(function (e) {
      if (!e || typeof e !== "object" || e.bucket !== "publisher") return;
      add({ name: firstNonEmpty(e.senderName, e.name, "زائر"), roleLabel: e.roleLabel, text: firstNonEmpty(e.text, e.message), ts: firstNonEmpty(e.ts, e.timeLabel), status: e.status });
    });

    return out;
  }

  function collectLinkedCodes(model) {
    var set = Object.create(null);
    ["visitors", "parents", "suggestions", "schoolMsgs", "publisherMsgs"].forEach(function (tabId) {
      (model.tabs[tabId] || []).forEach(function (r) {
        if (r.demo) return;
        (r.codes || []).forEach(function (c) { set[c] = true; });
        if (r.schoolCode) set[r.schoolCode] = true;
        (r.children || []).forEach(function (c) { if (c.code) set[c.code] = true; });
      });
    });
    return set;
  }

  function buildCards(model, ctx) {
    var index = model.index;
    var linked = collectLinkedCodes(model);
    var out = [];
    var targetSchoolCode = "";
    if (ctx && ctx.mode === "principal") {
      targetSchoolCode = ctx.schoolCode || (ctx.schoolId ? codeFor("SC", ctx.schoolId, ctx.schoolName) : "");
    }

    function keep(schoolCode) {
      if (!ctx || ctx.mode !== "principal") return true;
      return !!targetSchoolCode && schoolCode === targetSchoolCode;
    }

    index.schools.forEach(function (s) {
      if (!keep(s.code)) return;
      var tCount = index.teachers.filter(function (t) { return t.schoolCode === s.code; }).length;
      var sCount = index.students.filter(function (st) { return st.schoolCode === s.code; }).length;
      out.push({
        id: "card_" + s.code,
        tab: "cards",
        kind: "card",
        type: "SC",
        typeCode: "SC",
        typeLabel: CARD_TYPES.SC.label,
        code: s.code,
        title: s.name,
        schoolCode: s.code,
        schoolId: s.id,
        meta: [s.city, s.phone].filter(Boolean).join(" — ") || "بطاقة مدرسة",
        ts: 0,
        dateLabel: "—",
        dateKey: "",
        linked: !!linked[s.code],
        demo: false,
        fields: [
          { label: "الرمز", value: s.code },
          { label: "المدرسة", value: s.name },
          { label: "المدينة", value: s.city || "—" },
          { label: "العنوان", value: s.address || "—" },
          { label: "الهاتف", value: s.phone || "—" },
          { label: "مدير المدرسة", value: s.principalName || "—" },
          { label: "مستخدم المدير", value: s.principalUsername || "—" },
          { label: "جوال المدير", value: s.principalPhone || "—" },
          { label: "عدد الأساتذة", value: String(tCount) },
          { label: "عدد الطلاب", value: String(sCount) }
        ]
      });
    });

    index.principals.forEach(function (p) {
      if (!keep(p.schoolCode)) return;
      out.push({
        id: "card_" + p.code,
        tab: "cards",
        kind: "card",
        type: "PR",
        typeCode: "PR",
        typeLabel: CARD_TYPES.PR.label,
        code: p.code,
        title: p.name,
        schoolCode: p.schoolCode,
        schoolId: p.schoolId,
        meta: [p.schoolName, p.schoolCode].filter(Boolean).join(" — "),
        ts: 0,
        dateLabel: "—",
        dateKey: "",
        linked: !!linked[p.code],
        demo: false,
        fields: [
          { label: "الرمز", value: p.code },
          { label: "مدير المدرسة", value: p.name },
          { label: "المدرسة", value: p.schoolName + (p.schoolCode ? " (" + p.schoolCode + ")" : "") },
          { label: "اسم المستخدم", value: p.username || "—" },
          { label: "الجوال", value: p.phone || "—" }
        ]
      });
    });

    index.teachers.forEach(function (t) {
      if (!keep(t.schoolCode)) return;
      out.push({
        id: "card_" + t.code,
        tab: "cards",
        kind: "card",
        type: "TC",
        typeCode: "TC",
        typeLabel: CARD_TYPES.TC.label,
        code: t.code,
        title: t.name,
        schoolCode: t.schoolCode,
        schoolId: t.schoolId,
        meta: [t.schoolName, t.subject].filter(Boolean).join(" — ") || "بطاقة أستاذ",
        ts: 0,
        dateLabel: "—",
        dateKey: "",
        linked: !!linked[t.code],
        demo: false,
        fields: [
          { label: "الرمز", value: t.code },
          { label: "الأستاذ", value: t.name },
          { label: "المدرسة", value: t.schoolName + (t.schoolCode ? " (" + t.schoolCode + ")" : "") || "—" },
          { label: "التخصص", value: t.subject || "—" },
          { label: "اسم المستخدم", value: t.username || "—" },
          { label: "الجوال", value: t.phone || "—" },
          { label: "العنوان", value: t.address || "—" }
        ]
      });
    });

    index.students.forEach(function (st) {
      if (!keep(st.schoolCode)) return;
      out.push({
        id: "card_" + st.code,
        tab: "cards",
        kind: "card",
        type: "ST",
        typeCode: "ST",
        typeLabel: CARD_TYPES.ST.label,
        code: st.code,
        title: st.name,
        schoolCode: st.schoolCode,
        schoolId: st.schoolId,
        meta: [st.schoolName, st.grade, st.teacherName].filter(Boolean).join(" — ") || "بطاقة طالب",
        ts: 0,
        dateLabel: "—",
        dateKey: "",
        linked: !!linked[st.code],
        demo: false,
        fields: [
          { label: "الرمز", value: st.code },
          { label: "الطالب", value: st.name },
          { label: "الصف", value: st.grade || "—" },
          { label: "المدرسة", value: st.schoolName + (st.schoolCode ? " (" + st.schoolCode + ")" : "") || "—" },
          { label: "الأستاذ", value: st.teacherName + (st.teacherCode ? " (" + st.teacherCode + ")" : "") || "—" },
          { label: "اسم المستخدم", value: st.username || "—" },
          { label: "ملاحظات", value: st.notes || "—" }
        ]
      });
    });

    var order = { SC: 0, PR: 1, TC: 2, ST: 3 };
    out.sort(function (a, b) {
      if (a.linked !== b.linked) return a.linked ? -1 : 1;
      if (order[a.type] !== order[b.type]) return order[a.type] - order[b.type];
      return a.title.localeCompare(b.title, "ar");
    });
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* بيانات تجريبية واضحة عند غياب السجلات                                */
  /* ------------------------------------------------------------------ */

  function demoRecord(tabId, kind, typeLabel, fields) {
    var rec = {
      id: "demo_" + tabId + "_" + hashStr(fields.join("|")),
      tab: tabId,
      kind: kind,
      typeLabel: typeLabel,
      demo: true,
      ts: 0,
      dateLabel: "—",
      dateText: "—",
      dateKey: "",
      codes: [],
      status: "",
      name: "",
      nameKey: "",
      schoolCode: "",
      schoolName: ""
    };
    return rec;
  }

  function buildDemoItems(tabId) {
    if (tabId === "visitors") {
      return [
        Object.assign(demoRecord(tabId, "visitor", "زائر", ["visitor-1"]), {
          name: "زائر تجريبي (بيانات توضيحية)",
          nameKey: "زائر تجريبي (بيانات توضيحية)",
          activity: "دخول",
          message: "دخول زائر — مثال توضيحي فقط وليس سجلًا حقيقيًا",
          page: "الصفحة الثانية",
          device: "غير متوفر (مثال)",
          demo: true
        }),
        Object.assign(demoRecord(tabId, "visitor", "زائر", ["visitor-2"]), {
          name: "زائر تجريبي ٢ (بيانات توضيحية)",
          nameKey: "زائر تجريبي ٢ (بيانات توضيحية)",
          activity: "اقتراح",
          message: "إرسال اقتراح من نموذج التواصل — مثال توضيحي",
          page: "الصفحة الثانية",
          device: "غير متوفر (مثال)",
          demo: true
        })
      ];
    }
    if (tabId === "parents") {
      return [
        Object.assign(demoRecord(tabId, "parent", "ولي أمر", ["parent-1"]), {
          name: "ولي أمر تجريبي (بيانات توضيحية)",
          nameKey: "ولي أمر تجريبي (بيانات توضيحية)",
          parentRef: "—",
          phone: "05xxxxxxxx",
          schoolCode: "",
          schoolName: "غير مرتبطة (مثال)",
          children: [{ code: "ST_DEMO", name: "طالب تجريبي", id: "demo", schoolCode: "", schoolName: "" }],
          manualLinks: [],
          events: [{ ts: 0, label: "—", details: "دخول ولي أمر — مثال توضيحي", studentName: "", schoolName: "", phone: "", parentRef: "" }],
          codes: ["ST_DEMO"],
          sessions: 1,
          demo: true
        })
      ];
    }
    if (tabId === "suggestions") {
      return [
        Object.assign(demoRecord(tabId, "suggestion", "اقتراح", ["suggestion-1"]), {
          name: "مرسل تجريبي (بيانات توضيحية)",
          nameKey: "مرسل تجريبي (بيانات توضيحية)",
          category: "اقتراح عام",
          text: "اقتراح توضيحي: إضافة تمارين تفاعلية لسلسلة القراءة — هذه بيانات تجريبية فقط.",
          demo: true
        })
      ];
    }
    if (tabId === "schoolMsgs") {
      return [
        Object.assign(demoRecord(tabId, "schoolMsg", "رسالة مدرسة", ["school-1"]), {
          name: "مرسل تجريبي (بيانات توضيحية)",
          nameKey: "مرسل تجريبي (بيانات توضيحية)",
          schoolCode: "",
          schoolName: "غير محددة (مثال)",
          rawSchoolKey: "",
          subject: "استفسار تجريبي",
          text: "رسالة توضيحية إلى المدرسة — لا توجد رسائل مدارس محفوظة حتى الآن.",
          roleLabel: "زائر",
          demo: true
        })
      ];
    }
    if (tabId === "publisherMsgs") {
      return [
        Object.assign(demoRecord(tabId, "publisherMsg", "رسالة للناشر", ["publisher-1"]), {
          name: "مرسل تجريبي (بيانات توضيحية)",
          nameKey: "مرسل تجريبي (بيانات توضيحية)",
          roleLabel: "زائر",
          phone: "05xxxxxxxx",
          subject: "رسالة تجريبية للناشر",
          text: "نص رسالة توضيحية إلى الناشر — لا توجد رسائل ناشر محفوظة حتى الآن.",
          demo: true
        })
      ];
    }
    if (tabId === "cards") {
      return [
        {
          id: "card_SC_DEMO", tab: "cards", kind: "card", type: "SC", typeCode: "SC", typeLabel: "مدرسة",
          code: "SC_DEMO", title: "مدرسة تجريبية (بيانات توضيحية)", schoolCode: "SC_DEMO", schoolId: "",
          meta: "بطاقة توضيحية", ts: 0, dateLabel: "—", dateKey: "", linked: false, demo: true,
          fields: [{ label: "الرمز", value: "SC_DEMO" }, { label: "المدرسة", value: "مدرسة تجريبية (بيانات توضيحية)" }, { label: "ملاحظة", value: "بطاقة تجريبية — أضف المدارس من لوحة المالك لتظهر البطاقات الحقيقية." }]
        },
        {
          id: "card_ST_DEMO", tab: "cards", kind: "card", type: "ST", typeCode: "ST", typeLabel: "طالب",
          code: "ST_DEMO", title: "طالب تجريبي (بيانات توضيحية)", schoolCode: "", schoolId: "",
          meta: "بطاقة توضيحية", ts: 0, dateLabel: "—", dateKey: "", linked: false, demo: true,
          fields: [{ label: "الرمز", value: "ST_DEMO" }, { label: "الطالب", value: "طالب تجريبي (بيانات توضيحية)" }, { label: "ملاحظة", value: "بطاقة تجريبية — أضف الطلاب من لوحة الأستاذ لتظهر البطاقات الحقيقية." }]
        }
      ];
    }
    return [];
  }

  function buildModel(opts) {
    var store = readStore();
    var index = buildIndex(store);
    var ctx = resolveContext(opts, index);
    var state = readState();
    var model = { ctx: ctx, store: store, index: index, state: state, tabs: {} };

    model.tabs.visitors = buildVisitors(index);
    model.tabs.parents = buildParents(index, state);
    model.tabs.suggestions = buildSuggestions(index);
    model.tabs.schoolMsgs = buildSchoolMessages(index, ctx);
    model.tabs.publisherMsgs = buildPublisherMessages(index);
    model.tabs.cards = buildCards(model, ctx);

    var allowDemo = !(ctx.mode === "principal" && !ctx.schoolId && !ctx.schoolName && !ctx.schoolCode);
    TAB_DEFS.forEach(function (t) {
      var list = model.tabs[t.id] || [];
      // إزالة أي تكرار متبقٍ حسب المعرّف
      var seen = Object.create(null);
      list = list.filter(function (it) {
        if (seen[it.id]) return false;
        seen[it.id] = true;
        return true;
      });
      if (!list.length && allowDemo) list = buildDemoItems(t.id);
      model.tabs[t.id] = list;
    });

    model.hasRealData = {};
    TAB_DEFS.forEach(function (t) {
      model.hasRealData[t.id] = (model.tabs[t.id] || []).some(function (x) { return !x.demo; });
    });

    // فرز السجلات من الأحدث إلى الأقدم (مع بقاء التجريبية في النهاية)
    ["visitors", "parents", "suggestions", "schoolMsgs", "publisherMsgs"].forEach(function (tabId) {
      model.tabs[tabId].sort(function (a, b) {
        if (!!a.demo !== !!b.demo) return a.demo ? 1 : -1;
        return (b.ts || 0) - (a.ts || 0);
      });
    });

    return model;
  }

  /* ------------------------------------------------------------------ */
  /* حالة الواجهة                                                          */
  /* ------------------------------------------------------------------ */

  var ui = {
    open: false,
    ctx: { mode: "owner" },
    model: null,
    activeTab: "visitors",
    filters: { q: "", status: "", date: "" },
    selectedId: null,
    selectedCard: null,
    noteDrafts: {},
    lastFocus: null,
    prevBodyOverflow: "",
    shell: null,
    toastTimer: null
  };

  function refreshModel() {
    ui.model = buildModel(ui.ctx);
  }

  function findRecord(id) {
    if (!id || !ui.model) return null;
    var tabIds = ["visitors", "parents", "suggestions", "schoolMsgs", "publisherMsgs"];
    for (var i = 0; i < tabIds.length; i++) {
      var list = ui.model.tabs[tabIds[i]] || [];
      for (var j = 0; j < list.length; j++) {
        if (list[j].id === id) return list[j];
      }
    }
    return null;
  }

  function findCard(code) {
    if (!code || !ui.model) return null;
    var list = ui.model.tabs.cards || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].code === code) return list[i];
    }
    return null;
  }

  function schoolDisplay(rec) {
    if (!rec) return "—";
    if (rec.schoolCode) return rec.schoolCode + (rec.schoolName ? " — " + rec.schoolName : "");
    return rec.schoolName || "—";
  }

  function statusClass(s) {
    if (/^(جديد|جديدة)$/.test(s)) return "new";
    if (/قيد المراجعة/.test(s)) return "review";
    if (/تم الرد|تمت المتابعة|مقروءة/.test(s)) return "ok";
    if (/مغلق|مغلقة/.test(s)) return "closed";
    return "new";
  }

  /* ------------------------------------------------------------------ */
  /* الفلترة والبحث الداخلي                                                */
  /* ------------------------------------------------------------------ */

  function searchTextFor(model, it) {
    if (it.kind === "card") {
      return [it.code, it.title, it.meta, it.typeLabel, it.type, (it.fields || []).map(function (f) { return f.label + " " + f.value; }).join(" ")].join(" ");
    }
    var status = statusOf(it, model.state);
    return [
      it.name, it.typeLabel, it.schoolName, it.schoolCode, it.schoolCode,
      it.activity, it.message, it.text, it.category, it.subject, it.phone, it.parentRef,
      it.page, it.device, it.dateLabel, it.dateKey,
      (it.codes || []).join(" "),
      (it.children || []).map(function (c) { return c.code + " " + c.name; }).join(" "),
      status
    ].join(" ");
  }

  function filterItems(model, tabId, filters) {
    var items = (model.tabs[tabId] || []);
    filters = filters || {};
    var q = norm(filters.q).toLowerCase();
    var qDigits = toArabicDigits(q);
    var status = filters.status || "";
    var date = filters.date || "";
    return items.filter(function (it) {
      if (status) {
        if (tabId === "cards") {
          if (it.type !== status) return false;
        } else if (statusOf(it, model.state) !== status) {
          return false;
        }
      }
      if (date && it.dateKey !== date) return false;
      if (q) {
        var hay = searchTextFor(model, it).toLowerCase();
        if (hay.indexOf(q) === -1 && toArabicDigits(hay).indexOf(qDigits) === -1) return false;
      }
      return true;
    });
  }

  function filteredItems(tabId) {
    return filterItems(ui.model, tabId, ui.filters);
  }

  /* ------------------------------------------------------------------ */
  /* رسم التبويبات والجداول والبطاقات                                       */
  /* ------------------------------------------------------------------ */

  function renderTabs() {
    var refs = ui.shell;
    if (!refs || !ui.model) return;
    var model = ui.model;
    refs.tabs.innerHTML = TAB_DEFS.map(function (t) {
      var list = model.tabs[t.id] || [];
      var count = list.filter(function (it) { return isUnread(it, model.state); }).length;
      var active = t.id === ui.activeTab;
      return '<button type="button" class="yus-orc-tab' + (active ? ' is-active' : '') + '" role="tab" id="yusOrcTab_' + t.id + '" aria-selected="' + (active ? 'true' : 'false') + '" data-tab="' + t.id + '">' +
        '<span>' + esc(t.label) + '</span>' +
        '<span class="yus-orc-count' + (count ? '' : ' is-zero') + '" data-count-for="' + t.id + '" aria-label="عناصر جديدة أو غير مقروءة">' + count + '</span>' +
        '</button>';
    }).join("");
  }

  function statusOptionsForTab(tabId) {
    if (tabId === "cards") {
      return ["SC", "PR", "TC", "ST"].map(function (c) { return { value: c, label: c + " — " + CARD_TYPES[c].label }; });
    }
    var def = null;
    TAB_DEFS.forEach(function (t) { if (t.id === tabId) def = t; });
    return statusOptionsFor(def ? def.kind : "visitor").map(function (s) { return { value: s, label: s }; });
  }

  function syncToolbar(force) {
    var refs = ui.shell;
    if (!refs) return;
    var sel = refs.status;
    if (force || sel.getAttribute("data-tab") !== ui.activeTab) {
      var opts = [{ value: "", label: ui.activeTab === "cards" ? "كل الأنواع" : "كل الحالات" }].concat(statusOptionsForTab(ui.activeTab));
      sel.innerHTML = opts.map(function (o) {
        return '<option value="' + esc(o.value) + '">' + esc(o.label) + '</option>';
      }).join("");
      sel.setAttribute("data-tab", ui.activeTab);
      sel.value = ui.filters.status || "";
    }
    if (force) {
      refs.search.value = ui.filters.q || "";
      refs.date.value = ui.filters.date || "";
      sel.value = ui.filters.status || "";
    } else {
      if (refs.search.value !== (ui.filters.q || "")) refs.search.value = ui.filters.q || "";
      if (refs.date.value !== (ui.filters.date || "")) refs.date.value = ui.filters.date || "";
    }
  }

  function statusChip(item) {
    if (item.kind === "card") {
      var t = CARD_TYPES[item.type] || { label: item.type };
      return '<span class="yus-orc-chip yus-orc-chip-closed">' + esc(item.type) + ' — ' + esc(t.label) + '</span>';
    }
    var s = statusOf(item, ui.model.state);
    return '<span class="yus-orc-chip yus-orc-chip-' + statusClass(s) + '">' + esc(s) + '</span>';
  }

  function nameCell(it) {
    var unread = isUnread(it, ui.model.state);
    return (unread ? '<span class="yus-orc-unread-dot" title="جديد / غير مقروء"></span>' : '') +
      '<span class="yus-orc-name">' + esc(it.name) + '</span>' +
      (it.demo ? ' <span class="yus-orc-demo-badge">تجريبي</span>' : '');
  }

  function schoolCell(it) {
    if (it.schoolCode) {
      return '<span class="yus-orc-code-chip">' + esc(it.schoolCode) + '</span>' +
        (it.schoolName ? '<div class="yus-orc-muted">' + esc(it.schoolName) + '</div>' : '');
    }
    return it.schoolName ? esc(it.schoolName) : '<span class="yus-orc-muted">—</span>';
  }

  function childrenCell(it) {
    if (!it.children || !it.children.length) return '<span class="yus-orc-muted">—</span>';
    return it.children.map(function (c) {
      return '<span class="yus-orc-code-chip">' + esc(c.code) + '</span>' +
        (c.name ? '<span class="yus-orc-muted">' + esc(c.name) + '</span>' : '');
    }).join(" ");
  }

  function identityCell(it) {
    var parts = [];
    if (it.parentRef && it.parentRef !== "—") parts.push("المعرّف: " + it.parentRef);
    if (it.phone && it.phone !== "—") parts.push("الجوال: " + it.phone);
    return parts.length ? esc(parts.join(" — ")) : '<span class="yus-orc-muted">—</span>';
  }

  function columnsFor(tabId) {
    if (tabId === "visitors") {
      return [
        { label: "الزائر", render: nameCell },
        { label: "الوقت والتاريخ", render: function (it) { return esc(it.dateLabel); } },
        { label: "الصفحة/السلسلة", render: function (it) { return esc(it.page || "—"); } },
        { label: "المصدر/الجهاز", render: function (it) { return esc(it.device || "غير متوفر"); } },
        { label: "النشاط", render: function (it) {
          return esc(it.activity) + (it.message && it.message !== "—" ? '<div class="yus-orc-muted">' + esc(truncate(it.message, 70)) + '</div>' : '');
        } },
        { label: "الحالة", render: statusChip }
      ];
    }
    if (tabId === "parents") {
      return [
        { label: "ولي الأمر", render: nameCell },
        { label: "المعرّف/الجوال", render: identityCell },
        { label: "الأبناء (ST_)", render: childrenCell },
        { label: "المدرسة (SC_)", render: schoolCell },
        { label: "آخر دخول", render: function (it) { return esc(it.dateLabel); } },
        { label: "الحالة", render: statusChip }
      ];
    }
    if (tabId === "suggestions") {
      return [
        { label: "المرسل", render: nameCell },
        { label: "التصنيف", render: function (it) { return esc(it.category); } },
        { label: "الملخص", render: function (it) { return '<span title="' + esc(it.text) + '">' + esc(truncate(it.text, 80)) + '</span>'; } },
        { label: "التاريخ", render: function (it) { return esc(it.dateLabel); } },
        { label: "الحالة", render: statusChip }
      ];
    }
    if (tabId === "schoolMsgs") {
      return [
        { label: "المرسل", render: nameCell },
        { label: "المدرسة (SC_)", render: schoolCell },
        { label: "الموضوع", render: function (it) { return esc(it.subject || truncate(it.text, 55) || "—"); } },
        { label: "التاريخ", render: function (it) { return esc(it.dateLabel); } },
        { label: "حالة القراءة", render: statusChip }
      ];
    }
    if (tabId === "publisherMsgs") {
      return [
        { label: "المرسل", render: nameCell },
        { label: "الصفة", render: function (it) { return esc(it.roleLabel || "—"); } },
        { label: "الموضوع", render: function (it) { return esc(it.subject || truncate(it.text, 55) || "—"); } },
        { label: "التاريخ", render: function (it) { return esc(it.dateLabel); } },
        { label: "حالة الرد", render: statusChip }
      ];
    }
    return [];
  }

  function renderTableHtml(tabId, items) {
    var cols = columnsFor(tabId);
    var head = cols.map(function (c) { return '<th scope="col">' + esc(c.label) + '</th>'; }).join("");
    var rows;
    if (!items.length) {
      rows = '<tr class="yus-orc-empty-row"><td colspan="' + cols.length + '">لا توجد نتائج مطابقة للبحث أو الفلاتر الحالية.</td></tr>';
    } else {
      rows = items.map(function (it) {
        var tds = cols.map(function (c) { return '<td>' + c.render(it) + '</td>'; }).join("");
        return '<tr class="yus-orc-row" data-id="' + esc(it.id) + '" tabindex="0" role="button" aria-label="عرض تفاصيل ' + esc(it.name || "") + '">' + tds + '</tr>';
      }).join("");
    }
    return '<div class="yus-orc-table-wrap"><table class="yus-orc-table"><thead><tr>' + head + '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function renderCardsHtml(items, total) {
    if (!items.length) {
      return '<div class="yus-orc-empty-row" style="text-align:center;padding:26px 10px;color:#64748b;font-weight:700;">' +
        (total ? 'لا توجد بطاقات مطابقة للبحث أو الفلاتر.' : 'لا توجد بطاقات متاحة.') + '</div>';
    }
    return '<div class="yus-orc-cards">' + items.map(function (c) {
      var t = CARD_TYPES[c.type] || { label: c.type, cls: "sc" };
      return '<article class="yus-orc-card" data-card-code="' + esc(c.code) + '" tabindex="0" role="button" aria-label="فتح بطاقة ' + esc(c.code) + '">' +
        '<div class="yus-orc-card-top">' +
          '<span class="yus-orc-type yus-orc-type-' + t.cls + '">' + esc(c.type) + ' — ' + esc(t.label) + '</span>' +
          (c.demo ? '<span class="yus-orc-demo-badge">تجريبي</span>' : '') +
          '<span class="yus-orc-card-code">' + esc(c.code) + '</span>' +
        '</div>' +
        '<div class="yus-orc-card-title">' + esc(c.title) + '</div>' +
        '<div class="yus-orc-card-meta">' + esc(c.meta || "—") + '</div>' +
        '<div class="yus-orc-card-foot">' +
          (c.linked ? '<span class="yus-orc-linked">مرتبط بسجل</span>' : '<span class="yus-orc-muted">بطاقة أساسية</span>') +
          '<button type="button" class="yus-orc-mini-btn" data-copy-code="' + esc(c.code) + '">نسخ الرمز</button>' +
        '</div>' +
      '</article>';
    }).join("") + '</div>';
  }

  function renderFoot(shown, total, realCount) {
    var refs = ui.shell;
    if (!refs) return;
    var extra = (total && realCount === 0) ? ' — معروض تجريبي فقط' : '';
    refs.foot.innerHTML =
      '<span>المعروض: ' + shown + ' من ' + total + extra + '</span>' +
      '<span>القراءة من localStorage بدون تعديل المفاتيح القديمة — آخر تحديث: ' + esc(fmtTs(Date.now())) + '</span>';
  }

  function renderBody() {
    var refs = ui.shell;
    if (!refs || !ui.model) return;
    var tabId = ui.activeTab;
    var model = ui.model;
    var all = model.tabs[tabId] || [];
    var items = filteredItems(tabId);
    var realCount = all.filter(function (x) { return !x.demo; }).length;

    var notices = [];
    if (model.ctx.mode === "principal") {
      notices.push("وضع العرض: مدير مدرسة" +
        (model.ctx.schoolName ? " — " + model.ctx.schoolName : "") +
        (model.ctx.schoolCode ? " (" + model.ctx.schoolCode + ")" : "") +
        "؛ تظهر رسائل مدرستك فقط.");
    }
    if (all.length && realCount === 0) {
      notices.push("لا توجد سجلات محفوظة في هذا التبويب — تُعرض بيانات تجريبية توضيحية فقط (وليست بيانات حقيقية).");
    }
    refs.notice.hidden = notices.length === 0;
    refs.notice.innerHTML = notices.map(function (n) { return '<p>' + esc(n) + '</p>'; }).join("");

    if (tabId === "cards") refs.body.innerHTML = renderCardsHtml(items, all.length);
    else refs.body.innerHTML = renderTableHtml(tabId, items);

    renderFoot(items.length, all.length, realCount);
  }

  /* ------------------------------------------------------------------ */
  /* المعاينة الكاملة (الدرج الجانبي)                                       */
  /* ------------------------------------------------------------------ */

  var KIND_TITLES = {
    visitor: "معاينة سجل زائر",
    parent: "معاينة سجل ولي أمر",
    suggestion: "معاينة اقتراح",
    schoolMsg: "معاينة رسالة مدرسة",
    publisherMsg: "معاينة رسالة للناشر",
    card: "معاينة البطاقة"
  };

  function fieldListHtml(fields) {
    return '<dl class="yus-orc-field-list">' + fields.map(function (f) {
      var val = f[1] == null || f[1] === "" ? "—" : f[1];
      return '<div class="yus-orc-field"><dt>' + esc(f[0]) + '</dt><dd>' + esc(val) + '</dd></div>';
    }).join("") + '</dl>';
  }

  function codesSectionHtml(item) {
    var codes = (item.codes || []).slice();
    if (item.schoolCode && codes.indexOf(item.schoolCode) === -1) codes.push(item.schoolCode);
    if (item.kind === "parent") {
      (item.children || []).forEach(function (c) { if (c.code && codes.indexOf(c.code) === -1) codes.push(c.code); });
    }
    var html = '<div class="yus-orc-section"><h4>الرموز المرتبطة</h4><div class="yus-orc-codes">';
    if (codes.length) {
      html += codes.map(function (c) {
        return '<button type="button" class="yus-orc-code-btn" data-copy-code="' + esc(c) + '"><code>' + esc(c) + '</code> نسخ</button>';
      }).join("");
    } else {
      html += '<span class="yus-orc-muted">لا يوجد رمز مرتبط (SC_/PR_/TC_/ST_) بهذا السجل.</span>';
    }
    html += '</div><div class="yus-orc-row-actions">' +
      '<button type="button" class="yus-orc-btn" data-copy-code="' + esc(codes[0] || item.id) + '">' +
      (codes.length ? 'نسخ الرمز المرتبط (' + esc(codes[0]) + ')' : 'نسخ مرجع السجل') +
      '</button></div></div>';
    return html;
  }

  function noteDraftFor(item) {
    if (ui.noteDrafts && Object.prototype.hasOwnProperty.call(ui.noteDrafts, item.id)) return ui.noteDrafts[item.id];
    var meta = itemMeta(ui.model.state, item.id);
    return meta.note || "";
  }

  function drawerControlsHtml(item) {
    var state = ui.model.state;
    var meta = itemMeta(state, item.id);
    var cur = statusOf(item, state);
    var opts = statusOptionsFor(item.kind);
    var html = '<div class="yus-orc-section"><h4>الحالة</h4><div class="yus-orc-row-actions">' +
      '<select class="yus-orc-select" id="yusOrcStatusSelect" aria-label="تغيير حالة السجل">' +
      opts.map(function (o) { return '<option value="' + esc(o) + '"' + (o === cur ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join("") +
      '</select>' +
      '<span class="yus-orc-saved-hint" id="yusOrcStatusHint">' +
      (meta.status ? 'آخر تحديث: ' + esc(fmtTs(meta.updatedAt || meta.readAt)) : 'الحالة الافتراضية') +
      '</span></div></div>';

    html += '<div class="yus-orc-section"><h4>ملاحظة داخلية (خاصة بالمالك)</h4>' +
      '<textarea id="yusOrcNoteInput" placeholder="اكتب ملاحظة داخلية عن هذا السجل...">' + esc(noteDraftFor(item)) + '</textarea>' +
      '<div class="yus-orc-row-actions">' +
      '<button type="button" class="yus-orc-btn yus-orc-btn-primary" id="yusOrcSaveNoteBtn">حفظ الملاحظة</button>' +
      '<span class="yus-orc-saved-hint" id="yusOrcNoteHint">' +
      (meta.noteUpdatedAt ? 'آخر حفظ: ' + esc(fmtTs(meta.noteUpdatedAt)) : '') +
      '</span></div></div>';
    return html;
  }

  function parentLinksHtml(item) {
    var index = ui.model.index;
    var linkedCodes = Object.create(null);
    (item.children || []).forEach(function (c) { linkedCodes[c.code] = true; });
    var candidates = index.students.filter(function (s) { return !linkedCodes[s.code]; });

    var html = '<div class="yus-orc-section"><h4>ربط الأبناء ببطاقات ST_</h4>';
    if (item.children && item.children.length) {
      html += '<div class="yus-orc-codes" style="margin-bottom:8px;">' + item.children.map(function (c) {
        var manual = !!(c.manual && item.manualLinks && item.manualLinks.indexOf(c.id) !== -1);
        return '<span class="yus-orc-code-chip">' + esc(c.code) + '</span>' +
          (c.name ? '<span class="yus-orc-muted">' + esc(c.name) + '</span>' : '') +
          (manual ? '<button type="button" class="yus-orc-mini-btn" data-unlink-student="' + esc(c.id) + '">فك الربط</button>' : '');
      }).join(" ") + '</div>';
    }
    if (candidates.length) {
      html += '<div class="yus-orc-row-actions">' +
        '<select class="yus-orc-select" id="yusOrcParentStudentSelect" aria-label="اختيار طالب للربط">' +
        '<option value="">اختر طالبًا...</option>' +
        candidates.map(function (s) {
          var val = s.id || s.code;
          return '<option value="' + esc(val) + '">' + esc(s.name + (s.grade ? " — " + s.grade : "") + (s.schoolName ? " — " + s.schoolName : "") + " (" + s.code + ")") + '</option>';
        }).join("") +
        '</select>' +
        '<button type="button" class="yus-orc-btn" id="yusOrcParentLinkBtn">ربط الطالب</button></div>';
    } else if (!item.children || !item.children.length) {
      html += '<div class="yus-orc-muted">لا يوجد طلاب مسجلون في لوحة المدارس لربطهم حاليًا.</div>';
    }
    html += '</div>';
    return html;
  }

  function renderRecordDrawer(item) {
    var fields = [];
    var fullText = "";
    var fullTextTitle = "";
    var extraHtml = "";

    if (item.kind === "visitor") {
      fields = [
        ["الاسم", item.name],
        ["النشاط", item.activity],
        ["الصفحة/السلسلة", item.page],
        ["المصدر/الجهاز", item.device],
        ["المدرسة", schoolDisplay(item)],
        ["الوقت والتاريخ", item.dateLabel],
        ["مرجع السجل", item.id]
      ];
      if (item.message && item.message !== "—") { fullTextTitle = "تفاصيل النشاط"; fullText = item.message; }
    } else if (item.kind === "parent") {
      var idParts = [];
      if (item.parentRef && item.parentRef !== "—") idParts.push("المعرّف: " + item.parentRef);
      if (item.phone && item.phone !== "—") idParts.push("الجوال: " + item.phone);
      fields = [
        ["ولي الأمر", item.name],
        ["المعرّف/الجوال", idParts.join(" — ") || "—"],
        ["الأبناء (ST_)", (item.children || []).map(function (c) { return c.code + (c.name ? " — " + c.name : ""); }).join("، ") || "—"],
        ["المدرسة (SC_)", schoolDisplay(item)],
        ["آخر دخول", item.dateLabel],
        ["عدد الجلسات", String(item.sessions || (item.events || []).length)],
        ["مرجع السجل", item.id]
      ];
      if (item.events && item.events.length) {
        extraHtml += '<div class="yus-orc-section"><h4>سجل الجلسات</h4><ul class="yus-orc-history">' +
          item.events.map(function (e) {
            return '<li><strong>' + esc(e.label || "—") + '</strong> — ' + esc(e.details || "دخول ولي أمر") +
              (e.studentName ? ' — الطالب: ' + esc(e.studentName) : '') +
              (e.schoolName ? ' — ' + esc(e.schoolName) : '') + '</li>';
          }).join("") + '</ul></div>';
      }
    } else if (item.kind === "suggestion") {
      fields = [
        ["المرسل", item.name],
        ["التصنيف", item.category],
        ["التاريخ", item.dateLabel],
        ["مرجع السجل", item.id]
      ];
      fullTextTitle = "نص الاقتراح";
      fullText = item.text;
    } else if (item.kind === "schoolMsg") {
      fields = [
        ["المرسل", item.name],
        ["الصفة", item.roleLabel || "—"],
        ["المدرسة", schoolDisplay(item)],
        ["الموضوع", item.subject || "—"],
        ["التاريخ", item.dateLabel],
        ["مرجع السجل", item.id]
      ];
      fullTextTitle = "نص الرسالة";
      fullText = item.text;
    } else if (item.kind === "publisherMsg") {
      fields = [
        ["المرسل", item.name],
        ["الصفة", item.roleLabel || "—"],
        ["الجوال", item.phone || "—"],
        ["الموضوع", item.subject || "—"],
        ["التاريخ", item.dateLabel],
        ["مرجع السجل", item.id]
      ];
      fullTextTitle = "نص الرسالة";
      fullText = item.text;
    }

    var html = '<div class="yus-orc-drawer-head">' +
      '<div><h3 id="yusOrcDrawerTitle">' + esc(KIND_TITLES[item.kind] || "معاينة السجل") + '</h3>' +
      '<div class="yus-orc-muted">' + esc(item.name || "") + (item.demo ? ' <span class="yus-orc-demo-badge">تجريبي</span>' : '') + '</div></div>' +
      '<button type="button" class="yus-orc-btn" data-drawer-close="1" aria-label="إغلاق المعاينة">إغلاق ✕</button>' +
      '</div><div class="yus-orc-drawer-body">';

    if (item.demo) {
      html += '<div class="yus-orc-notice" style="margin:0 0 10px;"><p>هذا سجل تجريبي توضيحي وليس بيانات حقيقية.</p></div>';
    }
    html += fieldListHtml(fields);
    if (fullText) {
      html += '<div class="yus-orc-section"><h4>' + esc(fullTextTitle) + '</h4><div class="yus-orc-fulltext">' + esc(fullText) + '</div></div>';
    }
    html += codesSectionHtml(item);
    if (item.kind === "parent") html += parentLinksHtml(item);
    html += extraHtml;
    html += drawerControlsHtml(item);
    html += '</div>';
    return html;
  }

  function renderCardDrawer(card) {
    var t = CARD_TYPES[card.type] || { label: card.type, cls: "sc" };
    var html = '<div class="yus-orc-drawer-head">' +
      '<div><h3 id="yusOrcDrawerTitle">' + esc(KIND_TITLES.card) + ' — ' + esc(card.code) + '</h3>' +
      '<div class="yus-orc-muted"><span class="yus-orc-type yus-orc-type-' + t.cls + '">' + esc(card.type) + ' — ' + esc(t.label) + '</span>' +
      (card.demo ? ' <span class="yus-orc-demo-badge">تجريبي</span>' : '') +
      (card.linked ? ' <span class="yus-orc-linked">مرتبط بسجل</span>' : '') + '</div></div>' +
      '<button type="button" class="yus-orc-btn" data-drawer-close="1" aria-label="إغلاق المعاينة">إغلاق ✕</button>' +
      '</div><div class="yus-orc-drawer-body">';

    if (card.demo) {
      html += '<div class="yus-orc-notice" style="margin:0 0 10px;"><p>هذه بطاقة تجريبية توضيحية وليست بيانات حقيقية.</p></div>';
    }
    html += fieldListHtml((card.fields || []).map(function (f) { return [f.label, f.value]; }));
    html += '<div class="yus-orc-section"><h4>الرمز</h4><div class="yus-orc-codes">' +
      '<button type="button" class="yus-orc-code-btn" data-copy-code="' + esc(card.code) + '"><code>' + esc(card.code) + '</code> نسخ</button>' +
      '</div><div class="yus-orc-row-actions">' +
      '<button type="button" class="yus-orc-btn yus-orc-btn-primary" data-copy-code="' + esc(card.code) + '">نسخ الرمز المرتبط (' + esc(card.code) + ')</button>' +
      '</div></div>';
    html += '</div>';
    return html;
  }

  function renderDrawer() {
    var refs = ui.shell;
    if (!refs) return;
    var item = ui.selectedCard ? findCard(ui.selectedCard) : findRecord(ui.selectedId);
    if (!item) {
      refs.drawer.hidden = true;
      refs.drawerBackdrop.hidden = true;
      refs.overlay.classList.remove("has-drawer");
      return;
    }
    refs.drawer.hidden = false;
    refs.drawerBackdrop.hidden = false;
    refs.overlay.classList.add("has-drawer");
    refs.drawer.innerHTML = item.kind === "card" ? renderCardDrawer(item) : renderRecordDrawer(item);
  }

  function openDrawer() {
    renderDrawer();
    try {
      var btn = ui.shell.drawer.querySelector("[data-drawer-close]");
      if (btn) btn.focus();
    } catch (e) {}
  }

  function captureNoteDraft() {
    if (!ui.shell || ui.shell.drawer.hidden) return;
    var ta = doc.getElementById("yusOrcNoteInput");
    if (!ta) return;
    var id = ui.selectedId;
    if (!id) return;
    var meta = itemMeta(ui.model.state, id);
    var val = String(ta.value || "");
    if (val !== (meta.note || "")) ui.noteDrafts[id] = val;
    else delete ui.noteDrafts[id];
  }

  function closeDrawer() {
    captureNoteDraft();
    ui.selectedId = null;
    ui.selectedCard = null;
    if (!ui.shell) return;
    ui.shell.drawer.hidden = true;
    ui.shell.drawerBackdrop.hidden = true;
    ui.shell.overlay.classList.remove("has-drawer");
  }

  function openRecordPreview(id) {
    var item = findRecord(id);
    if (!item) return;
    ui.selectedId = id;
    ui.selectedCard = null;
    if (!item.demo) {
      var meta = itemMeta(ui.model.state, id);
      if (!meta.readAt) {
        patchItemMeta(id, { readAt: Date.now() });
        refreshModel();
        var bodyScroll = ui.shell ? ui.shell.body.scrollTop : 0;
        renderTabs();
        renderBody();
        if (ui.shell) ui.shell.body.scrollTop = bodyScroll;
      }
    }
    openDrawer();
  }

  function openCardPreview(code) {
    if (!findCard(code)) return;
    ui.selectedId = null;
    ui.selectedCard = code;
    openDrawer();
  }

  /* ------------------------------------------------------------------ */
  /* التنبيهات والنسخ                                                      */
  /* ------------------------------------------------------------------ */

  function toast(msg) {
    var refs = ui.shell;
    if (!refs) return;
    refs.toast.textContent = msg;
    refs.toast.hidden = false;
    if (ui.toastTimer) clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(function () {
      if (refs.toast) refs.toast.hidden = true;
    }, 2600);
  }

  function copyText(text) {
    if (!text) return;
    var done = function () { toast("تم نسخ الرمز: " + text); };
    var fail = function () { toast("لم يتمكن المتصفح من النسخ — الرمز: " + text); };
    try {
      if (global.navigator && global.navigator.clipboard && typeof global.navigator.clipboard.writeText === "function") {
        global.navigator.clipboard.writeText(String(text)).then(done, function () {
          if (legacyCopy(String(text))) done(); else fail();
        });
        return;
      }
    } catch (e) {}
    if (legacyCopy(String(text))) done(); else fail();
  }

  function legacyCopy(text) {
    try {
      var ta = doc.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:-1000px;left:-1000px;opacity:0;";
      doc.body.appendChild(ta);
      ta.select();
      if (ta.setSelectionRange) ta.setSelectionRange(0, text.length);
      var ok = false;
      try { ok = !!(doc.execCommand && doc.execCommand("copy")); } catch (e2) { ok = false; }
      if (ta.parentNode) ta.parentNode.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  /* ------------------------------------------------------------------ */
  /* تعديل الحالة / الملاحظة / الربط (في المفتاح الخاص فقط)                 */
  /* ------------------------------------------------------------------ */

  function saveStatus(value) {
    var id = ui.selectedId;
    if (!id) return;
    var item = findRecord(id);
    if (!item) return;
    var opts = statusOptionsFor(item.kind);
    if (opts.indexOf(value) === -1) return;
    captureNoteDraft();
    patchItemMeta(id, { status: value });
    refreshModel();
    renderTabs();
    renderBody();
    renderDrawer();
    toast("تم تحديث الحالة إلى: " + value);
  }

  function saveNote() {
    var id = ui.selectedId;
    if (!id) return;
    var ta = doc.getElementById("yusOrcNoteInput");
    var val = ta ? String(ta.value || "").trim() : "";
    patchItemMeta(id, { note: val, noteUpdatedAt: Date.now() });
    if (ui.noteDrafts) delete ui.noteDrafts[id];
    refreshModel();
    renderDrawer();
    toast(val ? "تم حفظ الملاحظة الداخلية" : "تم مسح الملاحظة الداخلية");
  }

  function linkParentStudent() {
    var id = ui.selectedId;
    var item = findRecord(id);
    if (!item || item.kind !== "parent") return;
    var sel = doc.getElementById("yusOrcParentStudentSelect");
    var sid = sel ? String(sel.value || "") : "";
    if (!sid) { toast("اختر طالبًا أولًا"); return; }
    var st = ui.model.index.byId.student[sid] || null;
    if (!st) {
      var all = ui.model.index.students;
      for (var i = 0; i < all.length; i++) { if (all[i].code === sid || all[i].id === sid) { st = all[i]; break; } }
    }
    if (!st) { toast("الطالب المحدد غير موجود"); return; }
    var storeId = st.id || st.code;
    var links = (item.manualLinks || []).slice();
    if (links.indexOf(storeId) === -1) links.push(storeId);
    setLinks(item.id, links);
    refreshModel();
    renderBody();
    renderDrawer();
    toast("تم ربط الطالب (" + st.code + ")");
  }

  function unlinkParentStudent(studentRef) {
    var id = ui.selectedId;
    var item = findRecord(id);
    if (!item || item.kind !== "parent") return;
    var links = (item.manualLinks || []).filter(function (x) { return x !== studentRef; });
    setLinks(item.id, links);
    refreshModel();
    renderBody();
    renderDrawer();
    toast("تم فك ربط الطالب");
  }

  /* ------------------------------------------------------------------ */
  /* التصدير (CSV / JSON)                                                  */
  /* ------------------------------------------------------------------ */

  function csvCell(v) {
    var s = String(v == null ? "" : v).replace(/\r?\n/g, " ");
    if (/[",;]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function cleanRecordForExport(model, it) {
    var state = model.state;
    if (it.kind === "card") {
      var fieldsMap = {};
      (it.fields || []).forEach(function (f) { fieldsMap[f.label] = f.value; });
      return {
        kind: "card",
        type: it.type,
        typeLabel: it.typeLabel,
        code: it.code,
        title: it.title,
        meta: it.meta,
        linked: !!it.linked,
        demo: !!it.demo,
        fields: fieldsMap
      };
    }
    var meta = itemMeta(state, it.id);
    var out = {
      id: it.id,
      tab: it.tab,
      kind: it.typeLabel,
      name: it.name
    };
    if (it.kind === "visitor") {
      out.activity = it.activity;
      out.message = it.message;
      out.page = it.page;
      out.device = it.device;
    } else if (it.kind === "parent") {
      out.parentRef = it.parentRef;
      out.phone = it.phone;
      out.children = (it.children || []).map(function (c) { return c.code; });
      out.sessions = it.sessions || 0;
      out.history = (it.events || []).map(function (e) { return { label: e.label, details: e.details, studentName: e.studentName }; });
    } else if (it.kind === "suggestion") {
      out.category = it.category;
      out.text = it.text;
    } else if (it.kind === "schoolMsg") {
      out.subject = it.subject;
      out.text = it.text;
      out.schoolName = it.schoolName;
      out.schoolCode = it.schoolCode;
    } else if (it.kind === "publisherMsg") {
      out.roleLabel = it.roleLabel;
      out.phone = it.phone;
      out.subject = it.subject;
      out.text = it.text;
    }
    out.school = schoolDisplay(it);
    out.codes = (it.codes || []).slice();
    out.date = it.dateLabel;
    out.dateKey = it.dateKey;
    out.status = statusOf(it, state);
    out.unread = isUnread(it, state);
    out.internalNote = meta.note || "";
    out.demo = !!it.demo;
    return out;
  }

  function csvTableFor(model, tabId, items) {
    var state = model.state;
    function metaOf(it) { return itemMeta(state, it.id); }
    if (tabId === "visitors") {
      return {
        headers: ["المعرّف", "الزائر", "النشاط", "التفاصيل", "الصفحة/السلسلة", "المصدر/الجهاز", "المدرسة", "الوقت والتاريخ", "الحالة", "ملاحظة داخلية", "تجريبي"],
        rows: items.map(function (it) {
          return [it.id, it.name, it.activity, it.message, it.page, it.device, schoolDisplay(it), it.dateLabel, statusOf(it, state), metaOf(it).note || "", it.demo ? "نعم" : "لا"];
        })
      };
    }
    if (tabId === "parents") {
      return {
        headers: ["المعرّف", "ولي الأمر", "المعرّف/الجوال", "الأبناء (ST_)", "المدرسة (SC_)", "آخر دخول", "عدد الجلسات", "الحالة", "ملاحظة داخلية", "تجريبي"],
        rows: items.map(function (it) {
          var idParts = [];
          if (it.parentRef && it.parentRef !== "—") idParts.push("المعرّف: " + it.parentRef);
          if (it.phone && it.phone !== "—") idParts.push("الجوال: " + it.phone);
          return [
            it.id, it.name, idParts.join(" — "),
            (it.children || []).map(function (c) { return c.code; }).join(" | "),
            schoolDisplay(it), it.dateLabel, it.sessions || 0, statusOf(it, state), metaOf(it).note || "", it.demo ? "نعم" : "لا"
          ];
        })
      };
    }
    if (tabId === "suggestions") {
      return {
        headers: ["المعرّف", "المرسل", "التصنيف", "نص الاقتراح", "التاريخ", "الحالة", "ملاحظة داخلية", "تجريبي"],
        rows: items.map(function (it) {
          return [it.id, it.name, it.category, it.text, it.dateLabel, statusOf(it, state), metaOf(it).note || "", it.demo ? "نعم" : "لا"];
        })
      };
    }
    if (tabId === "schoolMsgs") {
      return {
        headers: ["المعرّف", "المرسل", "الصفة", "المدرسة", "رمز المدرسة", "الموضوع", "نص الرسالة", "التاريخ", "الحالة", "ملاحظة داخلية", "تجريبي"],
        rows: items.map(function (it) {
          return [
            it.id, it.name, it.roleLabel || "", it.schoolName || "", it.schoolCode || "", it.subject || "", it.text,
            it.dateLabel, statusOf(it, state), metaOf(it).note || "", it.demo ? "نعم" : "لا"
          ];
        })
      };
    }
    if (tabId === "publisherMsgs") {
      return {
        headers: ["المعرّف", "المرسل", "الصفة", "الجوال", "الموضوع", "نص الرسالة", "التاريخ", "حالة الرد", "ملاحظة داخلية", "تجريبي"],
        rows: items.map(function (it) {
          return [
            it.id, it.name, it.roleLabel || "", it.phone || "", it.subject || "", it.text,
            it.dateLabel, statusOf(it, state), metaOf(it).note || "", it.demo ? "نعم" : "لا"
          ];
        })
      };
    }
    return {
      headers: ["النوع", "الرمز", "الاسم", "تفاصيل", "مرتبط بسجل", "تجريبي"],
      rows: items.map(function (it) {
        return [
          it.typeLabel || it.type, it.code, it.title,
          (it.fields || []).map(function (f) { return f.label + ": " + f.value; }).join(" | "),
          it.linked ? "نعم" : "لا", it.demo ? "نعم" : "لا"
        ];
      })
    };
  }

  function exportModel(model, tabId, format, filters) {
    var valid = TAB_DEFS.some(function (t) { return t.id === tabId; });
    if (!valid) tabId = "visitors";
    var items = filterItems(model, tabId, filters || {});
    if (format === "json") {
      return JSON.stringify({
        tab: tabId,
        context: model.ctx.mode,
        school: model.ctx.schoolName || null,
        exportedAt: new Date().toISOString(),
        count: items.length,
        items: items.map(function (it) { return cleanRecordForExport(model, it); })
      }, null, 2);
    }
    var table = csvTableFor(model, tabId, items);
    var lines = [table.headers.map(csvCell).join(",")];
    table.rows.forEach(function (r) { lines.push(r.map(csvCell).join(",")); });
    return "\uFEFF" + lines.join("\r\n");
  }

  function downloadFile(filename, content, mime) {
    try {
      if (!global.Blob || !global.URL || typeof global.URL.createObjectURL !== "function") return false;
      var blob = new global.Blob([content], { type: mime });
      var url = global.URL.createObjectURL(blob);
      var a = doc.createElement("a");
      a.href = url;
      a.download = filename;
      a.style.display = "none";
      doc.body.appendChild(a);
      a.click();
      setTimeout(function () {
        try { if (a.parentNode) a.parentNode.removeChild(a); } catch (e) {}
        try { global.URL.revokeObjectURL(url); } catch (e2) {}
      }, 900);
      return true;
    } catch (e) {
      return false;
    }
  }

  function exportCurrent(format) {
    var tabId = ui.activeTab;
    var content = exportModel(ui.model, tabId, format, ui.filters);
    var ext = format === "json" ? "json" : "csv";
    var mime = format === "json" ? "application/json;charset=utf-8" : "text/csv;charset=utf-8";
    var stamp = dateKeyOf(Date.now()) || "export";
    var filename = "yusatirun_records_" + tabId + "_" + stamp + "." + ext;
    var count = filteredItems(tabId).length;
    if (downloadFile(filename, content, mime)) toast("تم تجهيز التصدير: " + filename + " (" + count + " عنصر)");
    else toast("تعذر تنزيل الملف في هذا المتصفح — يمكن استخدام getExport('" + tabId + "','" + format + "')");
  }

  /* ------------------------------------------------------------------ */
  /* بناء النافذة الداخلية وربط الأحداث                                     */
  /* ------------------------------------------------------------------ */

  function initShell() {
    if (ui.shell) return ui.shell;
    if (!doc || !doc.body) return null;

    var overlay = doc.createElement("div");
    overlay.id = "yusOrcOverlay";
    overlay.setAttribute("aria-hidden", "true");
    overlay.innerHTML =
      '<div class="yus-orc-backdrop" data-orc-backdrop="1"></div>' +
      '<div class="yus-orc-panel" role="dialog" aria-modal="true" aria-labelledby="yusOrcTitle">' +
        '<header class="yus-orc-head">' +
          '<div>' +
            '<h2 id="yusOrcTitle">مركز السجلات والبطاقات</h2>' +
            '<p>التحكم بالزوار وأولياء الأمور والطلاب — نافذة داخلية مستقلة</p>' +
          '</div>' +
          '<div class="yus-orc-head-actions">' +
            '<span class="yus-orc-ctx-badge" id="yusOrcCtxBadge">سياق: المالك — جميع المدارس</span>' +
            '<button type="button" class="yus-orc-btn yus-orc-btn-close" id="yusOrcCloseBtn" aria-label="إغلاق النافذة">إغلاق ✕</button>' +
          '</div>' +
        '</header>' +
        '<nav class="yus-orc-tabs" role="tablist" aria-label="تبويبات مركز السجلات" id="yusOrcTabs"></nav>' +
        '<div class="yus-orc-toolbar" role="search">' +
          '<input type="search" class="yus-orc-search" id="yusOrcSearch" placeholder="بحث داخلي: الرمز، الاسم، المدرسة، التاريخ، الحالة..." aria-label="بحث داخلي في السجلات" autocomplete="off" />' +
          '<select class="yus-orc-select" id="yusOrcStatusFilter" aria-label="تصفية حسب الحالة أو النوع"></select>' +
          '<input type="date" class="yus-orc-date" id="yusOrcDateFilter" aria-label="تصفية حسب التاريخ" />' +
          '<button type="button" class="yus-orc-btn" id="yusOrcClearFilter">مسح الفلاتر</button>' +
          '<span class="yus-orc-spacer"></span>' +
          '<button type="button" class="yus-orc-btn" id="yusOrcExportCsv">تصدير CSV</button>' +
          '<button type="button" class="yus-orc-btn" id="yusOrcExportJson">تصدير JSON</button>' +
        '</div>' +
        '<div class="yus-orc-notice" id="yusOrcNotice" hidden></div>' +
        '<div class="yus-orc-body" id="yusOrcBody"></div>' +
        '<footer class="yus-orc-foot" id="yusOrcFoot"></footer>' +
      '</div>' +
      '<div class="yus-orc-drawer-backdrop" id="yusOrcDrawerBackdrop" hidden></div>' +
      '<aside class="yus-orc-drawer" id="yusOrcDrawer" aria-label="معاينة السجل" hidden></aside>' +
      '<div class="yus-orc-toast" id="yusOrcToast" role="status" aria-live="polite" hidden></div>';

    doc.body.appendChild(overlay);

    var refs = {
      overlay: overlay,
      backdrop: overlay.querySelector('[data-orc-backdrop="1"]'),
      panel: overlay.querySelector(".yus-orc-panel"),
      ctxBadge: overlay.querySelector("#yusOrcCtxBadge"),
      closeBtn: overlay.querySelector("#yusOrcCloseBtn"),
      tabs: overlay.querySelector("#yusOrcTabs"),
      search: overlay.querySelector("#yusOrcSearch"),
      status: overlay.querySelector("#yusOrcStatusFilter"),
      date: overlay.querySelector("#yusOrcDateFilter"),
      clearBtn: overlay.querySelector("#yusOrcClearFilter"),
      exportCsv: overlay.querySelector("#yusOrcExportCsv"),
      exportJson: overlay.querySelector("#yusOrcExportJson"),
      notice: overlay.querySelector("#yusOrcNotice"),
      body: overlay.querySelector("#yusOrcBody"),
      foot: overlay.querySelector("#yusOrcFoot"),
      drawer: overlay.querySelector("#yusOrcDrawer"),
      drawerBackdrop: overlay.querySelector("#yusOrcDrawerBackdrop"),
      toast: overlay.querySelector("#yusOrcToast")
    };
    ui.shell = refs;

    refs.backdrop.addEventListener("click", function () {
      if (ui.selectedId || ui.selectedCard) closeDrawer();
      else closePanel();
    });
    refs.closeBtn.addEventListener("click", closePanel);
    refs.drawerBackdrop.addEventListener("click", closeDrawer);

    refs.tabs.addEventListener("click", function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest("[data-tab]") : null;
      if (t) switchTab(t.getAttribute("data-tab"));
    });

    refs.search.addEventListener("input", function () {
      ui.filters.q = refs.search.value || "";
      renderBody();
    });
    refs.status.addEventListener("change", function () {
      ui.filters.status = refs.status.value || "";
      renderBody();
    });
    refs.date.addEventListener("change", function () {
      ui.filters.date = refs.date.value || "";
      renderBody();
    });
    refs.clearBtn.addEventListener("click", function () {
      ui.filters = { q: "", status: "", date: "" };
      syncToolbar(true);
      renderBody();
    });
    refs.exportCsv.addEventListener("click", function () { exportCurrent("csv"); });
    refs.exportJson.addEventListener("click", function () { exportCurrent("json"); });

    refs.body.addEventListener("click", function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      var copyBtn = t.closest("[data-copy-code]");
      if (copyBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        copyText(copyBtn.getAttribute("data-copy-code"));
        return;
      }
      var card = t.closest("[data-card-code]");
      if (card) { openCardPreview(card.getAttribute("data-card-code")); return; }
      var row = t.closest("tr[data-id]");
      if (row) { openRecordPreview(row.getAttribute("data-id")); }
    });

    refs.body.addEventListener("keydown", function (ev) {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      var t = ev.target;
      if (!t || !t.matches) return;
      if (t.matches("tr[data-id]")) {
        ev.preventDefault();
        openRecordPreview(t.getAttribute("data-id"));
      } else if (t.matches("[data-card-code]")) {
        ev.preventDefault();
        openCardPreview(t.getAttribute("data-card-code"));
      }
    });

    refs.drawer.addEventListener("click", function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      var copyBtn = t.closest("[data-copy-code]");
      if (copyBtn) {
        ev.preventDefault();
        copyText(copyBtn.getAttribute("data-copy-code"));
        return;
      }
      if (t.closest("[data-drawer-close]")) { closeDrawer(); return; }
      if (t.closest("#yusOrcSaveNoteBtn")) { saveNote(); return; }
      var unlink = t.closest("[data-unlink-student]");
      if (unlink) { unlinkParentStudent(unlink.getAttribute("data-unlink-student")); return; }
      if (t.closest("#yusOrcParentLinkBtn")) { linkParentStudent(); }
    });

    refs.drawer.addEventListener("change", function (ev) {
      if (ev.target && ev.target.id === "yusOrcStatusSelect") {
        saveStatus(String(ev.target.value || ""));
      }
    });

    refs.drawer.addEventListener("input", function (ev) {
      if (ev.target && ev.target.id === "yusOrcNoteInput" && ui.selectedId) {
        var meta = itemMeta(ui.model.state, ui.selectedId);
        var v = String(ev.target.value || "");
        if (v !== (meta.note || "")) ui.noteDrafts[ui.selectedId] = v;
        else delete ui.noteDrafts[ui.selectedId];
      }
    });

    return refs;
  }

  function switchTab(tabId) {
    var exists = TAB_DEFS.some(function (t) { return t.id === tabId; });
    if (!exists) return;
    ui.activeTab = tabId;
    ui.filters.status = "";
    if (ui.selectedId || ui.selectedCard) {
      ui.selectedId = null;
      ui.selectedCard = null;
      ui.shell.drawer.hidden = true;
      ui.shell.drawerBackdrop.hidden = true;
      ui.shell.overlay.classList.remove("has-drawer");
    }
    renderTabs();
    syncToolbar(true);
    renderBody();
    ui.shell.body.scrollTop = 0;
  }

  function openPanel(opts) {
    opts = opts || {};
    var ctxInput = {
      mode: opts.mode === "principal" ? "principal" : "owner",
      schoolId: opts.schoolId,
      schoolName: opts.schoolName
    };
    var refs = initShell();
    if (!refs) return null;

    ui.ctx = ctxInput;
    ui.model = buildModel(ctxInput);
    ui.ctx = {
      mode: ui.model.ctx.mode,
      schoolId: ui.model.ctx.schoolId,
      schoolName: ui.model.ctx.schoolName,
      schoolCode: ui.model.ctx.schoolCode
    };
    ui.activeTab = "visitors";
    ui.filters = { q: "", status: "", date: "" };
    ui.selectedId = null;
    ui.selectedCard = null;
    ui.noteDrafts = {};
    var wasOpen = ui.open;
    ui.open = true;
    ui.lastFocus = doc.activeElement;

    var ctxLabel;
    if (ui.model.ctx.mode === "principal") {
      var who = ui.model.ctx.schoolName || "غير محددة";
      if (ui.model.ctx.schoolCode) who += " (" + ui.model.ctx.schoolCode + ")";
      else if (!ui.model.ctx.schoolName && ui.model.ctx.schoolId) who = ui.model.ctx.schoolId;
      ctxLabel = "سياق: مدير مدرسة — " + who;
    } else {
      ctxLabel = "سياق: المالك — جميع المدارس";
    }
    refs.ctxBadge.textContent = ctxLabel;

    if (!wasOpen) ui.prevBodyOverflow = doc.body.style.overflow || "";
    doc.body.style.overflow = "hidden";

    refs.drawer.hidden = true;
    refs.drawerBackdrop.hidden = true;
    refs.overlay.classList.remove("has-drawer");
    refs.overlay.classList.add("is-open");
    refs.overlay.setAttribute("aria-hidden", "false");
    refs.toast.hidden = true;

    renderTabs();
    syncToolbar(true);
    renderBody();

    try { refs.closeBtn.focus(); } catch (e) {}
    return true;
  }

  function closePanel() {
    if (!ui.open) return;
    ui.open = false;
    ui.selectedId = null;
    ui.selectedCard = null;
    ui.noteDrafts = {};
    var refs = ui.shell;
    if (refs) {
      refs.overlay.classList.remove("is-open");
      refs.overlay.classList.remove("has-drawer");
      refs.overlay.setAttribute("aria-hidden", "true");
      refs.drawer.hidden = true;
      refs.drawerBackdrop.hidden = true;
      refs.toast.hidden = true;
    }
    if (doc && doc.body) doc.body.style.overflow = ui.prevBodyOverflow || "";
    var lf = ui.lastFocus;
    ui.lastFocus = null;
    if (lf && typeof lf.focus === "function" && doc.contains(lf)) {
      try { lf.focus(); } catch (e) {}
    }
  }

  /* ------------------------------------------------------------------ */
  /* ربط المربع الرابع في لوحة المالك (بدون تغيير شكله أو رابطه)             */
  /* ------------------------------------------------------------------ */

  function bindOwnerDashboard() {
    if (!doc || !doc.querySelectorAll) return;
    var links = Array.prototype.slice.call(doc.querySelectorAll("a.main-dash-box"));
    links.forEach(function (a) {
      if (a.__yusOrcBound) return;
      var href = a.getAttribute("href") || "";
      var txt = a.textContent || "";
      var isRecordsBox = /(^|\/)owner_records\.html(\?|#|$)/.test(href) ||
        (txt.indexOf("التحكم بالزوار") !== -1 && txt.indexOf("أولياء الأمور") !== -1);
      if (!isRecordsBox) return;
      a.__yusOrcBound = true;
      a.addEventListener("click", function (ev) {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button === 1) return;
        ev.preventDefault();
        openPanel({ mode: "owner" });
      });
    });
  }

  function handleEscape(ev) {
    if (!ui.open) return;
    if (ev.key === "Escape") {
      if (ui.selectedId || ui.selectedCard) {
        ev.preventDefault();
        closeDrawer();
      } else {
        ev.preventDefault();
        closePanel();
      }
    }
  }

  function init() {
    initShell();
    bindOwnerDashboard();
    doc.addEventListener("keydown", handleEscape);
  }

  /* ------------------------------------------------------------------ */
  /* الواجهة البرمجية العامة (للاستخدام من لوحة المالك أو سياق المدير)       */
  /* ------------------------------------------------------------------ */

  global.YusatirunOwnerRecordsCenter = {
    open: function (opts) { return openPanel(opts || { mode: "owner" }); },
    close: closePanel,
    isOpen: function () { return !!ui.open; },
    refresh: function () {
      if (!ui.open) return;
      refreshModel();
      renderTabs();
      syncToolbar(false);
      renderBody();
      renderDrawer();
    },
    setTab: function (tabId) { if (ui.open) switchTab(tabId); },
    getSnapshot: function (opts) {
      var model = opts ? buildModel(opts) : (ui.model || buildModel({ mode: "owner" }));
      var snap = { ctx: model.ctx, tabs: {} };
      TAB_DEFS.forEach(function (t) {
        snap.tabs[t.id] = (model.tabs[t.id] || []).map(function (it) { return cleanRecordForExport(model, it); });
      });
      return snap;
    },
    getExport: function (tabId, format, opts) {
      opts = opts || {};
      var baseCtx = ui.open && ui.ctx ? ui.ctx : { mode: "owner" };
      var model = buildModel(opts.context || baseCtx);
      return exportModel(model, tabId, format || "json", opts.filters || {});
    },
    storageKeys: KEYS
  };

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", init);
  else init();
  global.addEventListener("load", bindOwnerDashboard);
})(window);
