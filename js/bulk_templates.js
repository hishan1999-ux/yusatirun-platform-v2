/*!
 * قوالب الرفع الجماعي وتنزيل القوالب (CSV): المدارس، المدراء، الأساتذة، الطلاب
 * ملف مساعد مستقل لا يعدل أي مفاتيح قديمة:
 *   - ينشئ القوالب بالأعمدة المحددة فقط (UTF-8 + BOM لدعم العربية في Excel).
 *   - يقرأ ملفات CSV بأمان (BOM، علامات تنصيص، فواصل , ; Tab، أسطر CRLF/LF).
 *   - يتحقق من الصلاحيات والنطاق (المالك / المدير / الأستاذ) لكل قالب.
 *   - يحفظ السجلات الصالحة فقط في المفتاح المتوافق yusatirun_schools_system_v1
 *     دون مسح أو تعديل أي بيانات سابقة، ويستبعد الصفوف المخالفة مع تقرير مفصّل.
 *   - يترك رمز الهوية (SC_ / PR_ / TC_ / ST_) عبر بادئات المعرّفات
 *     (sch_ / tch_ / std_) ومفتاح platform_code فارغًا جاهزًا للعدّاد المركزي لاحقًا.
 *   - يحفظ آخر تقرير رفع في المفتاح yusatirun_bulk_templates_reports_v1 (كتابة فقط).
 */
(function (global) {
  "use strict";

  if (global.YusatirunBulkTemplates) return;

  var doc = global.document;
  var STORE_KEY = "yusatirun_schools_system_v1";
  var REPORT_KEY = "yusatirun_bulk_templates_reports_v1";
  var STYLE_ID = "yusBulkTemplatesStyle";
  var DAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  var PERIODS = [1, 2, 3, 4, 5, 6, 7, 8];

  var STUDENT_EXTRA_HEADERS = [];
  for (var _ei = 1; _ei <= 11; _ei++) STUDENT_EXTRA_HEADERS.push("extra_" + _ei);

  var STUDENT_BASE_HEADERS = [
    "full_name",
    "school_name",
    "teacher_name",
    "grade",
    "section",
    "phone",
    "status"
  ];

  var TEMPLATES = {
    schools: {
      key: "schools",
      codePrefix: "SC",
      labelAr: "المدارس",
      title: "قالب المدارس (SC_)",
      roles: ["owner"],
      headers: ["school_name", "city", "district", "address", "principal_name", "phone", "status", "logo_ref"],
      requiredHeaders: ["school_name", "city", "district", "address", "principal_name", "phone", "status", "logo_ref"],
      fileName: "قالب_المدارس_SC.csv",
      description: "رفع جماعي للمدارس من لوحة المالك فقط. الصورة/الشعار (4×4) يُشار إليها بالمرجع logo_ref ولا تُرفع ضمن ملف الرفع الجماعي. رمز SC_ وplatform_code يُتركان جاهزين للتوليد التلقائي."
    },
    principals: {
      key: "principals",
      codePrefix: "PR",
      labelAr: "المدراء",
      title: "قالب المدراء (PR_)",
      roles: ["owner"],
      headers: ["full_name", "school_name", "phone", "email", "status", "notes"],
      requiredHeaders: ["full_name", "school_name", "phone", "email", "status", "notes"],
      fileName: "قالب_المدراء_PR.csv",
      description: "ربط/تحديث مدير مدرسة قائمة من لوحة المالك فقط. يجب أن تكون المدرسة مضافة مسبقًا (قالب المدارس). رمز PR_ وplatform_code جاهزان للتوليد التلقائي."
    },
    teachers: {
      key: "teachers",
      codePrefix: "TC",
      labelAr: "الأساتذة",
      title: "قالب الأساتذة (TC_)",
      roles: ["principal", "owner"],
      headers: ["full_name", "school_name", "district", "phone", "grades", "series", "sections", "status"],
      requiredHeaders: ["full_name", "school_name", "district", "phone", "grades", "series", "sections", "status"],
      fileName: "قالب_الأساتذة_TC.csv",
      description: "رفع جماعي لأساتذة المدرسة الحالية. يُثبَّت school_name تلقائيًا على مدرسة المدير ويُرفض أي سطر يحاول تجاوز نطاقها. رمز TC_ وplatform_code جاهزان للتوليد التلقائي."
    },
    students: {
      key: "students",
      codePrefix: "ST",
      labelAr: "الطلاب",
      title: "قالب الطلاب (ST_)",
      roles: ["teacher", "principal", "owner"],
      headers: STUDENT_BASE_HEADERS.concat(STUDENT_EXTRA_HEADERS),
      requiredHeaders: STUDENT_BASE_HEADERS.slice(),
      fileName: "قالب_الطلاب_ST.csv",
      description: "رفع جماعي لطلاب الأستاذ الحالي ضمن مدرسته. الأعمدة الأساسية 7: full_name, school_name, teacher_name, grade, section, phone, status مع 11 خانة مرنة extra_1..extra_11 لاستقبال قالب الـ18 خانة كاملًا. رمز ST_ وplatform_code جاهزان للتوليد التلقائي."
    }
  };

  var STATUS_MAP = {
    "active": "نشطة",
    "inactive": "موقوفة",
    "pending": "قيد المراجعة",
    "نشط": "نشطة",
    "نشطة": "نشطة",
    "فعال": "نشطة",
    "فعالة": "نشطة",
    "مفعل": "نشطة",
    "مفعلة": "نشطة",
    "موقوف": "موقوفة",
    "موقوفة": "موقوفة",
    "معطل": "موقوفة",
    "معطلة": "موقوفة",
    "قيد المراجعة": "قيد المراجعة",
    "قيد الانتظار": "قيد الانتظار",
    "مغلق": "مغلقة"
  };

  /* ------------------------------------------------------------------ */
  /* أدوات مساعدة عامة                                                    */
  /* ------------------------------------------------------------------ */

  function norm(v) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim();
  }

  function keyOf(v) {
    return norm(v).toLowerCase();
  }

  function schoolKey(v) {
    return keyOf(v).replace(/^مدرسة\s+/, "");
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function makeId(prefix) {
    return prefix + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  function normalizeStatus(v, fallback) {
    var raw = norm(v);
    if (!raw) return fallback || "نشطة";
    var mapped = STATUS_MAP[raw] || STATUS_MAP[raw.toLowerCase()];
    if (mapped) {
      if (fallback === "نشط" && mapped === "نشطة") return "نشط";
      if (fallback === "نشط" && mapped === "موقوفة") return "موقوف";
      return mapped;
    }
    return raw;
  }

  function validEmail(v) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
  }

  function escHtml(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function csvCell(v) {
    var s = String(v == null ? "" : v);
    return '"' + s.replace(/"/g, '""') + '"';
  }

  /* ------------------------------------------------------------------ */
  /* تعريفات القوالب وتوليد CSV                                           */
  /* ------------------------------------------------------------------ */

  function getTemplateDef(type) {
    return TEMPLATES[type] || null;
  }

  function getHeaders(type) {
    var def = getTemplateDef(type);
    return def ? def.headers.slice() : [];
  }

  function buildTemplateCsv(type) {
    var def = getTemplateDef(type);
    if (!def) throw new Error("نوع القالب غير معروف: " + type);
    return "\uFEFF" + def.headers.map(csvCell).join(",") + "\r\n";
  }

  function downloadTemplate(type, opts) {
    var def = getTemplateDef(type);
    if (!def) return { ok: false, error: "نوع القالب غير معروف: " + type };
    opts = opts || {};
    var fileName = opts.fileName || def.fileName;
    var csv = buildTemplateCsv(type);
    try {
      var blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      var url = URL.createObjectURL(blob);
      var a = doc.createElement("a");
      a.href = url;
      a.download = fileName;
      a.style.display = "none";
      (doc.body || doc.documentElement).appendChild(a);
      a.click();
      if (a.parentNode) a.parentNode.removeChild(a);
      setTimeout(function () {
        try { URL.revokeObjectURL(url); } catch (e) {}
      }, 1000);
    } catch (e) {
      return { ok: false, error: "تعذر تجهيز ملف القالب: " + (e && e.message ? e.message : e) };
    }
    return { ok: true, fileName: fileName, type: type, headers: def.headers.slice(), csv: csv };
  }

  /* ------------------------------------------------------------------ */
  /* قراءة CSV بأمان                                                      */
  /* ------------------------------------------------------------------ */

  function detectDelimiter(text) {
    var firstLine = "";
    var inQ = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (ch === '"') {
        if (inQ && text[i + 1] === '"') { i++; continue; }
        inQ = !inQ;
        continue;
      }
      if (!inQ && (ch === "\n" || ch === "\r")) break;
      firstLine += ch;
    }
    var counts = { ",": 0, ";": 0, "\t": 0 };
    inQ = false;
    for (var j = 0; j < firstLine.length; j++) {
      var c = firstLine[j];
      if (c === '"') {
        if (inQ && firstLine[j + 1] === '"') { j++; continue; }
        inQ = !inQ;
      } else if (!inQ && counts[c] != null) {
        counts[c]++;
      }
    }
    if (counts[";"] > counts[","] && counts[";"] >= counts["\t"]) return ";";
    if (counts["\t"] > counts[","] && counts["\t"] > counts[";"]) return "\t";
    return ",";
  }

  function parseCsv(text) {
    var src = String(text == null ? "" : text).replace(/^\uFEFF/, "");
    var delimiter = detectDelimiter(src);
    var records = [];
    var cells = [];
    var cur = "";
    var inQuotes = false;
    var line = 1;
    var recordLine = 1;

    function pushCell() {
      cells.push(cur.trim());
      cur = "";
    }
    function pushRecord() {
      pushCell();
      var hasValue = false;
      for (var k = 0; k < cells.length; k++) {
        if (cells[k] !== "") { hasValue = true; break; }
      }
      if (hasValue) records.push({ line: recordLine, cells: cells.slice() });
      cells = [];
    }

    for (var i = 0; i < src.length; i++) {
      var ch = src[i];
      var next = src[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          if (ch === "\n") line++;
          else if (ch === "\r") { if (next !== "\n") line++; }
          cur += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delimiter) {
          pushCell();
        } else if (ch === "\n") {
          line++;
          pushRecord();
          recordLine = line;
        } else if (ch === "\r") {
          if (next === "\n") i++;
          line++;
          pushRecord();
          recordLine = line;
        } else {
          cur += ch;
        }
      }
    }
    if (cur.length || cells.length) pushRecord();
    return { delimiter: delimiter, records: records };
  }

  function normalizeHeader(h) {
    return String(h == null ? "" : h)
      .replace(/^\uFEFF/, "")
      .replace(/[\u200B-\u200D\uFEFF]/g, "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "_");
  }
  /* ------------------------------------------------------------------ */
  /* المخزن المتوافق (yusatirun_schools_system_v1) — دون مسح القديم       */
  /* ------------------------------------------------------------------ */

  function emptyStore() {
    return { schools: [], teachers: [], students: [], marks: [], absences: [], rewards: [], schedules: {} };
  }

  function readStore() {
    var raw;
    try {
      raw = localStorage.getItem(STORE_KEY);
    } catch (e) {
      return { ok: false, error: "تعذر الوصول إلى ذاكرة المتصفح." };
    }
    if (!raw) return { ok: true, data: emptyStore(), existed: false };
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return { ok: false, error: "تعذر قراءة بيانات المخزن الحالية — لم يتم تعديلها." };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "بيانات المخزن الحالية غير صالحة — لم يتم تعديلها." };
    }
    var data = Object.assign({}, parsed);
    ["schools", "teachers", "students", "marks", "absences", "rewards"].forEach(function (k) {
      if (!Array.isArray(data[k])) data[k] = [];
    });
    if (!data.schedules || typeof data.schedules !== "object" || Array.isArray(data.schedules)) {
      data.schedules = {};
    }
    return { ok: true, data: data, existed: true };
  }

  function writeStore(data) {
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
  }

  function ensureSchedule(data, schoolId) {
    if (!data.schedules[schoolId]) {
      data.schedules[schoolId] = {};
      DAYS.forEach(function (d) {
        data.schedules[schoolId][d] = {};
        PERIODS.forEach(function (p) {
          data.schedules[schoolId][d][String(p)] = "";
        });
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* الصلاحيات والنطاق                                                    */
  /* ------------------------------------------------------------------ */

  function resolveScope(type, data, context) {
    var def = TEMPLATES[type];
    context = context || {};
    var role = norm(context.role).toLowerCase();
    if (def.roles.indexOf(role) === -1) {
      return {
        ok: false,
        error: "قالب " + def.labelAr + " غير متاح لهذه الصلاحية (" + (role || "بدون دور") + ")."
      };
    }
    if (type === "schools" || type === "principals") {
      return { ok: true, role: role };
    }
    var school = data.schools.find(function (s) {
      return s && s.id === norm(context.schoolId);
    });
    if (!school) {
      return { ok: false, error: "لم يتم تحديد مدرسة صالحة لهذا الرفع." };
    }
    if (type === "teachers") {
      return { ok: true, role: role, school: school };
    }
    var teacher = data.teachers.find(function (t) {
      return t && t.id === norm(context.teacherId) && t.schoolId === school.id;
    });
    if (!teacher) {
      return { ok: false, error: "لم يتم تحديد أستاذ صالح ضمن المدرسة لهذا الرفع." };
    }
    return { ok: true, role: role, school: school, teacher: teacher };
  }

  /* ------------------------------------------------------------------ */
  /* تحليل ملف CSV ومطابقة الأعمدة                                        */
  /* ------------------------------------------------------------------ */

  function analyzeCsv(type, text) {
    var def = TEMPLATES[type];
    var parsed = parseCsv(text);
    var records = parsed.records;
    if (!records.length) {
      return { ok: false, error: "الملف فارغ ولا يحتوي على صف رأس الأعمدة." };
    }
    var header = records[0].cells.map(normalizeHeader);
    var index = {};
    header.forEach(function (h, i) {
      if (h && index[h] == null) index[h] = i;
    });
    var missing = def.requiredHeaders.filter(function (h) {
      return index[h] == null;
    });
    if (missing.length) {
      return {
        ok: false,
        error: "أعمدة مفقودة في الملف: " + missing.join(", "),
        header: header,
        delimiter: parsed.delimiter
      };
    }
    return {
      ok: true,
      header: header,
      index: index,
      rows: records.slice(1),
      delimiter: parsed.delimiter
    };
  }

  /* ------------------------------------------------------------------ */
  /* معالجة الصفوف حسب كل قالب                                            */
  /* ------------------------------------------------------------------ */

  function findSchoolByName(data, name) {
    var k = schoolKey(name);
    if (!k) return null;
    var exact = data.schools.find(function (s) {
      return s && schoolKey(s.schoolName || s.name) === k;
    });
    return exact || null;
  }

  function handleSchoolRow(get, state) {
    var data = state.data;
    var name = norm(get("school_name"));
    if (!name) return { ok: false, reason: "اسم المدرسة (school_name) مطلوب." };
    var sKey = schoolKey(name);
    if (state.seen.schools[sKey]) {
      return { ok: false, reason: "مدرسة مكررة داخل الملف: " + name };
    }
    var dup = data.schools.some(function (s) {
      return s && schoolKey(s.schoolName || s.name) === sKey;
    });
    if (dup) {
      return { ok: false, reason: "مدرسة موجودة مسبقًا بنفس الاسم: " + name };
    }
    var city = norm(get("city"));
    var district = norm(get("district"));
    var address = norm(get("address"));
    var principalName = norm(get("principal_name"));
    var phone = norm(get("phone"));
    var logoRef = norm(get("logo_ref"));
    var school = {
      id: makeId("sch"),
      schoolName: name,
      schoolCity: city,
      city: city,
      district: district,
      schoolAddress: address,
      address: address,
      schoolPhone: phone,
      phone: phone,
      principalName: principalName,
      principalPhone: "",
      principalUsername: "",
      principalPassword: "",
      email: "",
      notes: "",
      status: normalizeStatus(get("status"), "نشطة"),
      logo_ref: logoRef,
      logoRef: logoRef,
      platform_code: "",
      source: "bulk_templates",
      createdAt: nowIso()
    };
    data.schools.push(school);
    ensureSchedule(data, school.id);
    state.seen.schools[sKey] = true;
    return { ok: true, record: school, kind: "school" };
  }

  function handlePrincipalRow(get, state) {
    var data = state.data;
    var fullName = norm(get("full_name"));
    var schoolName = norm(get("school_name"));
    if (!fullName) return { ok: false, reason: "اسم المدير الكامل (full_name) مطلوب." };
    if (!schoolName) return { ok: false, reason: "اسم المدرسة (school_name) مطلوب." };
    var school = findSchoolByName(data, schoolName);
    if (!school) {
      return { ok: false, reason: "المدرسة غير موجودة: " + schoolName + " — أضف المدرسة أولًا عبر قالب المدارس." };
    }
    if (state.seen.principals[school.id]) {
      return { ok: false, reason: "المدير مكرر لنفس المدرسة داخل الملف: " + schoolName };
    }
    var email = norm(get("email"));
    if (email && !validEmail(email)) {
      return { ok: false, reason: "صيغة البريد الإلكتروني غير صالحة: " + email };
    }
    var phone = norm(get("phone"));
    var notes = norm(get("notes"));
    var status = normalizeStatus(get("status"), "نشط");
    school.principalName = fullName;
    if (phone) school.principalPhone = phone;
    school.principalEmail = email;
    school.principalStatus = status;
    school.principalNotes = notes;
    school.principalPlatformCode = "";
    if (school.platform_code == null) school.platform_code = "";
    school.principalUpdatedAt = nowIso();
    if (!school.principalUsername) school.principalUsername = "";
    if (!school.principalPassword) school.principalPassword = "";
    state.seen.principals[school.id] = true;
    return { ok: true, record: school, kind: "principal" };
  }

  function handleTeacherRow(get, state) {
    var data = state.data;
    var school = state.scope.school;
    var fullName = norm(get("full_name"));
    if (!fullName) return { ok: false, reason: "اسم الأستاذ الكامل (full_name) مطلوب." };
    var rowSchool = norm(get("school_name"));
    if (rowSchool && schoolKey(rowSchool) !== schoolKey(school.schoolName)) {
      return {
        ok: false,
        reason: "اسم المدرسة (" + rowSchool + ") لا يطابق مدرسة المدير الحالية (" + school.schoolName + ") — يُمنع تجاوز النطاق."
      };
    }
    var phone = norm(get("phone"));
    var nKey = keyOf(fullName);
    var fileKey = nKey + "|" + phone;
    if (state.seen.teachers[fileKey]) {
      return { ok: false, reason: "أستاذ مكرر داخل الملف: " + fullName };
    }
    var dup = data.teachers.some(function (t) {
      if (!t || t.schoolId !== school.id) return false;
      if (keyOf(t.name || t.fullName) !== nKey) return false;
      var tp = norm(t.phone);
      return !phone || !tp || phone === tp;
    });
    if (dup) {
      return { ok: false, reason: "أستاذ موجود مسبقًا في نفس المدرسة: " + fullName };
    }
    var district = norm(get("district"));
    var grades = norm(get("grades"));
    var series = norm(get("series"));
    var sections = norm(get("sections"));
    var teacher = {
      id: makeId("tch"),
      schoolId: school.id,
      schoolName: school.schoolName,
      name: fullName,
      fullName: fullName,
      phone: phone,
      address: district,
      district: district,
      subject: series,
      grades: grades,
      series: series,
      sections: sections,
      status: normalizeStatus(get("status"), "نشط"),
      username: phone || ("tch_" + Math.random().toString(36).slice(2, 7)),
      password: "1234",
      platform_code: "",
      source: "bulk_templates",
      createdAt: nowIso()
    };
    data.teachers.push(teacher);
    state.seen.teachers[fileKey] = true;
    return { ok: true, record: teacher, kind: "teacher" };
  }

  function handleStudentRow(get, state) {
    var data = state.data;
    var school = state.scope.school;
    var teacher = state.scope.teacher;
    var fullName = norm(get("full_name"));
    if (!fullName) return { ok: false, reason: "اسم الطالب الكامل (full_name) مطلوب." };
    var rowSchool = norm(get("school_name"));
    if (rowSchool && schoolKey(rowSchool) !== schoolKey(school.schoolName)) {
      return {
        ok: false,
        reason: "اسم المدرسة (" + rowSchool + ") لا يطابق مدرسة الأستاذ الحالية (" + school.schoolName + ") — يُمنع تجاوز النطاق."
      };
    }
    var rowTeacher = norm(get("teacher_name"));
    if (rowTeacher && keyOf(rowTeacher) !== keyOf(teacher.name)) {
      return {
        ok: false,
        reason: "اسم الأستاذ (" + rowTeacher + ") لا يطابق الأستاذ الحالي (" + teacher.name + ") — يُمنع تجاوز النطاق."
      };
    }
    var grade = norm(get("grade"));
    var section = norm(get("section"));
    var phone = norm(get("phone"));
    var status = normalizeStatus(get("status"), "نشط");
    var extras = {};
    for (var i = 1; i <= 11; i++) {
      extras["extra_" + i] = norm(get("extra_" + i));
    }
    var dupKey = keyOf(fullName) + "|" + keyOf(grade) + "|" + keyOf(section);
    if (state.seen.students[teacher.id + "|" + dupKey]) {
      return { ok: false, reason: "طالب مكرر داخل الملف: " + fullName + (grade ? " (" + grade + ")" : "") };
    }
    var dup = data.students.some(function (s) {
      if (!s || s.teacherId !== teacher.id) return false;
      return (keyOf(s.name || s.fullName) + "|" + keyOf(s.grade) + "|" + keyOf(s.section)) === dupKey;
    });
    if (dup) {
      return { ok: false, reason: "طالب موجود مسبقًا لنفس الأستاذ في نفس الصف/الشعبة: " + fullName };
    }
    var student = {
      id: makeId("std"),
      schoolId: school.id,
      teacherId: teacher.id,
      schoolName: school.schoolName,
      teacherName: teacher.name,
      name: fullName,
      fullName: fullName,
      studentName: fullName,
      grade: grade,
      section: section,
      phone: phone,
      mobile: phone,
      status: status,
      notes: "",
      username: fullName,
      password: "1234",
      extras: extras,
      platform_code: "",
      source: "bulk_templates",
      createdAt: nowIso()
    };
    for (var j = 1; j <= 11; j++) student["extra_" + j] = extras["extra_" + j];
    data.students.push(student);
    state.seen.students[teacher.id + "|" + dupKey] = true;
    return { ok: true, record: student, kind: "student" };
  }

  /* ------------------------------------------------------------------ */
  /* معالجة الرفع وإصدار التقرير                                          */
  /* ------------------------------------------------------------------ */

  function baseReport(type, extra) {
    var def = TEMPLATES[type] || {};
    var r = {
      ok: false,
      type: type,
      codePrefix: def.codePrefix || "",
      title: def.title || "",
      fileName: "",
      totalRows: 0,
      accepted: 0,
      rejected: [],
      records: [],
      timestamp: nowIso()
    };
    return Object.assign(r, extra || {});
  }

  function saveReport(type, report) {
    try {
      var raw = localStorage.getItem(REPORT_KEY);
      var all = raw ? JSON.parse(raw) : {};
      if (!all || typeof all !== "object" || Array.isArray(all)) all = {};
      all[type] = {
        type: type,
        fileName: report.fileName || "",
        timestamp: report.timestamp,
        totalRows: report.totalRows,
        accepted: report.accepted,
        rejected: (report.rejected || []).slice(0, 50),
        ok: !!report.ok,
        error: report.error || "",
        summary: report.summary || ""
      };
      localStorage.setItem(REPORT_KEY, JSON.stringify(all));
    } catch (e) {}
  }

  function getLastReport(type) {
    try {
      var raw = localStorage.getItem(REPORT_KEY);
      var all = raw ? JSON.parse(raw) : null;
      return all && all[type] ? all[type] : null;
    } catch (e) {
      return null;
    }
  }

  function processUpload(type, csvText, context, opts) {
    opts = opts || {};
    var def = TEMPLATES[type];
    if (!def) {
      var unknown = baseReport(type, { error: "نوع القالب غير معروف: " + type });
      unknown.rejected.push({ line: 0, reason: unknown.error });
      return unknown;
    }
    var report = baseReport(type, { fileName: norm(opts.fileName) });
    var storeRes = readStore();
    if (!storeRes.ok) {
      report.error = storeRes.error;
      report.rejected.push({ line: 0, reason: storeRes.error });
      return report;
    }
    var data = storeRes.data;
    var scopeRes = resolveScope(type, data, context);
    if (!scopeRes.ok) {
      report.error = scopeRes.error;
      report.rejected.push({ line: 0, reason: scopeRes.error });
      return report;
    }
    var analysis = analyzeCsv(type, csvText);
    if (!analysis.ok) {
      report.error = analysis.error;
      report.rejected.push({ line: 1, reason: analysis.error });
      saveReport(type, report);
      return report;
    }
    var handlers = {
      schools: handleSchoolRow,
      principals: handlePrincipalRow,
      teachers: handleTeacherRow,
      students: handleStudentRow
    };
    var handler = handlers[type];
    var state = {
      data: data,
      scope: scopeRes,
      seen: { schools: {}, principals: {}, teachers: {}, students: {} }
    };
    var rows = analysis.rows;
    report.totalRows = rows.length;

    function getterFor(cells) {
      return function (h) {
        var idx = analysis.index[h];
        if (idx == null || idx < 0 || idx >= cells.length) return "";
        return norm(cells[idx]);
      };
    }

    rows.forEach(function (row) {
      var res;
      try {
        res = handler(getterFor(row.cells), state);
      } catch (e) {
        res = { ok: false, reason: "تعذرت معالجة السطر: " + (e && e.message ? e.message : e) };
      }
      if (res && res.ok) {
        report.accepted++;
        report.records.push({
          line: row.line,
          kind: res.kind,
          id: (res.record && res.record.id) || ""
        });
      } else {
        report.rejected.push({
          line: row.line,
          reason: (res && res.reason) || "سطر غير صالح."
        });
      }
    });

    if (report.accepted > 0) {
      try {
        writeStore(data);
        report.saved = true;
      } catch (e) {
        var msg = "تعذر حفظ البيانات في ذاكرة المتصفح: " + (e && e.message ? e.message : e);
        report.ok = false;
        report.error = msg;
        report.saved = false;
        report.accepted = 0;
        report.records = [];
        report.rejected.push({ line: 0, reason: msg });
      }
    }
    if (!report.error) report.ok = true;
    report.summary = "عدد الصفوف: " + report.totalRows +
      " — المقبولة: " + report.accepted +
      " — المرفوضة: " + report.rejected.length;
    saveReport(type, report);
    return report;
  }
  /* ------------------------------------------------------------------ */
  /* واجهة البطاقة (زرّان فقط: تحميل القالب + رفع جماعي)                  */
  /* ------------------------------------------------------------------ */

  function injectStyle() {
    if (!doc || doc.getElementById(STYLE_ID)) return;
    var style = doc.createElement("style");
    style.id = STYLE_ID;
    style.textContent = [
      ".yus-bulk-card { background:#ffffff; color:#0f172a; border:1px solid #e2e8f0; border-radius:14px; padding:18px; margin:14px 0 16px; box-shadow:0 2px 8px rgba(15,23,42,0.05); direction:rtl; text-align:right; font-family:inherit; box-sizing:border-box; }",
      ".yus-bulk-card .yus-bulk-title { margin:0 0 6px; font-size:17px; font-weight:900; color:#0f172a; line-height:1.5; }",
      ".yus-bulk-card .yus-bulk-desc { margin:0 0 10px; font-size:13px; line-height:1.8; color:#475569; font-weight:600; }",
      ".yus-bulk-card .yus-bulk-toolbar { display:flex; flex-wrap:wrap; align-items:center; gap:10px; margin:10px 0 4px; }",
      ".yus-bulk-card .yus-bulk-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; padding:10px 16px; border-radius:10px; font-family:inherit; font-size:14px; font-weight:800; cursor:pointer; border:1px solid transparent; line-height:1.2; }",
      ".yus-bulk-card .yus-bulk-btn:hover { filter:brightness(0.96); }",
      ".yus-bulk-card .yus-bulk-download { background:#ffffff; color:#0f172a; border-color:#94a3b8; }",
      ".yus-bulk-card .yus-bulk-upload { background:#0f766e; color:#ffffff; border-color:#0f766e; }",
      ".yus-bulk-card .yus-bulk-status { font-size:13px; font-weight:800; color:#166534; }",
      ".yus-bulk-card .yus-bulk-status.is-error { color:#b91c1c; }",
      ".yus-bulk-card .yus-bulk-report { margin-top:10px; padding:12px 14px; border-radius:10px; border:1px solid #e2e8f0; background:#f8fafc; font-size:13px; line-height:1.8; color:#334155; }",
      ".yus-bulk-card .yus-bulk-report[hidden] { display:none; }",
      ".yus-bulk-card .yus-bulk-report-head { font-weight:900; margin-bottom:2px; }",
      ".yus-bulk-card .yus-bulk-report-head.is-ok { color:#166534; }",
      ".yus-bulk-card .yus-bulk-report-head.is-err { color:#b91c1c; }",
      ".yus-bulk-card .yus-bulk-report-line { color:#334155; }",
      ".yus-bulk-card .yus-bulk-report-error { color:#b91c1c; font-weight:800; }",
      ".yus-bulk-card .yus-bulk-rejected { margin:6px 18px 0 0; padding:0; }",
      ".yus-bulk-card .yus-bulk-rejected li { color:#b91c1c; margin:2px 0; }"
    ].join("\n");
    (doc.head || doc.documentElement).appendChild(style);
  }

  function reportHeadline(report) {
    if (!report) return "";
    if (!report.ok) {
      return "تعذر إكمال الرفع" + (report.error ? ": " + report.error : "");
    }
    if (report.accepted > 0) {
      return "تم قبول " + report.accepted + " سجلًا وحفظها في مخزن المدرسة";
    }
    return "لم يُقبل أي سجل — جميع الصفوف مرفوضة";
  }

  function reportToHtml(report) {
    if (!report) return "";
    var html = '<div class="yus-bulk-report-head ' + (report.ok ? "is-ok" : "is-err") + '">' +
      escHtml(reportHeadline(report)) + "</div>";
    if (report.fileName) {
      html += '<div class="yus-bulk-report-line">الملف: ' + escHtml(report.fileName) + "</div>";
    }
    html += '<div class="yus-bulk-report-line">' +
      escHtml("المقبول: " + (report.accepted || 0) +
        " — المرفوض: " + ((report.rejected && report.rejected.length) || 0) +
        " — إجمالي الصفوف: " + (report.totalRows || 0)) + "</div>";
    if (report.error) {
      html += '<div class="yus-bulk-report-error">' + escHtml(report.error) + "</div>";
    }
    if (report.rejected && report.rejected.length) {
      html += '<div class="yus-bulk-report-line">تفاصيل الصفوف المرفوضة (رقم السطر والسبب):</div>';
      html += '<ul class="yus-bulk-rejected">';
      report.rejected.forEach(function (item) {
        html += "<li>السطر " + escHtml(item.line) + ": " + escHtml(item.reason) + "</li>";
      });
      html += "</ul>";
    }
    return html;
  }

  function mount(host, options) {
    if (typeof host === "string") host = doc.getElementById(host);
    if (!host || !host.appendChild) return null;
    options = options || {};
    var type = options.type;
    var def = TEMPLATES[type];
    if (!def) return null;
    options.role = options.role || "owner";
    injectStyle();

    var existing = host.querySelector ? host.querySelector('[data-yus-bulk-type="' + type + '"]') : null;
    if (existing) return existing;

    var card = doc.createElement("div");
    card.className = "card yus-bulk-card";
    card.setAttribute("data-yus-bulk-type", type);
    card.setAttribute("data-code-prefix", def.codePrefix);

    var title = doc.createElement("h3");
    title.className = "yus-bulk-title";
    title.textContent = def.title + " — الرفع الجماعي";
    card.appendChild(title);

    var desc = doc.createElement("p");
    desc.className = "yus-bulk-desc";
    desc.textContent = def.description;
    card.appendChild(desc);

    var toolbar = doc.createElement("div");
    toolbar.className = "yus-bulk-toolbar";

    var downloadBtn = doc.createElement("button");
    downloadBtn.type = "button";
    downloadBtn.className = "yus-bulk-btn yus-bulk-download";
    downloadBtn.setAttribute("data-yus-bulk-action", "download");
    downloadBtn.textContent = "⬇ تحميل القالب";
    toolbar.appendChild(downloadBtn);

    var uploadBtn = doc.createElement("button");
    uploadBtn.type = "button";
    uploadBtn.className = "yus-bulk-btn yus-bulk-upload";
    uploadBtn.setAttribute("data-yus-bulk-action", "upload");
    uploadBtn.textContent = "⬆ رفع جماعي";
    toolbar.appendChild(uploadBtn);

    var fileInput = doc.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".csv,text/csv,.txt";
    fileInput.className = "yus-bulk-file";
    fileInput.setAttribute("data-yus-bulk-file", type);
    fileInput.style.display = "none";
    toolbar.appendChild(fileInput);

    var status = doc.createElement("span");
    status.className = "yus-bulk-status";
    status.setAttribute("role", "status");
    toolbar.appendChild(status);

    card.appendChild(toolbar);

    var reportBox = doc.createElement("div");
    reportBox.className = "yus-bulk-report";
    reportBox.hidden = true;
    card.appendChild(reportBox);

    function setStatus(msg, isError) {
      status.textContent = msg || "";
      if (isError) status.classList.add("is-error");
      else status.classList.remove("is-error");
    }

    function showReport(report) {
      reportBox.hidden = false;
      reportBox.innerHTML = reportToHtml(report);
      if (report.ok && report.accepted > 0) {
        setStatus("تم الرفع: قُبل " + report.accepted + " ورُفض " + report.rejected.length + ".", false);
      } else if (report.ok) {
        setStatus("لم يُقبل أي سجل — راجع التقرير.", true);
      } else {
        setStatus("تعذر الرفع — راجع التقرير.", true);
      }
    }

    function showLocalError(msg) {
      reportBox.hidden = false;
      reportBox.innerHTML = '<div class="yus-bulk-report-head is-err">' + escHtml(msg) + "</div>";
      setStatus(msg, true);
    }

    function contextForUpload() {
      var ctx = {};
      try {
        if (typeof options.getContext === "function") ctx = options.getContext() || {};
        else if (options.context) ctx = options.context;
      } catch (e) {
        ctx = {};
      }
      if (!ctx.role) ctx.role = options.role;
      return ctx;
    }

    function runUpload(csvText, fileName) {
      var report = processUpload(type, csvText, contextForUpload(), { fileName: fileName || "" });
      showReport(report);
      try {
        if (typeof options.onDone === "function") options.onDone(report);
      } catch (e) {}
      return report;
    }

    downloadBtn.addEventListener("click", function () {
      var res = downloadTemplate(type);
      if (res && res.ok) {
        setStatus("تم تنزيل القالب: " + res.fileName, false);
      } else {
        setStatus((res && res.error) || "تعذر تنزيل القالب.", true);
      }
    });

    uploadBtn.addEventListener("click", function () {
      try { fileInput.value = ""; } catch (e) {}
      fileInput.click();
    });

    fileInput.addEventListener("change", function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      if (!/\.(csv|txt)$/i.test(file.name || "")) {
        showLocalError("صيغة الملف غير مدعومة. يُرجى رفع ملف CSV نصي (UTF-8) وليس Excel مباشرة.");
        try { fileInput.value = ""; } catch (e) {}
        return;
      }
      var reader = new FileReader();
      reader.onload = function (ev) {
        var text = String((ev && ev.target && ev.target.result) || "");
        try {
          runUpload(text, file.name || "");
        } catch (e) {
          showLocalError("تعذر تحليل الملف: " + (e && e.message ? e.message : e));
        }
        try { fileInput.value = ""; } catch (e2) {}
      };
      reader.onerror = function () {
        showLocalError("تعذر قراءة الملف المحدد.");
        try { fileInput.value = ""; } catch (e) {}
      };
      reader.readAsText(file, "utf-8");
    });

    card.__yusBulk = { type: type, runUpload: runUpload, reportBox: reportBox };
    host.appendChild(card);
    return card;
  }

  /* ------------------------------------------------------------------ */
  /* الواجهة البرمجية                                                     */
  /* ------------------------------------------------------------------ */

  global.YusatirunBulkTemplates = {
    storageKeys: Object.freeze({
      store: STORE_KEY,
      reports: REPORT_KEY
    }),
    templates: TEMPLATES,
    getTemplate: getTemplateDef,
    getHeaders: getHeaders,
    buildTemplateCsv: buildTemplateCsv,
    downloadTemplate: downloadTemplate,
    parseCsv: parseCsv,
    analyzeCsv: analyzeCsv,
    processUpload: processUpload,
    getLastReport: getLastReport,
    reportToHtml: reportToHtml,
    mount: mount
  };

  if (doc) injectStyle();
})(window);
