(function () {
  const Router = window.YusatirunRoleRouter;
  const LEDGER_KEY = "yusatirun_platform_activity_ledger_v1";
  const SESSION_ENTRY_KEY = "yusatirun_current_session_entry_id_v1";
  const TEACHER_WS_KEY = "yusatirun_teacher_workspace_v2";
  const VISITOR_LOG_KEY = "yusatirun_visitor_log_v1";
  const MAX_TEXT = 200;

  function currentFile() {
    const parts = (window.location.pathname || "").split("/");
    return parts[parts.length - 1] || "";
  }

  function formatStamp(ts) {
    if (!ts) return "—";
    const d = new Date(ts);
    try {
      return d.toLocaleString("ar-SA", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch (e) {
      return d.toISOString().slice(0, 16).replace("T", " ");
    }
  }

  function clip200(v) {
    const s = String(v || "").replace(/\s+/g, " ").trim();
    return s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) : s;
  }

  function esc(v) {
    return String(v || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function readLedger() {
    try {
      const raw = localStorage.getItem(LEDGER_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function writeLedger(arr) {
    try {
      localStorage.setItem(LEDGER_KEY, JSON.stringify(arr.slice(-1000)));
    } catch (e) {}
  }

  function appendEvent(evt) {
    const list = readLedger();
    const id = evt.id || ("ev_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6));
    const now = evt.loginTs || Date.now();
    const record = {
      id: id,
      category: clip200(evt.category || "visitor"),
      personName: clip200(evt.personName || "—"),
      schoolName: clip200(evt.schoolName || "—"),
      extraInfo: clip200(evt.extraInfo || "—"),
      details: clip200(evt.details || "—"),
      loginTs: now,
      loginLabel: formatStamp(now),
      logoutTs: evt.logoutTs || null,
      logoutLabel: evt.logoutTs ? formatStamp(evt.logoutTs) : "متصل الآن"
    };
    list.push(record);
    writeLedger(list);
    return id;
  }

  function markLogoutForActiveSession() {
    try {
      const activeId = sessionStorage.getItem(SESSION_ENTRY_KEY);
      if (!activeId) return;
      const list = readLedger();
      let changed = false;
      const now = Date.now();
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].id === activeId) {
          if (!list[i].logoutTs) {
            list[i].logoutTs = now;
            list[i].logoutLabel = formatStamp(now);
            changed = true;
          }
          break;
        }
      }
      if (changed) writeLedger(list);
    } catch (e) {}
  }

  function recordRoleLogin(payload) {
    if (!payload || !payload.role) return;
    markLogoutForActiveSession();

    const role = payload.role;
    let category = "visitor";
    let personName = "زائر";
    let schoolName = payload.schoolName || "—";
    let extraInfo = "—";
    let details = "دخول إلى المنصة";

    if (role === "principal") {
      category = "principal";
      personName = payload.principalName || "مدير مدرسة";
      schoolName = payload.schoolName || "مدرسة";
      extraInfo = payload.contact || "—";
      details = "دخول مدير مدرسة";
    } else if (role === "teacher") {
      category = "teacher";
      personName = payload.teacherName || "أستاذ";
      schoolName = payload.schoolName || "مدرسة";
      extraInfo = payload.email || payload.phone || "—";
      details = "دخول أستاذ";
    } else if (role === "student") {
      category = "student";
      personName = payload.studentName || "طالب";
      schoolName = payload.schoolName || "—";
      extraInfo = payload.email || "—";
      details = "دخول طالب";
    } else if (role === "parent") {
      category = "parent";
      personName = payload.parentName || "ولي أمر";
      extraInfo = payload.studentName ? ("الطالب: " + payload.studentName) : "—";
      details = payload.email || "دخول ولي أمر";
    } else {
      category = "visitor";
      personName = payload.visitorName || "زائر";
      details = "دخول زائر";
    }

    const id = appendEvent({
      category: category,
      personName: personName,
      schoolName: schoolName,
      extraInfo: extraInfo,
      details: details,
      loginTs: payload.ts || Date.now()
    });
    try {
      sessionStorage.setItem(SESSION_ENTRY_KEY, id);
    } catch (e) {}
  }

  function recordReward(studentName, schoolName, teacherName, rewardTitle, note) {
    appendEvent({
      category: "reward",
      personName: studentName || "طالب",
      schoolName: schoolName || "—",
      extraInfo: teacherName ? ("الأستاذ: " + teacherName) : "—",
      details: clip200((rewardTitle || "مكافأة") + (note ? (" — " + note) : "")),
      loginTs: Date.now(),
      logoutTs: Date.now()
    });
  }

  function recordAbsence(studentName, schoolName, teacherName, dateStr, statusStr) {
    const labelText = clip200((statusStr || "غائب") + (dateStr ? (" (" + dateStr + ")") : ""));
    appendEvent({
      category: "absence",
      personName: studentName || "طالب",
      schoolName: schoolName || "—",
      extraInfo: teacherName ? ("الأستاذ: " + teacherName) : "—",
      details: labelText,
      loginTs: Date.now(),
      logoutTs: Date.now()
    });
  }

  function recordVisitorAction(visitorName, actionType, message) {
    appendEvent({
      category: "visitor",
      personName: visitorName || "زائر",
      schoolName: "—",
      extraInfo: actionType || "نشاط زائر",
      details: clip200(message || actionType || "نشاط زائر"),
      loginTs: Date.now(),
      logoutTs: Date.now()
    });
  }

  function hydrateFromExistingStores() {
    const existing = readLedger();
    const seenIds = new Set(existing.map(x => x.id));
    let added = false;

    try {
      const wsRaw = localStorage.getItem(TEACHER_WS_KEY);
      if (wsRaw) {
        const ws = JSON.parse(wsRaw);
        (ws.rewards || []).forEach(r => {
          const id = "sync_rw_" + (r.id || r.ts || Math.random());
          if (!seenIds.has(id)) {
            seenIds.add(id);
            existing.push({
              id: id,
              category: "reward",
              personName: clip200(r.studentName || "طالب"),
              schoolName: clip200(r.schoolName || "—"),
              extraInfo: clip200(r.teacherName ? ("الأستاذ: " + r.teacherName) : "—"),
              details: clip200((r.reward || "مكافأة") + (r.note ? (" — " + r.note) : "")),
              loginTs: r.ts || Date.now(),
              loginLabel: formatStamp(r.ts || Date.now()),
              logoutTs: r.ts || Date.now(),
              logoutLabel: formatStamp(r.ts || Date.now())
            });
            added = true;
          }
        });
        (ws.absences || []).forEach(a => {
          const id = "sync_ab_" + (a.id || a.ts || Math.random());
          if (!seenIds.has(id)) {
            seenIds.add(id);
            existing.push({
              id: id,
              category: "absence",
              personName: clip200(a.studentName || "طالب"),
              schoolName: clip200(a.schoolName || "—"),
              extraInfo: clip200(a.teacherName ? ("الأستاذ: " + a.teacherName) : "—"),
              details: clip200((a.status || "غائب") + (a.date ? (" (" + a.date + ")") : "")),
              loginTs: a.ts || Date.now(),
              loginLabel: formatStamp(a.ts || Date.now()),
              logoutTs: a.ts || Date.now(),
              logoutLabel: formatStamp(a.ts || Date.now())
            });
            added = true;
          }
        });
      }
    } catch (e) {}

    try {
      const vRaw = localStorage.getItem(VISITOR_LOG_KEY);
      if (vRaw) {
        const vList = JSON.parse(vRaw);
        (vList || []).forEach(v => {
          const id = "sync_vl_" + (v.id || v.ts || Math.random());
          if (!seenIds.has(id)) {
            seenIds.add(id);
            existing.push({
              id: id,
              category: "visitor",
              personName: clip200(v.visitorName || "زائر"),
              schoolName: "—",
              extraInfo: clip200(v.activityType || "زيارة"),
              details: clip200(v.message || v.activityType || "—"),
              loginTs: v.ts || Date.now(),
              loginLabel: formatStamp(v.ts || Date.now()),
              logoutTs: v.ts || Date.now(),
              logoutLabel: formatStamp(v.ts || Date.now())
            });
            added = true;
          }
        });
      }
    } catch (e) {}

    // مزامنة سجل دخول المدراء (yusatirun_principals_log) مع السجل الكامل
    try {
      const pRaw = localStorage.getItem("yusatirun_principals_log");
      if (pRaw) {
        const pList = JSON.parse(pRaw);
        (pList || []).forEach((p, idx) => {
          if (!p) return;
          const pTs = Number(p.ts);
          const parsedTs = Number.isFinite(pTs) && pTs > 0 ? pTs : Date.parse(p.enteredAt || "");
          const ts = Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : Date.now();
          const pName = clip200(p.principalName || p.name || "مدير مدرسة");
          const sName = clip200(p.schoolName || "—");
          // منع التكرار فقط عند تطابق الطابع الزمني الفعلي للدخول (وليس نافذة زمنية تقريبية)
          const already = Number.isFinite(pTs) && pTs > 0 && existing.some(x => x && x.category === "principal" &&
            (x.schoolName || "—") === sName &&
            (x.personName || "—") === pName &&
            Number(x.loginTs) === pTs);
          if (already) return;
          const id = "sync_pl_" + (p.id || (p.schoolId || "s") + "_" + (p.username || "u") + "_" + idx + "_" + (p.enteredAt || p.ts || ts));
          if (!seenIds.has(id)) {
            seenIds.add(id);
            existing.push({
              id: id,
              category: "principal",
              personName: pName,
              schoolName: sName,
              extraInfo: clip200(p.username ? ("اسم المستخدم: " + p.username) : "—"),
              details: "دخول مدير مدرسة",
              loginTs: ts,
              loginLabel: formatStamp(ts),
              logoutTs: ts,
              logoutLabel: formatStamp(ts)
            });
            added = true;
          }
        });
      }
    } catch (e) {}

    if (added) writeLedger(existing);
    return existing;
  }

  function buildTableHtml(title, rows, columns) {
    const ths = columns.map(c => `<th style="padding:9px;border-bottom:2px solid #e2d5c3;text-align:right;white-space:nowrap;">${esc(c.label)}</th>`).join("");
    const trs = rows.length
      ? rows.map(r => {
          const tds = columns.map(c => `<td style="padding:9px;border-bottom:1px solid #eee5d8;word-break:break-word;">${esc(c.get(r))}</td>`).join("");
          return `<tr>${tds}</tr>`;
        }).join("")
      : `<tr><td colspan="${columns.length}" style="padding:12px;text-align:center;color:#777;">لا توجد حركات مسجلة في هذا السجل حتى الآن.</td></tr>`;

    return `
      <div style="background:#fff;border:1px solid #e2d5c3;border-radius:12px;padding:14px;margin-bottom:16px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <h4 style="margin:0;font-size:16px;font-weight:800;color:#8e440e;">${esc(title)}</h4>
          <span style="font-size:12px;color:#555;">العدد: ${rows.length}</span>
        </div>
        <div style="overflow-x:auto;">
          <table style="width:100%;border-collapse:collapse;font-size:13px;">
            <thead><tr style="background:#f8f3ec;color:#1e242b;">${ths}</tr></thead>
            <tbody>${trs}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderOwnerRecordsFullSuite() {
    if (!currentFile().includes("owner_records")) return;

    const all = hydrateFromExistingStores().slice().reverse();
    const principals = all.filter(x => x.category === "principal");
    const teachers = all.filter(x => x.category === "teacher");
    const students = all.filter(x => x.category === "student");
    const parents = all.filter(x => x.category === "parent");
    const visitors = all.filter(x => x.category === "visitor");
    const rewards = all.filter(x => x.category === "reward");
    const absences = all.filter(x => x.category === "absence");

    let mount = document.getElementById("yusOwnerFullMovementSuite");
    if (!mount) {
      mount = document.createElement("div");
      mount.id = "yusOwnerFullMovementSuite";
      mount.style.cssText = [
        "max-width:1160px",
        "margin:20px auto",
        "padding:18px",
        "background:#fcfaf7",
        "border:1px solid #d9cbb8",
        "border-radius:16px",
        "box-shadow:0 8px 24px rgba(0,0,0,0.06)",
        "font-family:'Tajawal','Cairo',system-ui,sans-serif",
        "text-align:right"
      ].join(";");

      const mainEl = document.querySelector("main") || document.body;
      mainEl.appendChild(mount);
    }

    function loadSchoolsList() {
      try {
        if (window.YusatirunSchoolsStore && typeof window.YusatirunSchoolsStore.loadData === "function") {
          const d = window.YusatirunSchoolsStore.loadData();
          if (d && Array.isArray(d.schools) && d.schools.length) return d.schools;
        }
      } catch (e) {}
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i) || "";
          if (k.toLowerCase().includes("school")) {
            const raw = localStorage.getItem(k);
            const parsed = raw ? JSON.parse(raw) : null;
            if (Array.isArray(parsed) && parsed.length && parsed[0] && (parsed[0].schoolName || parsed[0].name)) {
              return parsed;
            }
            if (parsed && Array.isArray(parsed.schools) && parsed.schools.length) {
              return parsed.schools;
            }
          }
        }
      } catch (e) {}
      return [];
    }

    const schoolsList = loadSchoolsList();
    const schoolCols = [
      { label: "المدرسة", get: s => s.schoolName || s.name || "—" },
      { label: "العنوان", get: s => s.address || s.schoolAddress || s.city || "—" },
      { label: "هاتف المدرسة", get: s => s.schoolPhone || s.phone || "—" },
      { label: "اسم المدير", get: s => s.principalName || s.managerName || "—" },
      { label: "اسم دخول المدير", get: s => s.principalUsername || "—" },
      { label: "جوال المدير", get: s => s.principalPhone || s.managerPhone || s.mobile || "—" },
      { label: "رقم مدير المنطقة", get: s => s.districtManagerPhone || s.regionManagerPhone || s.areaManagerPhone || "—" }
    ];

    const entryCols = [
      { label: "الاسم", get: r => r.personName },
      { label: "المدرسة", get: r => r.schoolName },
      { label: "وقت وتاريخ الدخول", get: r => r.loginLabel },
      { label: "وقت وتاريخ الخروج", get: r => r.logoutLabel }
    ];

    const parentCols = [
      { label: "ولي الأمر", get: r => r.personName },
      { label: "الطالب", get: r => r.extraInfo },
      { label: "وقت وتاريخ الدخول", get: r => r.loginLabel },
      { label: "وقت وتاريخ الخروج", get: r => r.logoutLabel }
    ];

    const visitorCols = [
      { label: "الزائر", get: r => r.personName },
      { label: "النشاط / البيان (حتى 200 حرف)", get: r => r.details },
      { label: "وقت وتاريخ الدخول", get: r => r.loginLabel },
      { label: "وقت وتاريخ الخروج", get: r => r.logoutLabel }
    ];

    const rewardCols = [
      { label: "الطالب", get: r => r.personName },
      { label: "المدرسة / الأستاذ", get: r => r.schoolName + (r.extraInfo && r.extraInfo !== "—" ? (" — " + r.extraInfo) : "") },
      { label: "المكافأة", get: r => r.details },
      { label: "التاريخ والوقت", get: r => r.loginLabel }
    ];

    const absenceCols = [
      { label: "الطالب", get: r => r.personName },
      { label: "المدرسة / الأستاذ", get: r => r.schoolName + (r.extraInfo && r.extraInfo !== "—" ? (" — " + r.extraInfo) : "") },
      { label: "الغياب / التاريخ", get: r => r.details },
      { label: "وقت التسجيل", get: r => r.loginLabel }
    ];

    mount.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:16px;">
        <div>
          <h3 style="margin:0;font-size:19px;font-weight:800;color:#1e242b;">السجل الكامل لحركات الدخول والخروج والنشاطات في المنصة</h3>
          <div style="font-size:13px;color:#525b65;margin-top:3px;">يشمل المدارس/المدراء، الأساتذة، الطلاب، أولياء الأمور، الزوار، المكافآت، والغيابات</div>
        </div>
        <div style="display:flex;gap:8px;">
          <button type="button" id="yusRefreshLedgerBtn" style="padding:7px 14px;border-radius:8px;border:1px solid #b85d19;background:#fff;color:#8e440e;font-weight:700;cursor:pointer;">تحديث السجل</button>
          <button type="button" id="yusClearLedgerBtn" style="padding:7px 14px;border-radius:8px;border:1px solid #c94a4a;background:#fff5f5;color:#9b1c1c;font-weight:700;cursor:pointer;">مسح سجل الحركات</button>
        </div>
      </div>

      ${buildTableHtml("1. سجل المدارس", schoolsList, schoolCols)}
      ${buildTableHtml("1م. سجل دخول وخروج المدراء", principals, entryCols)}
      ${buildTableHtml("2. سجل الأساتذة", teachers, entryCols)}
      ${buildTableHtml("3. سجل الطلاب", students, entryCols)}
      ${buildTableHtml("4. سجل أولياء الأمور", parents, parentCols)}
      ${buildTableHtml("5. سجل الزوار", visitors, visitorCols)}
      ${buildTableHtml("6. سجل المكافآت", rewards, rewardCols)}
      ${buildTableHtml("7. سجل الغيابات", absences, absenceCols)}
    `;

    document.getElementById("yusRefreshLedgerBtn").addEventListener("click", renderOwnerRecordsFullSuite);
    document.getElementById("yusClearLedgerBtn").addEventListener("click", function () {
      try {
        localStorage.removeItem(LEDGER_KEY);
        localStorage.removeItem(VISITOR_LOG_KEY);
      } catch (e) {}
      renderOwnerRecordsFullSuite();
    });
  }

  window.YusatirunActivityLedger = {
    recordRoleLogin: recordRoleLogin,
    markLogout: markLogoutForActiveSession,
    recordReward: recordReward,
    recordAbsence: recordAbsence,
    recordVisitorAction: recordVisitorAction,
    readLedger: readLedger,
    refresh: renderOwnerRecordsFullSuite
  };

  if (Router && typeof Router.setRoleRoute === "function" && !Router.__yusLedgerWrapped) {
    const origSet = Router.setRoleRoute.bind(Router);
    Router.setRoleRoute = function (payload) {
      const res = origSet(payload);
      if (payload && payload.registered && payload.role) {
        recordRoleLogin(payload);
      }
      return res;
    };
    Router.__yusLedgerWrapped = true;
  }

  window.addEventListener("pagehide", markLogoutForActiveSession);
  window.addEventListener("beforeunload", markLogoutForActiveSession);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", renderOwnerRecordsFullSuite);
  } else {
    renderOwnerRecordsFullSuite();
  }
  window.addEventListener("pageshow", renderOwnerRecordsFullSuite);
})();
