(function () {
  const Router = window.YusatirunRoleRouter;
  const LOG_KEY = "yusatirun_visitor_log_v1";
  const MAX_LEN = 200;

  function currentFile() {
    const parts = (window.location.pathname || "").split("/");
    return parts[parts.length - 1] || "";
  }

  function formatStamp(ts) {
    const d = new Date(ts || Date.now());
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

  function truncate200(text) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    return clean.length > MAX_LEN ? clean.slice(0, MAX_LEN) : clean;
  }

  function readLogs() {
    try {
      const raw = localStorage.getItem(LOG_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function writeLogs(arr) {
    try {
      localStorage.setItem(LOG_KEY, JSON.stringify(arr.slice(-500)));
    } catch (e) {}
  }

  function getActiveVisitor() {
    if (!Router || typeof Router.readRoleRoute !== "function") return null;
    const active = Router.readRoleRoute();
    if (!active || !active.registered || active.role !== "visitor") return null;
    return active;
  }

  function recordVisitorActivity(activityType, textContent, explicitVisitorName) {
    const active = getActiveVisitor();
    const visitorName = (explicitVisitorName || (active && active.visitorName) || "").trim();
    if (!visitorName) return;

    const now = Date.now();
    const entry = {
      id: "vlog_" + now + "_" + Math.random().toString(36).slice(2, 6),
      visitorName: truncate200(visitorName),
      activityType: truncate200(activityType || "دخول زائر"),
      message: truncate200(textContent || "دخل المنصة كزائر"),
      ts: now,
      timeLabel: formatStamp(now)
    };

    const list = readLogs();
    list.push(entry);
    writeLogs(list);
    if (window.YusatirunActivityLedger && activityType !== 'دخول زائر') window.YusatirunActivityLedger.recordVisitorAction(visitorName, activityType, textContent);
    renderDashboardVisitorTable();
  }

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function mountVisitorTopBar() {
    document.querySelectorAll("#yusVisitorTopBar").forEach(n => n.remove());
    if (currentFile() === "second_hub.html") return;
    const visitor = getActiveVisitor();
    if (!visitor || !visitor.visitorName) return;

    const bar = document.createElement("div");
    bar.id = "yusVisitorTopBar";
    bar.style.cssText = [
      "position:fixed",
      "top:0",
      "left:0",
      "right:0",
      "z-index:99999",
      "background:#1b2026",
      "color:#fff",
      "border-bottom:2px solid #d97724",
      "padding:8px 16px",
      "display:flex",
      "align-items:center",
      "justify-content:space-between",
      "gap:10px",
      "font-family:'Tajawal','Cairo',system-ui,sans-serif",
      "font-size:14px",
      "font-weight:700",
      "box-shadow:0 4px 14px rgba(0,0,0,0.18)"
    ].join(";");

    bar.innerHTML = `
      <div>زائر: <span style="color:#f5b066;">${esc(visitor.visitorName)}</span></div>
      <div style="font-size:12px;color:#d6dde5;">مسار الزائر</div>
    `;
    document.body.appendChild(bar);
  }

  function hookVisitorInputs() {
    document.addEventListener("click", function (ev) {
      const visitor = getActiveVisitor();
      if (!visitor) return;
      const btn = ev.target && ev.target.closest ? ev.target.closest("button, [role='button'], input[type='submit']") : null;
      if (!btn) return;
      const txt = ((btn.textContent || btn.value || "") + " " + (btn.getAttribute("aria-label") || "")).trim();
      if (
        txt.includes("إرسال") ||
        txt.includes("ارسال") ||
        txt.includes("حفظ") ||
        txt.includes("نشر") ||
        txt.includes("إضافة") ||
        txt.includes("تعليق") ||
        txt.includes("مناقشة") ||
        txt.includes("اقتراح")
      ) {
        const container = btn.closest("form, [role='dialog'], .modal, .modal-card, #yusCommDialogV9, section, div") || document.body;
        const fields = Array.from(container.querySelectorAll("textarea, input[type='text'], input:not([type='hidden']):not([type='submit']):not([type='button'])"));
        const combined = fields
          .map(f => (f.value || "").trim())
          .filter(v => v && v !== visitor.visitorName)
          .join(" — ");

        let kind = "ملاحظة / نشاط زائر";
        const ctxText = (container.textContent || "") + " " + txt;
        if (ctxText.includes("اقتراح")) kind = "اقتراح";
        else if (ctxText.includes("الناشر")) kind = "رسالة للناشر";
        else if (ctxText.includes("المدرسة")) kind = "رسالة للمدرسة";
        else if (ctxText.includes("مناقشة")) kind = "مناقشة";
        else if (ctxText.includes("تعليق") || ctxText.includes("ملاحظة")) kind = "ملاحظة";

        if (combined) {
          recordVisitorActivity(kind, combined, visitor.visitorName);
        }
      }
    }, true);
  }

  function findVisitorTargetContainer() {
    const candidates = Array.from(document.querySelectorAll("section, .section, .tab-pane, .panel, .card, main > div, body > div"));
    return candidates.find(el => {
      if (!el || el.id === "yusDashboardVisitorLogSection") return false;
      const txt = (el.textContent || "");
      const hasVisitorWord = txt.includes("سجل الزوار") || txt.includes("سجلات الزوار") || txt.includes("الزوار");
      const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 1, height: 1 };
      return hasVisitorWord && rect.width > 120 && rect.height > 40;
    });
  }

  function renderDashboardVisitorTable() {
    const file = currentFile();
    if (!file.includes("dashboard") && !file.includes("owner")) return;

    const logs = readLogs().slice().reverse();
    let host = document.getElementById("yusDashboardVisitorLogSection");

    if (!host) {
      host = document.createElement("div");
      host.id = "yusDashboardVisitorLogSection";
      host.style.cssText = [
        "margin:18px auto",
        "max-width:1160px",
        "background:#fff",
        "border:1px solid #dfd4c5",
        "border-radius:14px",
        "padding:16px",
        "box-shadow:0 6px 20px rgba(0,0,0,0.06)",
        "font-family:'Tajawal','Cairo',system-ui,sans-serif",
        "text-align:right"
      ].join(";");
    }

    const targetParent = findVisitorTargetContainer();
    if (targetParent && host.parentNode !== targetParent) {
      targetParent.appendChild(host);
    } else if (!targetParent && !host.parentNode && document.body) {
      document.body.appendChild(host);
    }

    const rowsHtml = logs.length
      ? logs.map(item => `
          <tr>
            <td style="padding:10px;border-bottom:1px solid #eee5d8;font-weight:700;">${esc(item.visitorName)}</td>
            <td style="padding:10px;border-bottom:1px solid #eee5d8;color:#8e440e;font-weight:700;">${esc(item.activityType)}</td>
            <td style="padding:10px;border-bottom:1px solid #eee5d8;max-width:420px;word-break:break-word;">${esc(item.message || "—")}</td>
            <td style="padding:10px;border-bottom:1px solid #eee5d8;color:#555;white-space:nowrap;">${esc(item.timeLabel || formatStamp(item.ts))}</td>
          </tr>
        `).join("")
      : `<tr><td colspan="4" style="padding:14px;text-align:center;color:#777;">لا توجد سجلات زوار حتى الآن.</td></tr>`;

    host.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;flex-wrap:wrap;">
        <h3 style="margin:0;font-size:17px;font-weight:800;color:#1e242b;">سجل الزوار والنشاطات (الحد الأقصى للرسالة 200 حرف)</h3>
        <span style="font-size:12px;color:#666;">الإجمالي: ${logs.length}</span>
      </div>
      <div style="overflow-x:auto;">
        <table style="width:100%;border-collapse:collapse;font-size:13px;">
          <thead>
            <tr style="background:#f8f3ec;color:#1e242b;">
              <th style="padding:10px;border-bottom:2px solid #e2d5c3;text-align:right;">اسم الزائر</th>
              <th style="padding:10px;border-bottom:2px solid #e2d5c3;text-align:right;">النوع</th>
              <th style="padding:10px;border-bottom:2px solid #e2d5c3;text-align:right;">الرسالة / الملاحظة / الاقتراح</th>
              <th style="padding:10px;border-bottom:2px solid #e2d5c3;text-align:right;">التاريخ والوقت</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  window.YusatirunVisitorTracker = {
    record: recordVisitorActivity,
    readLogs: readLogs,
    refreshDashboard: renderDashboardVisitorTable
  };

  function init() {
    mountVisitorTopBar();
    renderDashboardVisitorTable();
    setTimeout(renderDashboardVisitorTable, 250);
  }

  hookVisitorInputs();
  document.addEventListener("click", function () {
    setTimeout(renderDashboardVisitorTable, 80);
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
  window.addEventListener("pageshow", init);
})();
