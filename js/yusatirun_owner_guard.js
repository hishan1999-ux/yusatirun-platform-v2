(function () {
  const AUTH_KEY  = 'yusatirun_owner_auth_v2';
  const CREDS_KEY = 'yusatirun_owner_creds_v2';
  const DEFAULT_USER = 'owner@yusatirun.local';
  const DEFAULT_PASS = 'Yusatirun@2026';

  function getCreds() {
    try {
      const raw = localStorage.getItem(CREDS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.user && parsed.pass) {
          return { user: String(parsed.user), pass: String(parsed.pass) };
        }
      }
    } catch (_) {}
    return { user: DEFAULT_USER, pass: DEFAULT_PASS };
  }

  function verifyCreds(user, pass) {
    const c = getCreds();
    return String(user || '').trim().toLowerCase() === c.user.trim().toLowerCase() &&
           String(pass || '') === c.pass;
  }

  function updateCreds(oldUser, oldPass, newUser, newPass) {
    const uNew = String(newUser || '').trim();
    const pNew = String(newPass || '');
    if (!verifyCreds(oldUser, oldPass)) {
      return { ok: false, error: 'اسم المستخدم أو كلمة المرور القديمة غير صحيحة.' };
    }
    if (uNew.length < 3) {
      return { ok: false, error: 'اسم المستخدم الجديد يجب أن يكون 3 أحرف على الأقل.' };
    }
    if (pNew.length < 6) {
      return { ok: false, error: 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.' };
    }
    localStorage.setItem(CREDS_KEY, JSON.stringify({ user: uNew, pass: pNew }));
    return { ok: true };
  }

  window.YusatirunOwnerAuth = {
    getCreds,
    verifyCreds,
    updateCreds,
    logout() {
      sessionStorage.removeItem(AUTH_KEY);
      location.reload();
    }
  };

  function isAuthed() {
    return sessionStorage.getItem(AUTH_KEY) === '1';
  }

  function showLockScreen() {
    const style = document.createElement('style');
    style.id = 'yus-owner-guard-style';
    style.textContent = `
      html.yus-locked body > *:not(#yus-owner-lock) { display: none !important; }
      #yus-owner-lock {
        position: fixed; inset: 0; z-index: 999999;
        display: flex; align-items: center; justify-content: center;
        background: #0f172a; color: #f8fafc; font-family: system-ui, -apple-system, sans-serif;
        direction: rtl; padding: 20px;
      }
      .yus-lock-card {
        width: 100%; max-width: 390px; background: #1e293b;
        border: 1px solid #334155; border-radius: 14px; padding: 24px;
        box-shadow: 0 20px 50px rgba(0,0,0,.45);
      }
      .yus-lock-card h2 { margin: 0 0 6px; font-size: 20px; }
      .yus-lock-card p { margin: 0 0 18px; font-size: 13px; color: #cbd5e1; }
      .yus-lock-card label { display: block; font-size: 13px; margin-bottom: 6px; color: #e2e8f0; }
      .yus-lock-card input {
        width: 100%; box-sizing: border-box; padding: 10px 12px; margin-bottom: 14px;
        border-radius: 8px; border: 1px solid #475569; background: #0f172a; color: #fff; font-size: 14px;
      }
      .yus-lock-card button {
        width: 100%; padding: 11px; border: 0; border-radius: 8px;
        background: #d97706; color: #fff; font-weight: 700; font-size: 15px; cursor: pointer;
      }
      .yus-lock-err { color: #fca5a5; font-size: 13px; min-height: 18px; margin-bottom: 10px; }
      #yus-owner-logout-btn {
        position: fixed; bottom: 14px; left: 14px; z-index: 99990;
        padding: 8px 14px; border-radius: 8px; border: 1px solid #475569;
        background: #0f172a; color: #f8fafc; font-size: 13px; cursor: pointer;
      }
    `;
    document.documentElement.classList.add('yus-locked');
    document.head.appendChild(style);

    const overlay = document.createElement('div');
    overlay.id = 'yus-owner-lock';
    overlay.innerHTML = `
      <form class="yus-lock-card" id="yus-lock-form" autocomplete="off">
        <h2>بوابة دخول المالك</h2>
        <p>أدخل اسم المستخدم أو البريد الإلكتروني وكلمة المرور للوصول إلى لوحة التحكم.</p>
        <label for="yus-email">اسم المستخدم / البريد الإلكتروني</label>
        <input id="yus-email" type="text" required />
        <label for="yus-pass">كلمة المرور</label>
        <input id="yus-pass" type="password" required />
        <div class="yus-lock-err" id="yus-lock-err"></div>
        <button type="submit">دخول</button>
      </form>
    `;
    document.body.appendChild(overlay);

    document.getElementById('yus-lock-form').addEventListener('submit', function (e) {
      e.preventDefault();
      const user = document.getElementById('yus-email').value;
      const pass = document.getElementById('yus-pass').value;
      if (verifyCreds(user, pass)) {
        sessionStorage.setItem(AUTH_KEY, '1');
        overlay.remove();
        document.documentElement.classList.remove('yus-locked');
        mountLogoutButton();
      } else {
        document.getElementById('yus-lock-err').textContent = 'بيانات الدخول غير صحيحة.';
      }
    });
  }

  function mountLogoutButton() {
    if (document.getElementById('yus-owner-logout-btn')) return;
    const btn = document.createElement('button');
    btn.id = 'yus-owner-logout-btn';
    btn.type = 'button';
    btn.textContent = 'قفل اللوحة';
    btn.addEventListener('click', function () {
      sessionStorage.removeItem(AUTH_KEY);
      location.reload();
    });
    document.body.appendChild(btn);
  }

  if (!isAuthed()) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', showLockScreen);
    } else {
      showLockScreen();
    }
  } else {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mountLogoutButton);
    } else {
      mountLogoutButton();
    }
  }
})();
