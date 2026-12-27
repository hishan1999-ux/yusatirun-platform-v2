(function () {
  const ROUTE_KEY = "yusatirun_strict_role_v2";
  const STEPS_KEY = "yusatirun_back_steps_v2";
  const Store = window.YusatirunSchoolsStore;

  function wipeAllRoleState() {
    try { localStorage.removeItem(ROUTE_KEY); } catch (e) {}
    try { localStorage.removeItem("yusatirun_active_session_v1"); } catch (e) {}
    try { localStorage.removeItem("yusatirun_session"); } catch (e) {}
    try { sessionStorage.removeItem(ROUTE_KEY); } catch (e) {}
    try { sessionStorage.removeItem("yusatirun_active_session_v1"); } catch (e) {}
    try { sessionStorage.removeItem("yusatirun_session"); } catch (e) {}
    try { sessionStorage.removeItem(STEPS_KEY); } catch (e) {}
    try {
      if (Store && typeof Store.setSession === "function") {
        Store.setSession(null);
      }
    } catch (e) {}
  }

  function getStepsLeft() {
    try {
      const v = parseInt(sessionStorage.getItem(STEPS_KEY) || "3", 10);
      return Number.isNaN(v) ? 3 : v;
    } catch (e) {
      return 3;
    }
  }

  function setStepsLeft(n) {
    try {
      sessionStorage.setItem(STEPS_KEY, String(Math.max(0, n)));
    } catch (e) {}
  }

  function setRoleRoute(roleObj) {
    wipeAllRoleState();
    setStepsLeft(3);
    const record = Object.assign({ ts: Date.now() }, roleObj || {});
    const serialized = JSON.stringify(record);
    try { localStorage.setItem(ROUTE_KEY, serialized); } catch (e) {}
    try { sessionStorage.setItem(ROUTE_KEY, serialized); } catch (e) {}
    try {
      if (Store && typeof Store.setSession === "function") {
        Store.setSession(record);
      }
    } catch (e) {}
  }

  function readRoleRoute() {
    let raw = "";
    try { raw = sessionStorage.getItem(ROUTE_KEY) || ""; } catch (e) {}
    if (!raw) {
      try { raw = localStorage.getItem(ROUTE_KEY) || ""; } catch (e) {}
    }
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.role || !parsed.registered) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function isInPagesDir() {
    return (window.location.pathname || "").includes("/pages/");
  }

  function isHomeSeriesPage() {
    const file = currentFile();
    return !isInPagesDir() && (file === "" || file === "index.html");
  }

  function schoolForPrincipal(active) {
    if (!active || active.role !== "principal" || !active.registered || !active.schoolId) return null;
    try {
      if (Store && typeof Store.getSchoolById === "function") {
        return Store.getSchoolById(active.schoolId) || null;
      }
    } catch (e) {}
    return null;
  }

  function activeSessionConflicts(active) {
    try {
      const raw = sessionStorage.getItem("yusatirun_active_session") || localStorage.getItem("yusatirun_active_session");
      if (!raw) return false;
      const s = JSON.parse(raw);
      if (!s || !s.role) return false;
      if (s.role !== active.role) return true;
      if (active.role === "principal" && s.schoolId && active.schoolId && s.schoolId !== active.schoolId) return true;
    } catch (e) {}
    return false;
  }

  // مزامنة جلسة المتجر (Store) من مسار الدور المحفوظ قبل تشغيل سكربتات الصفحات
  function syncStoreSessionFromRoute() {
    if (currentFile() === "second_hub.html") return;
    const active = readRoleRoute();
    if (!active) return;
    if (active.role === "principal" && !schoolForPrincipal(active)) return;
    if (activeSessionConflicts(active)) return;
    try {
      if (Store && typeof Store.setSession === "function") {
        Store.setSession(active);
      }
    } catch (e) {}
  }

  function toPlatformHome() {
    return isInPagesDir() ? "../index.html" : "index.html";
  }

  function toSecondHub() {
    return isInPagesDir() ? "second_hub.html" : "pages/second_hub.html";
  }

  function toPanel(fileName) {
    return isInPagesDir() ? fileName : ("pages/" + fileName);
  }

  function currentFile() {
    const p = (window.location.pathname || "").split("/");
    return p[p.length - 1] || "";
  }

  function exitToSecondHub() {
    wipeAllRoleState();
    window.location.href = toSecondHub();
  }

  function guardPanels(active) {
    const file = currentFile();
    if (file === "principal_panel.html") {
      const school = schoolForPrincipal(active);
      if (!active || active.role !== "principal" || !active.registered || !school) {
        exitToSecondHub();
        return true;
      }
    }
    if (file === "teacher_panel.html" && (!active || active.role !== "teacher" || !active.registered)) {
      exitToSecondHub();
      return true;
    }
    return false;
  }

  function stepBackSmart() {
    const left = getStepsLeft() - 1;
    setStepsLeft(left);
    if (left <= 0 || window.history.length <= 1) {
      exitToSecondHub();
      return;
    }
    const before = window.location.href;
    window.history.back();
    setTimeout(function () {
      if (window.location.href === before) {
        exitToSecondHub();
      }
    }, 180);
  }

  function renderTopBar(active) {
    document.querySelectorAll("#yusRoleNavBar, #yusPrincipalNavBar").forEach(n => n.remove());
    if (!active || !active.registered) return;

    const file = currentFile();
    if (file === "second_hub.html") return;
    if (active.role === "principal" && file === "principal_panel.html") return;
    if (active.role === "teacher" && file === "teacher_panel.html") return;

    let badgeText = "";
    let panelFile = null;
    if (active.role === "principal") {
      badgeText = [
        active.principalName ? `المدير: ${active.principalName}` : "المدير",
        active.schoolName ? `المدرسة: ${active.schoolName}` : ""
      ].filter(Boolean).join(" | ");
      panelFile = "principal_panel.html";
    } else if (active.role === "teacher") {
      badgeText = active.teacherName ? `الأستاذ: ${active.teacherName}` : "الأستاذ";
      panelFile = "teacher_panel.html";
    } else if (active.role === "student") {
      badgeText = (active.studentName || "").trim();
    } else if (active.role === "parent") {
      badgeText = (active.parentName || "").trim();
    } else if (active.role === "visitor") {
      badgeText = (active.visitorName || "").trim();
    }

    const bar = document.createElement("div");
    bar.id = "yusRoleNavBar";
    bar.style.cssText = [
      "position:fixed",
      "top:10px",
      "left:10px",
      "right:10px",
      "z-index:99999",
      "display:flex",
      "align-items:center",
      "justify-content:space-between",
      "gap:10px",
      "flex-wrap:wrap",
      "background:rgba(255,255,255,0.98)",
      "border:1px solid #d6cbbd",
      "box-shadow:0 4px 16px rgba(0,0,0,0.10)",
      "padding:8px 14px",
      "border-radius:12px",
      "font-family:'Tajawal','Cairo',system-ui,sans-serif",
      "font-size:13px"
    ].join(";");

    const rightAction = panelFile
      ? `<button type="button" id="yusRouterDashBtn" style="padding:7px 14px;border-radius:8px;border:none;background:#b85d19;color:#fff;font-weight:700;cursor:pointer;">الانتقال إلى لوحة التحكم</button>`
      : ``;

    bar.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <button type="button" id="yusRouterBackBtn" style="padding:6px 12px;border-radius:8px;border:1px solid #cfc6ba;background:#f8f5f0;color:#1e242b;font-weight:700;cursor:pointer;">← الرجوع</button>
        ${badgeText ? `<span style="font-weight:700;color:#1e242b;">${badgeText.replace(/</g,"&lt;")}</span>` : ``}
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        ${rightAction}
        <button type="button" id="yusRouterExitBtn" style="padding:6px 12px;border-radius:8px;border:1px solid #d5c8b8;background:#fff;color:#8e440e;font-weight:700;cursor:pointer;">خروج</button>
      </div>
    `;

    document.body.appendChild(bar);

    document.getElementById("yusRouterBackBtn").addEventListener("click", function () {
      stepBackSmart();
    });

    const dashBtn = document.getElementById("yusRouterDashBtn");
    if (dashBtn && panelFile) {
      dashBtn.addEventListener("click", function () {
        window.location.href = toPanel(panelFile);
      });
    }

    document.getElementById("yusRouterExitBtn").addEventListener("click", function () {
      exitToSecondHub();
    });
  }

  // مربع «الدخول إلى التحكم بمدرستي» أسفل السلاسل في الصفحة الرئيسية — للمدير فقط
  function renderPrincipalSeriesBox(active) {
    const existing = document.getElementById("yusPrincipalControlBox");
    if (!isHomeSeriesPage()) {
      if (existing) existing.remove();
      return;
    }

    const school = schoolForPrincipal(active);
    if (!school || activeSessionConflicts(active)) {
      if (existing) existing.remove();
      return;
    }

    let box = existing;
    if (!box) {
      box = document.createElement("a");
      box.id = "yusPrincipalControlBox";
      box.style.cssText = [
        "display:flex",
        "flex-direction:column",
        "align-items:center",
        "justify-content:center",
        "gap:2px",
        "width:fit-content",
        "max-width:92%",
        "margin:18px auto 14px",
        "padding:10px 22px",
        "border:2px solid #0f3d5e",
        "border-radius:14px",
        "background:#f0f7ff",
        "color:#0f3d5e",
        "text-decoration:none",
        "box-shadow:0 4px 12px rgba(15,23,42,0.10)",
        "text-align:center",
        "cursor:pointer",
        "font-family:inherit"
      ].join(";");
      box.innerHTML = `
        <span style="font-size:15.5px;font-weight:900;line-height:1.4;">الدخول إلى التحكم بمدرستي</span>
        <span data-yus-principal-box-sub style="font-size:11.5px;font-weight:700;color:#475569;line-height:1.4;"></span>
      `;
      const main = document.querySelector(".main-shell main.staggered-columns, main.staggered-columns");
      if (main && main.parentNode) {
        main.parentNode.insertBefore(box, main.nextSibling);
      } else {
        (document.querySelector(".main-shell") || document.body).appendChild(box);
      }
    }
    box.setAttribute("href", toPanel("principal_panel.html"));
    box.setAttribute("data-school-id", school.id);
    box.setAttribute("aria-label", "الدخول إلى التحكم بمدرستي — " + (school.schoolName || ""));
    const sub = box.querySelector("[data-yus-principal-box-sub]");
    if (sub) {
      sub.textContent = (school.schoolName || active.schoolName || "") + " — لوحة مدير المدرسة (اللوحة 2)";
    }
    box.style.display = "flex";
  }

  function initRouter() {
    const file = currentFile();
    if (file === "second_hub.html") {
      wipeAllRoleState();
      document.querySelectorAll("#yusRoleNavBar, #yusPrincipalNavBar, #yusPrincipalControlBox").forEach(n => n.remove());
      return;
    }
    const active = readRoleRoute();
    if (guardPanels(active)) return;
    renderTopBar(active);
    renderPrincipalSeriesBox(active);
  }

  window.YusatirunRoleRouter = {
    wipeAllRoleState: wipeAllRoleState,
    setRoleRoute: setRoleRoute,
    readRoleRoute: readRoleRoute,
    toPlatformHome: toPlatformHome,
    toSecondHub: toSecondHub,
    toPanel: toPanel,
    stepBackSmart: stepBackSmart,
    exitToSecondHub: exitToSecondHub
  };

  syncStoreSessionFromRoute();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initRouter);
  } else {
    initRouter();
  }
  window.addEventListener("pageshow", initRouter);
})();
