(function () {
  const INBOX_KEY = "yusatirun_top_inbox_boards_v1";
  const LEGACY_MSG_KEY = "yusatirun_messages_v1";
  const Router = window.YusatirunRoleRouter;
  const MAX_LEN = 200;

  function currentFile() {
    const parts = (window.location.pathname || "").split("/");
    return parts[parts.length - 1] || "";
  }

  function clip200(v) {
    const s = String(v || "").replace(/\s+/g, " ").trim();
    return s.length > MAX_LEN ? s.slice(0, MAX_LEN) : s;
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

  function esc(v) {
    return String(v || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function detectRoleLabel(explicitRole) {
    const map = {
      student: "طالب",
      parent: "ولي أمر",
      teacher: "أستاذ",
      principal: "مدير مدرسة",
      visitor: "زائر",
      owner: "مالك"
    };
    if (explicitRole) {
      const low = String(explicitRole).trim().toLowerCase();
      if (map[low]) return map[low];
      return clip200(explicitRole);
    }
    try {
      if (Router && typeof Router.readRoleRoute === "function") {
        const active = Router.readRoleRoute();
        if (active && active.role && map[active.role]) return map[active.role];
      }
    } catch (e) {}
    return "زائر";
  }

  function readBoardItems() {
    try {
      const raw = localStorage.getItem(INBOX_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function writeBoardItems(arr) {
    try {
      localStorage.setItem(INBOX_KEY, JSON.stringify(arr.slice(-1000)));
    } catch (e) {}
  }

  function migrateLegacyMessages() {
    const items = readBoardItems();
    const seen = new Set(items.map(x => x.id));
    let changed = false;

    try {
      const raw = localStorage.getItem(LEGACY_MSG_KEY);
      const legacy = raw ? JSON.parse(raw) : [];
      if (Array.isArray(legacy)) {
        legacy.forEach((m, idx) => {
          const id = "leg_" + (m.ts || idx) + "_" + idx;
          if (!seen.has(id)) {
            seen.add(id);
            const bucket = m.type === "suggestion" ? "suggestion" : (m.type === "publisher" ? "publisher" : "school");
            items.push({
              id: id,
              bucket: bucket,
              senderName: clip200(m.name || "زائر"),
              roleLabel: detectRoleLabel(m.roleLabel || m.role),
              text: clip200(m.message || m.text || ""),
              ts: m.ts || Date.now(),
              timeLabel: formatStamp(m.ts || Date.now())
            });
            changed = true;
          }
        });
      }
    } catch (e) {}

    if (changed) writeBoardItems(items);
    return items;
  }

  function addBoardEntry(bucket, senderName, text, explicitRole) {
    const cleanText = clip200(text);
    if (!cleanText) return;
    const cleanName = clip200(senderName || "زائر");
    const roleLabel = detectRoleLabel(explicitRole);
    const now = Date.now();

    const items = readBoardItems();
    const entry = {
      id: "top_" + now + "_" + Math.random().toString(36).slice(2, 6),
      bucket: bucket,
      senderName: cleanName,
      roleLabel: roleLabel,
      text: cleanText,
      ts: now,
      timeLabel: formatStamp(now)
    };
    items.push(entry);
    writeBoardItems(items);
    renderTopThreeBoards();
  }

  function renderSingleBoard(title, rows) {
    const trs = rows.length
      ? rows.map(r => `
          <tr>
            <td style="padding:10px;border-bottom:1px solid #eee5d8;font-weight:700;">${esc(r.senderName)}</td>
            <td style="padding:10px;border-bottom:1px solid #eee5d8;color:#8e440e;font-weight:700;white-space:nowrap;">${esc(r.roleLabel)}</td>
            <td style="padding:10px;border-bottom:1px solid #eee5d8;max-width:460px;word-break:break-word;">${esc(r.text)}</td>
            <td style="padding:10px;border-bottom:1px solid #eee5d8;color:#555;white-space:nowrap;">${esc(r.timeLabel || formatStamp(r.ts))}</td>
          </tr>
        `).join("")
      : `<tr><td colspan="4" style="padding:14px;text-align:center;color:#777;">لا توجد سجلات حتى الآن.</td></tr>`;

    return `
      <div style="background:#fff;border:1px solid #dfd4c5;border-radius:14px;padding:16px;margin-bottom:16px;box-shadow:0 6px 20px rgba(0,0,0,0.06);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;">
          <h3 style="margin:0;font-size:17px;font-weight:800;color:#1e242b;">${esc(title)}</h3>
          <span style="font-size:12px;color:#666;">الإجمالي: ${rows.length}</span>
        </div>
        <div style="overflow-x:auto;">
          <table style="width:100%;border-collapse:collapse;font-size:13px;">
            <thead>
              <tr style="background:#f8f3ec;color:#1e242b;">
                <th style="padding:10px;border-bottom:2px solid #e2d5c3;text-align:right;">الاسم</th>
                <th style="padding:10px;border-bottom:2px solid #e2d5c3;text-align:right;">الصفة</th>
                <th style="padding:10px;border-bottom:2px solid #e2d5c3;text-align:right;">النص (حد أقصى 200 حرف)</th>
                <th style="padding:10px;border-bottom:2px solid #e2d5c3;text-align:right;">التاريخ والوقت</th>
              </tr>
            </thead>
            <tbody>${trs}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderTopThreeBoards() {
    if (!currentFile().includes("owner_records")) return;

    const all = migrateLegacyMessages().slice().reverse();
    const publisherMsgs = all.filter(x => x.bucket === "publisher");
    const schoolMsgs = all.filter(x => x.bucket === "school");
    const suggestions = all.filter(x => x.bucket === "suggestion");

    let host = document.getElementById("yusTopThreeBoardsHost");
    if (!host) {
      host = document.createElement("div");
      host.id = "yusTopThreeBoardsHost";
      host.style.cssText = [
        "max-width:1160px",
        "margin:16px auto",
        "font-family:'Tajawal','Cairo',system-ui,sans-serif",
        "text-align:right"
      ].join(";");

      const fullSuite = document.getElementById("yusOwnerFullMovementSuite");
      if (fullSuite && fullSuite.parentNode) {
        fullSuite.parentNode.insertBefore(host, fullSuite);
      } else {
        const mainEl = document.querySelector("main") || document.body;
        mainEl.appendChild(host);
      }
    }

    host.innerHTML =
      renderSingleBoard("الرسائل الموجهة للناشر", publisherMsgs) +
      renderSingleBoard("الرسائل الموجهة للمدرسة", schoolMsgs) +
      renderSingleBoard("الاقتراحات", suggestions);
  }

  function hookSubmissions() {
    document.addEventListener("click", function (ev) {
      const btn = ev.target && ev.target.closest ? ev.target.closest("button, [role='button'], input[type='submit']") : null;
      if (!btn) return;
      const bTxt = ((btn.textContent || btn.value || "") + " " + (btn.getAttribute("aria-label") || "")).trim();
      if (
        !bTxt.includes("إرسال") &&
        !bTxt.includes("ارسال") &&
        !bTxt.includes("إضافة اقتراح") &&
        !bTxt.includes("اضافة اقتراح") &&
        !bTxt.includes("إضافة رسالة") &&
        !bTxt.includes("اضافة رسالة") &&
        !bTxt.includes("حفظ")
      ) {
        return;
      }

      const box = btn.closest("form, [role='dialog'], .modal, .modal-card, #yusCommDialogV9, .card, section, div") || document.body;
      const boxText = (box.textContent || "") + " " + bTxt;

      let bucket = null;
      if (boxText.includes("اقتراح")) bucket = "suggestion";
      else if (boxText.includes("الناشر")) bucket = "publisher";
      else if (boxText.includes("المدرسة")) bucket = "school";
      if (!bucket) return;

      const inputs = Array.from(box.querySelectorAll("input[type='text'], input:not([type='hidden']):not([type='submit']):not([type='button'])"));
      const areas = Array.from(box.querySelectorAll("textarea"));

      const senderName = (inputs[0] && inputs[0].value ? inputs[0].value : "").trim() || "زائر";
      const explicitRoleInput = inputs.length > 1 ? (inputs[1].value || "").trim() : "";
      const msgVal = (
        (areas[0] && areas[0].value ? areas[0].value : "") ||
        (inputs[inputs.length - 1] && inputs[inputs.length - 1] !== inputs[0] ? inputs[inputs.length - 1].value : "") ||
        ""
      ).trim();

      if (msgVal) {
        addBoardEntry(bucket, senderName, msgVal, explicitRoleInput);
      }
    }, true);
  }

  window.YusatirunTopInboxBoards = {
    addEntry: addBoardEntry,
    readAll: readBoardItems,
    refresh: renderTopThreeBoards
  };

  hookSubmissions();

  function init() {
    renderTopThreeBoards();
    setTimeout(renderTopThreeBoards, 150);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
  window.addEventListener("pageshow", init);
})();
