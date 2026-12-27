(function () {
  const Router = window.YusatirunRoleRouter;
  const Store = window.YusatirunSchoolsStore;
  const DATA_KEY = "yusatirun_teacher_workspace_v4";

  function currentFile() {
    const parts = (window.location.pathname || "").split("/");
    return parts[parts.length - 1] || "";
  }

  function getActiveTeacher() {
    if (!Router || typeof Router.readRoleRoute !== "function") return null;
    const active = Router.readRoleRoute();
    if (!active || !active.registered || active.role !== "teacher") return null;
    return active;
  }

  function loadWorkspace() {
    try {
      const raw = localStorage.getItem(DATA_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return {
        students: Array.isArray(parsed.students) ? parsed.students : [],
        grades: Array.isArray(parsed.grades) ? parsed.grades : [],
        absences: Array.isArray(parsed.absences) ? parsed.absences : [],
        schedule: Array.isArray(parsed.schedule) ? parsed.schedule : []
      };
    } catch (e) {
      return { students: [], grades: [], absences: [], schedule: [] };
    }
  }

  function saveWorkspace(data) {
    try {
      localStorage.setItem(DATA_KEY, JSON.stringify({
        students: data.students || [],
        grades: data.grades || [],
        absences: data.absences || [],
        schedule: data.schedule || []
      }));
    } catch (e) {}
  }

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function parseCsvRows(text) {
    return String(text || "")
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean)
      .map(line => line.split(/[,;\t|]+/).map(c => c.trim()));
  }

  function syncStudentStore(teacher, studentName) {
    if (!Store || typeof Store.loadData !== "function") return;
    try {
      const data = Store.loadData();
      const sName = (teacher.schoolName || "").trim();
      let school = data.schools.find(s => sName && s.schoolName === sName) || data.schools[0];
      if (!school && sName && typeof Store.addSchoolWithPrincipal === "function") {
        school = Store.addSchoolWithPrincipal({
          schoolName: sName,
          principalName: "مدير المدرسة",
          principalUsername: sName,
          principalPassword: teacher.phone || "1234"
        });
      }
      if (!school) return;
      const cls = data.classes.find(c => c.schoolId === school.id) || data.classes[0];
      if (cls && typeof Store.addStudent === "function") {
        Store.addStudent(school.id, cls.id, { name: studentName });
      }
    } catch (e) {}
  }

  function enforceReadOnlyLessons() {
    document.querySelectorAll("[contenteditable='true']").forEach(el => {
      if (!el.closest("#yusTeacherStrictRoom")) {
        el.setAttribute("contenteditable", "false");
      }
    });
  }

  function openStrictTeacherRoom(teacher) {
    let room = document.getElementById("yusTeacherStrictRoom");
    if (!room) {
      room = document.createElement("div");
      room.id = "yusTeacherStrictRoom";
      room.style.cssText = [
        "position:fixed",
        "inset:0",
        "z-index:100002",
        "background:rgba(0,0,0,0.55)",
        "display:none",
        "align-items:center",
        "justify-content:center",
        "padding:14px",
        "font-family:'Tajawal','Cairo',system-ui,sans-serif"
      ].join(";");

      room.innerHTML = `
        <div style="background:#fff;border-radius:16px;max-width:700px;width:100%;max-height:88vh;overflow-y:auto;padding:22px;box-shadow:0 16px 40px rgba(0,0,0,0.32);text-align:right;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;border-bottom:1px solid #ece3d7;padding-bottom:12px;margin-bottom:14px;">
            <div>
              <div style="font-size:19px;font-weight:800;color:#8e440e;">صلاحيات الأستاذ المحددة</div>
              <div id="yusStrictRoomSub" style="font-size:13px;color:#525b65;margin-top:2px;"></div>
            </div>
            <button type="button" id="yusStrictRoomClose" style="padding:7px 14px;border-radius:8px;border:1px solid #d4cbc0;background:#f7f4ef;color:#1e242b;font-weight:700;cursor:pointer;">إغلاق</button>
          </div>

          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px;">
            <button type="button" data-ttab="student" class="yusTTab" style="padding:8px 14px;border-radius:9px;border:1px solid #b85d19;background:#b85d19;color:#fff;font-weight:700;cursor:pointer;">إضافة طالب</button>
            <button type="button" data-ttab="grade" class="yusTTab" style="padding:8px 14px;border-radius:9px;border:1px solid #d4cbc0;background:#fff;color:#1e242b;font-weight:700;cursor:pointer;">إضافة علامة</button>
            <button type="button" data-ttab="absence" class="yusTTab" style="padding:8px 14px;border-radius:9px;border:1px solid #d4cbc0;background:#fff;color:#1e242b;font-weight:700;cursor:pointer;">إضافة غياب</button>
            <button type="button" data-ttab="schedule" class="yusTTab" style="padding:8px 14px;border-radius:9px;border:1px solid #d4cbc0;background:#fff;color:#1e242b;font-weight:700;cursor:pointer;">إضافة برنامج أسبوعي</button>
          </div>

          <div id="yusStrictRoomBody"></div>
        </div>
      `;
      document.body.appendChild(room);
      document.getElementById("yusStrictRoomClose").addEventListener("click", function () {
        room.style.display = "none";
      });
      room.addEventListener("click", function (ev) {
        if (ev.target === room) room.style.display = "none";
      });
    }

    const tName = teacher.teacherName || "الأستاذ";
    const sName = teacher.schoolName || "";
    document.getElementById("yusStrictRoomSub").textContent = sName ? `الأستاذ: ${tName} | المدرسة: ${sName}` : `الأستاذ: ${tName}`;

    let currentTab = "student";

    function renderTab() {
      const ws = loadWorkspace();
      const body = document.getElementById("yusStrictRoomBody");

      room.querySelectorAll(".yusTTab").forEach(btn => {
        const active = btn.getAttribute("data-ttab") === currentTab;
        btn.style.background = active ? "#b85d19" : "#fff";
        btn.style.color = active ? "#fff" : "#1e242b";
        btn.style.borderColor = active ? "#b85d19" : "#d4cbc0";
      });

      if (currentTab === "student") {
        const rows = ws.students.slice().reverse().map(x =>
          `<div style="padding:8px 12px;border:1px solid #eee5d8;border-radius:8px;background:#fcfaf7;display:flex;justify-content:space-between;font-size:13px;">
            <strong>${esc(x.studentName)}</strong>
            <span style="color:#666;">${esc(x.className || sName)}</span>
          </div>`
        ).join("");
        body.innerHTML = `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
            <input id="t_st_name" type="text" placeholder="اسم الطالب *" style="padding:9px;border:1px solid #ccc;border-radius:8px;" />
            <input id="t_st_class" type="text" placeholder="الصف / الشعبة" style="padding:9px;border:1px solid #ccc;border-radius:8px;" />
          </div>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px;">
            <button type="button" id="t_st_save" style="padding:9px 16px;border-radius:8px;border:none;background:#1f5132;color:#fff;font-weight:700;cursor:pointer;">حفظ الطالب</button>
            <label style="padding:8px 14px;border-radius:8px;border:1px dashed #8e440e;background:#fff8f2;color:#8e440e;font-weight:700;cursor:pointer;font-size:13px;">
              استيراد ملف (CSV / TXT)
              <input id="t_st_csv" type="file" accept=".csv,.txt,.tsv" style="display:none;" />
            </label>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">${rows || `<div style="color:#777;font-size:13px;">لا توجد أسماء طلاب مضافة بعد.</div>`}</div>
        `;
        document.getElementById("t_st_save").addEventListener("click", function () {
          const name = (document.getElementById("t_st_name")?.value || "").trim();
          const cls = (document.getElementById("t_st_class")?.value || "").trim();
          if (!name) return;
          const next = loadWorkspace();
          next.students.push({ id: "st_" + Date.now(), studentName: name, className: cls, ts: Date.now() });
          saveWorkspace(next);
          syncStudentStore(teacher, name);
          renderTab();
        });
        document.getElementById("t_st_csv").addEventListener("change", function (ev) {
          const file = ev.target.files && ev.target.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = function () {
            const parsed = parseCsvRows(reader.result);
            const next = loadWorkspace();
            parsed.forEach((cols, idx) => {
              const name = (cols[0] || "").trim();
              if (!name || name === "الاسم" || name === "اسم الطالب") return;
              const cls = (cols[1] || "").trim();
              next.students.push({ id: "st_" + Date.now() + "_" + idx, studentName: name, className: cls, ts: Date.now() });
              syncStudentStore(teacher, name);
            });
            saveWorkspace(next);
            renderTab();
          };
          reader.readAsText(file, "utf-8");
        });
        return;
      }

      if (currentTab === "grade") {
        const rows = ws.grades.slice().reverse().map(x =>
          `<div style="padding:8px 12px;border:1px solid #eee5d8;border-radius:8px;background:#fcfaf7;display:flex;justify-content:space-between;font-size:13px;">
            <span><strong>${esc(x.studentName)}</strong> — ${esc(x.subject || "مادة")}</span>
            <strong style="color:#8e440e;">${esc(x.score)}</strong>
          </div>`
        ).join("");
        body.innerHTML = `
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px;">
            <input id="t_gr_student" type="text" placeholder="اسم الطالب *" style="padding:9px;border:1px solid #ccc;border-radius:8px;" />
            <input id="t_gr_subject" type="text" placeholder="المادة / الاختبار" style="padding:9px;border:1px solid #ccc;border-radius:8px;" />
            <input id="t_gr_score" type="text" placeholder="العلامة *" style="padding:9px;border:1px solid #ccc;border-radius:8px;" />
          </div>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px;">
            <button type="button" id="t_gr_save" style="padding:9px 16px;border-radius:8px;border:none;background:#1f5132;color:#fff;font-weight:700;cursor:pointer;">حفظ العلامة</button>
            <label style="padding:8px 14px;border-radius:8px;border:1px dashed #8e440e;background:#fff8f2;color:#8e440e;font-weight:700;cursor:pointer;font-size:13px;">
              استيراد ملف (CSV / TXT)
              <input id="t_gr_csv" type="file" accept=".csv,.txt,.tsv" style="display:none;" />
            </label>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">${rows || `<div style="color:#777;font-size:13px;">لا توجد علامات مضافة بعد.</div>`}</div>
        `;
        document.getElementById("t_gr_save").addEventListener("click", function () {
          const st = (document.getElementById("t_gr_student")?.value || "").trim();
          const sub = (document.getElementById("t_gr_subject")?.value || "").trim();
          const sc = (document.getElementById("t_gr_score")?.value || "").trim();
          if (!st || !sc) return;
          const next = loadWorkspace();
          next.grades.push({ id: "gr_" + Date.now(), studentName: st, subject: sub, score: sc, ts: Date.now() });
          saveWorkspace(next);
          renderTab();
        });
        document.getElementById("t_gr_csv").addEventListener("change", function (ev) {
          const file = ev.target.files && ev.target.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = function () {
            const parsed = parseCsvRows(reader.result);
            const next = loadWorkspace();
            parsed.forEach((cols, idx) => {
              const st = (cols[0] || "").trim();
              const sc = (cols[1] || "").trim();
              const sub = (cols[2] || "علامة").trim();
              if (!st || !sc || st === "اسم الطالب") return;
              next.grades.push({ id: "gr_" + Date.now() + "_" + idx, studentName: st, subject: sub, score: sc, ts: Date.now() });
            });
            saveWorkspace(next);
            renderTab();
          };
          reader.readAsText(file, "utf-8");
        });
        return;
      }

      if (currentTab === "absence") {
        const rows = ws.absences.slice().reverse().map(x =>
          `<div style="padding:8px 12px;border:1px solid #eee5d8;border-radius:8px;background:#fcfaf7;display:flex;justify-content:space-between;font-size:13px;">
            <span><strong>${esc(x.studentName)}</strong> — ${esc(x.date || "اليوم")}</span>
            <span style="color:#8e440e;font-weight:700;">${esc(x.status || "غائب")}</span>
          </div>`
        ).join("");
        body.innerHTML = `
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px;">
            <input id="t_ab_student" type="text" placeholder="اسم الطالب *" style="padding:9px;border:1px solid #ccc;border-radius:8px;" />
            <input id="t_ab_date" type="text" placeholder="التاريخ" style="padding:9px;border:1px solid #ccc;border-radius:8px;" />
            <input id="t_ab_note" type="text" placeholder="ملاحظة / حالة" style="padding:9px;border:1px solid #ccc;border-radius:8px;" />
          </div>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px;">
            <button type="button" id="t_ab_save" style="padding:9px 16px;border-radius:8px;border:none;background:#1f5132;color:#fff;font-weight:700;cursor:pointer;">حفظ الغياب</button>
            <label style="padding:8px 14px;border-radius:8px;border:1px dashed #8e440e;background:#fff8f2;color:#8e440e;font-weight:700;cursor:pointer;font-size:13px;">
              استيراد ملف (CSV / TXT)
              <input id="t_ab_csv" type="file" accept=".csv,.txt,.tsv" style="display:none;" />
            </label>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">${rows || `<div style="color:#777;font-size:13px;">لا توجد غيابات مضافة بعد.</div>`}</div>
        `;
        document.getElementById("t_ab_save").addEventListener("click", function () {
          const st = (document.getElementById("t_ab_student")?.value || "").trim();
          const dt = (document.getElementById("t_ab_date")?.value || "").trim();
          const nt = (document.getElementById("t_ab_note")?.value || "غائب").trim();
          if (!st) return;
          const next = loadWorkspace();
          next.absences.push({ id: "ab_" + Date.now(), studentName: st, date: dt, status: nt, ts: Date.now() });
          saveWorkspace(next);
          if (window.YusatirunActivityLedger) window.YusatirunActivityLedger.recordAbsence(st, sName, tName, dt, nt);
          renderTab();
        });
        document.getElementById("t_ab_csv").addEventListener("change", function (ev) {
          const file = ev.target.files && ev.target.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = function () {
            const parsed = parseCsvRows(reader.result);
            const next = loadWorkspace();
            parsed.forEach((cols, idx) => {
              const st = (cols[0] || "").trim();
              const dt = (cols[1] || "").trim();
              const nt = (cols[2] || "غائب").trim();
              if (!st || st === "اسم الطالب") return;
              next.absences.push({ id: "ab_" + Date.now() + "_" + idx, studentName: st, date: dt, status: nt, ts: Date.now() });
              if (window.YusatirunActivityLedger) window.YusatirunActivityLedger.recordAbsence(st, sName, tName, dt, nt);
            });
            saveWorkspace(next);
            renderTab();
          };
          reader.readAsText(file, "utf-8");
        });
        return;
      }

      const rows = ws.schedule.slice().reverse().map(x =>
        `<div style="padding:8px 12px;border:1px solid #eee5d8;border-radius:8px;background:#fcfaf7;display:flex;justify-content:space-between;gap:8px;font-size:13px;">
          <span><strong>${esc(x.day)}</strong> — ${esc(x.period || "حصة")}</span>
          <span style="color:#8e440e;font-weight:700;">${esc(x.className || "")}</span>
        </div>`
      ).join("");
      body.innerHTML = `
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px;">
          <input id="t_sc_day" type="text" placeholder="اليوم *" style="padding:9px;border:1px solid #ccc;border-radius:8px;" />
          <input id="t_sc_period" type="text" placeholder="الحصة / الوقت *" style="padding:9px;border:1px solid #ccc;border-radius:8px;" />
          <input id="t_sc_class" type="text" placeholder="الصف / المادة" style="padding:9px;border:1px solid #ccc;border-radius:8px;" />
        </div>
        <button type="button" id="t_sc_save" style="padding:9px 16px;border-radius:8px;border:none;background:#1f5132;color:#fff;font-weight:700;cursor:pointer;margin-bottom:12px;">حفظ في البرنامج الأسبوعي</button>
        <div style="display:flex;flex-direction:column;gap:8px;">${rows || `<div style="color:#777;font-size:13px;">لا يوجد برنامج أسبوعي مضاف بعد.</div>`}</div>
      `;
      document.getElementById("t_sc_save").addEventListener("click", function () {
        const day = (document.getElementById("t_sc_day")?.value || "").trim();
        const period = (document.getElementById("t_sc_period")?.value || "").trim();
        const cls = (document.getElementById("t_sc_class")?.value || "").trim();
        if (!day || !period) return;
        const next = loadWorkspace();
        next.schedule.push({ id: "sc_" + Date.now(), day: day, period: period, className: cls, ts: Date.now() });
        saveWorkspace(next);
        renderTab();
      });
    }

    room.querySelectorAll(".yusTTab").forEach(btn => {
      btn.addEventListener("click", function () {
        currentTab = btn.getAttribute("data-ttab") || "student";
        renderTab();
      });
    });

    renderTab();
    room.style.display = "flex";
  }

  function mountTeacherStrip() {
    document.querySelectorAll("#yusTeacherQuickStrip").forEach(n => n.remove());
    const teacher = getActiveTeacher();
    if (!teacher) return;
    if (currentFile() === "second_hub.html") return;

    enforceReadOnlyLessons();

    const strip = document.createElement("div");
    strip.id = "yusTeacherQuickStrip";
    strip.style.cssText = [
      "position:fixed",
      "bottom:12px",
      "left:12px",
      "right:12px",
      "max-width:820px",
      "margin:0 auto",
      "z-index:99998",
      "background:rgba(255,255,255,0.98)",
      "border:1px solid #d6cbbd",
      "box-shadow:0 8px 24px rgba(0,0,0,0.12)",
      "border-radius:12px",
      "padding:8px 14px",
      "display:flex",
      "align-items:center",
      "justify-content:space-between",
      "gap:10px",
      "flex-wrap:wrap",
      "font-family:'Tajawal','Cairo',system-ui,sans-serif",
      "font-size:13px"
    ].join(";");

    const label = teacher.teacherName ? `الأستاذ: ${teacher.teacherName}` : "الأستاذ";
    strip.innerHTML = `
      <div style="font-weight:700;color:#1e242b;">${esc(label)}</div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <button type="button" id="yusOpenStrictTeacherBtn" style="padding:7px 14px;border-radius:8px;border:none;background:#1f5132;color:#fff;font-weight:700;cursor:pointer;">إدارة الطلاب والجدول</button>
      </div>
    `;

    document.body.appendChild(strip);
    document.getElementById("yusOpenStrictTeacherBtn").addEventListener("click", function () {
      openStrictTeacherRoom(teacher);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountTeacherStrip);
  } else {
    mountTeacherStrip();
  }
  window.addEventListener("pageshow", mountTeacherStrip);
})();
