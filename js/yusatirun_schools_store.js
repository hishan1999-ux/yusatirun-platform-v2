(function (global) {
  "use strict";

  const STORAGE_KEY = "yusatirun_schools_system_v1";
  const SESSION_KEY = "yusatirun_school_session_v1";

  const DAYS = [
    "الأحد",
    "الإثنين",
    "الثلاثاء",
    "الأربعاء",
    "الخميس",
    "الجمعة",
    "السبت"
  ];

  const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8];

  function defaultData() {
    return {
      schools: [],
      teachers: [],
      students: [],
      marks: [],
      absences: [],
      rewards: [],
      schedules: {} // key: schoolId -> { "الأحد": { "1": teacherId, ... }, ... }
    };
  }

  function loadData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const init = defaultData();
        saveData(init);
        return init;
      }
      const parsed = JSON.parse(raw);
      return Object.assign(defaultData(), parsed);
    } catch (e) {
      return defaultData();
    }
  }

  function saveData(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  function uid(prefix) {
    return (prefix || "id") + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  // المالك: إضافة مدرسة ومعلومات المدير فقط
  function addSchoolWithPrincipal(payload) {
    const data = loadData();
    const schoolId = uid("sch");
    const school = {
      id: schoolId,
      schoolName: (payload.schoolName || "").trim(),
      schoolCity: (payload.schoolCity || "").trim(),
      schoolAddress: (payload.schoolAddress || "").trim(),
      schoolPhone: (payload.schoolPhone || "").trim(),
      principalName: (payload.principalName || "").trim(),
      principalPhone: (payload.principalPhone || "").trim(),
      principalUsername: (payload.principalUsername || "").trim(),
      principalPassword: (payload.principalPassword || "").trim(),
      createdAt: new Date().toISOString()
    };
    data.schools.push(school);
    if (!data.schedules[schoolId]) {
      data.schedules[schoolId] = {};
      DAYS.forEach(function (d) {
        data.schedules[schoolId][d] = {};
        PERIODS.forEach(function (p) {
          data.schedules[schoolId][d][String(p)] = "";
        });
      });
    }
    saveData(data);
    return school;
  }

  // المدير: إضافة أستاذ (الاسم، الجوال، العنوان، التخصص، كلمة المرور)
  function addTeacher(schoolId, payload) {
    const data = loadData();
    const teacher = {
      id: uid("tch"),
      schoolId: schoolId,
      name: (payload.name || "").trim(),
      phone: (payload.phone || "").trim(),
      address: (payload.address || "").trim(),
      subject: (payload.subject || "").trim(),
      username: (payload.username || payload.phone || "").trim(),
      password: (payload.password || "1234").trim(),
      createdAt: new Date().toISOString()
    };
    data.teachers.push(teacher);
    saveData(data);
    return teacher;
  }

  // المدير: حفظ خلية في البرنامج الأسبوعي (7 أيام × 8 حصص)
  function setSchedulePeriod(schoolId, day, period, teacherId) {
    const data = loadData();
    if (!data.schedules[schoolId]) {
      data.schedules[schoolId] = {};
    }
    if (!data.schedules[schoolId][day]) {
      data.schedules[schoolId][day] = {};
    }
    data.schedules[schoolId][day][String(period)] = teacherId || "";
    saveData(data);
  }

  function getSchoolSchedule(schoolId) {
    const data = loadData();
    const raw = data.schedules[schoolId] || {};
    const out = {};
    DAYS.forEach(function (d) {
      out[d] = {};
      PERIODS.forEach(function (p) {
        out[d][String(p)] = (raw[d] && raw[d][String(p)]) || "";
      });
    });
    return out;
  }

  // استخراج حصص أستاذ محدد تلقائياً من جدول المدرسة الأسبوعي
  function getTeacherSchedule(schoolId, teacherId) {
    const sched = getSchoolSchedule(schoolId);
    const items = [];
    DAYS.forEach(function (d) {
      PERIODS.forEach(function (p) {
        if (sched[d][String(p)] === teacherId) {
          items.push({ day: d, period: p });
        }
      });
    });
    return items;
  }

  // الأستاذ: إضافة طالب ضمن سجله الخاص
  function addStudent(schoolId, teacherId, payload) {
    const data = loadData();
    const st = {
      id: uid("std"),
      schoolId: schoolId,
      teacherId: teacherId,
      name: (payload.name || "").trim(),
      grade: (payload.grade || "").trim(),
      notes: (payload.notes || "").trim(),
      username: (payload.username || payload.name || "").trim(),
      password: (payload.password || "1234").trim(),
      createdAt: new Date().toISOString()
    };
    data.students.push(st);
    saveData(data);
    return st;
  }

  function getSchoolById(schoolId) {
    const data = loadData();
    return data.schools.find(s => s.id === schoolId) || null;
  }

  function authenticatePrincipal(schoolId, username, password) {
    const school = getSchoolById(schoolId);
    if (!school) return null;
    const u = String(username || "").trim().toLowerCase();
    const p = String(password || "").trim();
    const okUser = String(school.principalUsername || "").trim().toLowerCase() === u;
    const okPass = String(school.principalPassword || "").trim() === p;
    if (!okUser || !okPass) return null;
    return {
      role: "principal",
      registered: true,
      schoolId: school.id,
      schoolName: school.schoolName,
      name: school.principalName,
      principalName: school.principalName,
      username: school.principalUsername,
      contact: school.principalPhone || "—"
    };
  }

  function authenticateTeacher(schoolId, username, password) {
    const data = loadData();
    const u = String(username || "").trim().toLowerCase();
    const p = String(password || "").trim();
    const t = data.teachers.find(x => x.schoolId === schoolId && String(x.username || x.phone || "").trim().toLowerCase() === u && String(x.password || "").trim() === p);
    if (!t) return null;
    const school = getSchoolById(schoolId);
    return { role: "teacher", schoolId: schoolId, schoolName: school ? school.schoolName : "", teacherId: t.id, name: t.name, username: t.username || t.phone || "" };
  }

  function authenticateStudent(schoolId, username, password) {
    const data = loadData();
    const u = String(username || "").trim().toLowerCase();
    const p = String(password || "").trim();
    const s = data.students.find(x => x.schoolId === schoolId && String(x.username || x.name || "").trim().toLowerCase() === u && String(x.password || "").trim() === p);
    if (!s) return null;
    const school = getSchoolById(schoolId);
    return { role: "student", schoolId: schoolId, schoolName: school ? school.schoolName : "", studentId: s.id, name: s.name, username: s.username || s.name || "" };
  }

  // الأستاذ: إضافة سجل علامة + ملاحظة
  function addMark(schoolId, teacherId, payload) {
    const data = loadData();
    const item = {
      id: uid("mrk"),
      schoolId: schoolId,
      teacherId: teacherId,
      studentName: (payload.studentName || "").trim(),
      grade: (payload.grade || "").trim(),
      examDate: (payload.examDate || "").trim(),
      score: (payload.score || "").trim(),
      teacherNote: (payload.teacherNote || "").trim(),
      createdAt: new Date().toISOString()
    };
    data.marks.push(item);
    saveData(data);
    return item;
  }

  // الأستاذ: إضافة سجل غياب + ملاحظة
  function addAbsence(schoolId, teacherId, payload) {
    const data = loadData();
    const item = {
      id: uid("abs"),
      schoolId: schoolId,
      teacherId: teacherId,
      studentName: (payload.studentName || "").trim(),
      grade: (payload.grade || "").trim(),
      absenceDate: (payload.absenceDate || "").trim(),
      reason: (payload.reason || "").trim(),
      teacherNote: (payload.teacherNote || "").trim(),
      createdAt: new Date().toISOString()
    };
    data.absences.push(item);
    saveData(data);
    return item;
  }

  // الأستاذ: إضافة سجل مكافأة + ملاحظة
  function addReward(schoolId, teacherId, payload) {
    const data = loadData();
    const item = {
      id: uid("rwd"),
      schoolId: schoolId,
      teacherId: teacherId,
      studentName: (payload.studentName || "").trim(),
      grade: (payload.grade || "").trim(),
      rewardDate: (payload.rewardDate || "").trim(),
      reason: (payload.reason || "").trim(),
      teacherNote: (payload.teacherNote || "").trim(),
      createdAt: new Date().toISOString()
    };
    data.rewards.push(item);
    saveData(data);
    return item;
  }

  function setSession(sess) {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(sess || {}));
  }

  function getSession() {
    try {
      return JSON.parse(sessionStorage.getItem(SESSION_KEY) || "{}");
    } catch (e) {
      return {};
    }
  }

  global.YusatirunSchoolsStore = {
    DAYS: DAYS,
    PERIODS: PERIODS,
    loadData: loadData,
    saveData: saveData,
    addSchoolWithPrincipal: addSchoolWithPrincipal,
    addTeacher: addTeacher,
    setSchedulePeriod: setSchedulePeriod,
    getSchoolSchedule: getSchoolSchedule,
    getTeacherSchedule: getTeacherSchedule,
    addStudent: addStudent,
    addMark: addMark,
    addAbsence: addAbsence,
    addReward: addReward,
    setSession: setSession,
    getSession: getSession,
    getSchoolById: getSchoolById,
    authenticatePrincipal: authenticatePrincipal,
    authenticateTeacher: authenticateTeacher,
    authenticateStudent: authenticateStudent
  };
})(window);
