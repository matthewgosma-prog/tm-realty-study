/* TM Study accounts: email + password sign-in and cloud progress through Supabase.
 *
 * The quiz app already knows how to back up progress through a small storage
 * interface (window.claude.use("user") / use("db")) that it uses inside Claude.
 * This file provides that same interface backed by Supabase, so the app code
 * stays identical everywhere. With no Supabase config, it does nothing and the
 * app keeps progress on the device only.
 *
 * Needs window.TM_CFG = {url, anonKey, site, brand} and supabase-js loaded first.
 */
(function () {
  "use strict";
  const CFG = window.TM_CFG || {};
  if (!CFG.url || !CFG.anonKey || !window.supabase || !window.supabase.createClient) return;

  const sb = window.supabase.createClient(CFG.url, CFG.anonKey, {
    auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  window.__tmAuth = sb;
  const here = location.origin + location.pathname;

  async function currentUser() {
    try { const { data } = await sb.auth.getSession(); return data.session ? data.session.user : null; }
    catch (e) { return null; }
  }

  /* ---- storage interface the app expects ---- */
  const api = {
    user: { async id() { const u = await currentUser(); return u ? u.id : null; } },
    db: {
      doc() {
        return {
          async get() {
            const u = await currentUser(); if (!u) throw new Error("signed out");
            const { data, error } = await sb.from("progress").select("state").eq("user_id", u.id).maybeSingle();
            if (error) throw error;
            return { exists: !!data, data: () => (data ? data.state : null) };
          },
          async set(state) {
            const u = await currentUser(); if (!u) throw new Error("signed out");
            const { error } = await sb.from("progress").upsert({ user_id: u.id, state, updated_at: new Date().toISOString() });
            if (error) throw error;
          },
        };
      },
    },
  };
  window.claude = { use: async (name) => api[name] || null };

  /* ---- account button + dialog ---- */
  const css = `
#tmAcct{margin-left:auto;background:transparent;border:2px solid var(--bar-fg);color:var(--bar-fg);border-radius:10px;padding:6px 12px;font-weight:700;min-height:44px;max-width:44vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#tmDlg{border:0;border-radius:var(--r);padding:0;width:min(440px,calc(100vw - 32px));background:var(--card);color:var(--ink);box-shadow:0 20px 60px rgba(0,0,0,.4)}
#tmDlg::backdrop{background:rgba(0,0,0,.55)}
#tmDlg form{display:flex;flex-direction:column;gap:12px;padding:20px}
#tmDlg h2{font-family:var(--f-display);text-transform:uppercase;font-size:26px;margin:0}
#tmDlg label{display:flex;flex-direction:column;gap:4px;font-weight:700;font-size:15px}
#tmDlg input[type=email],#tmDlg input[type=password]{font:inherit;padding:12px;border:2px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);min-height:48px}
#tmDlg .chk{flex-direction:row;align-items:flex-start;gap:10px;font-weight:400;font-size:15px}
#tmDlg .chk input{width:22px;height:22px;margin-top:2px;flex:none}
#tmDlg .go{background:var(--accent);color:var(--accent-ink);border:2px solid var(--ink);border-radius:12px;font-weight:700;min-height:52px;font-size:18px}
#tmDlg .link{background:none;border:0;color:var(--ink);text-decoration:underline;padding:6px 0;text-align:left;min-height:36px}
#tmDlg .msg{font-size:15px;margin:0;min-height:1em}
#tmDlg .msg.err{color:var(--bad)} #tmDlg .msg.ok{color:var(--good)}
#tmDlg .x{position:absolute;top:8px;right:8px;background:none;border:0;font-size:28px;min-width:44px;min-height:44px;color:var(--muted)}
#tmDlg .small{font-size:13px;color:var(--muted);margin:0}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  let mode = "signin"; // signin | signup | reset | newpw | account
  let user = null;
  const dlg = document.createElement("dialog"); dlg.id = "tmDlg";

  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]); }

  function render(msg, kind) {
    const m = msg ? `<p class="msg ${kind || ""}" role="status">${esc(msg)}</p>` : `<p class="msg" role="status"></p>`;
    const close = `<button type="button" class="x" aria-label="Close" data-a="close">×</button>`;
    let body = "";
    if (mode === "account" && user) {
      body = `<h2>Your account</h2><p style="margin:0">Signed in as <b>${esc(user.email)}</b>. Your progress saves to your account and follows you to any phone or computer, on all three TM Study sites.</p>
        ${m}<button type="button" class="go" data-a="signout">Sign out</button>`;
    } else if (mode === "signup") {
      body = `<h2>Create account</h2><p class="small">Free. Saves your progress so it follows you between devices.</p>
        <label>Email<input type="email" name="email" autocomplete="email" required></label>
        <label>Password<input type="password" name="pw" autocomplete="new-password" minlength="8" required></label>
        <label class="chk"><input type="checkbox" name="optin"> Send me study tips and updates from Trademark. Unsubscribe anytime.</label>
        ${m}<button class="go">Create account</button>
        <button type="button" class="link" data-a="signin">Already have an account? Sign in</button>`;
    } else if (mode === "reset") {
      body = `<h2>Reset password</h2>
        <label>Email<input type="email" name="email" autocomplete="email" required></label>
        ${m}<button class="go">Email me a reset link</button>
        <button type="button" class="link" data-a="signin">Back to sign in</button>`;
    } else if (mode === "newpw") {
      body = `<h2>New password</h2>
        <label>New password<input type="password" name="pw" autocomplete="new-password" minlength="8" required></label>
        ${m}<button class="go">Save password</button>`;
    } else {
      body = `<h2>Sign in</h2><p class="small">Save your progress to your account so it follows you to any device.</p>
        <label>Email<input type="email" name="email" autocomplete="email" required></label>
        <label>Password<input type="password" name="pw" autocomplete="current-password" required></label>
        ${m}<button class="go">Sign in</button>
        <button type="button" class="link" data-a="signup">New here? Create a free account</button>
        <button type="button" class="link" data-a="reset">Forgot password?</button>`;
    }
    dlg.innerHTML = `<form method="dialog" novalidate style="position:relative">${close}${body}</form>`;
    const f = dlg.querySelector("form");
    f.addEventListener("submit", onSubmit);
    dlg.querySelectorAll("[data-a]").forEach((b) => b.addEventListener("click", () => onAction(b.dataset.a)));
  }

  function say(msg, kind) { const el = dlg.querySelector(".msg"); if (el) { el.textContent = msg; el.className = "msg " + (kind || ""); } }
  function busy(on) { const b = dlg.querySelector(".go"); if (b) { b.disabled = on; b.style.opacity = on ? ".6" : "1"; } }

  async function onAction(a) {
    if (a === "close") return dlg.close();
    if (a === "signout") { await sb.auth.signOut(); dlg.close(); return; }
    mode = a; render();
  }

  async function onSubmit(ev) {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const email = String(fd.get("email") || "").trim(), pw = String(fd.get("pw") || "");
    if (mode !== "newpw" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return say("Enter a valid email address.", "err");
    if ((mode === "signup" || mode === "newpw") && pw.length < 8) return say("Use at least 8 characters for the password.", "err");
    busy(true);
    try {
      if (mode === "signin") {
        const { error } = await sb.auth.signInWithPassword({ email, password: pw });
        if (error) throw error;
        dlg.close();
      } else if (mode === "signup") {
        const { data, error } = await sb.auth.signUp({
          email, password: pw,
          options: { emailRedirectTo: here, data: { site: CFG.site || "", email_opt_in: !!fd.get("optin") } },
        });
        if (error) throw error;
        if (data.session) dlg.close();
        else say("Check your email for a link to confirm your account. Open it on this device.", "ok");
      } else if (mode === "reset") {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: here });
        if (error) throw error;
        say("If that email has an account, a reset link is on its way. Open it on this device.", "ok");
      } else if (mode === "newpw") {
        const { error } = await sb.auth.updateUser({ password: pw });
        if (error) throw error;
        mode = "account"; render("Password saved.", "ok");
      }
    } catch (e) {
      const t = (e && e.message) || "Something went wrong. Try again.";
      say(/invalid login/i.test(t) ? "That email and password don't match." : /network|fetch/i.test(t) ? "No connection. Your progress is still saved on this device." : t, "err");
    }
    busy(false);
  }

  function paintButton() {
    const b = document.getElementById("tmAcct"); if (!b) return;
    b.textContent = user ? "Account" : "Sign in";
    b.setAttribute("aria-label", user ? "Account, signed in as " + user.email : "Sign in to save progress");
  }

  function mount() {
    const bar = document.querySelector("header.bar"); if (!bar) return;
    const b = document.createElement("button"); b.id = "tmAcct"; b.type = "button";
    b.addEventListener("click", () => { mode = user ? "account" : "signin"; render(); dlg.showModal(); });
    const back = document.getElementById("backBtn");
    bar.insertBefore(b, back || null);
    document.body.appendChild(dlg);
    paintButton();
  }

  /* After sign-in, sign-out or token refresh, re-run the app's own sync. */
  function appResync(signedIn) {
    try {
      if (signedIn) { if (typeof initSync === "function") initSync(); }
      else {
        // eslint-disable-next-line no-undef
        dbRef = null; syncState = "local"; if (typeof paintSync === "function") paintSync();
      }
    } catch (e) {}
  }

  sb.auth.onAuthStateChange((event, session) => {
    const was = user ? user.id : null;
    user = session ? session.user : null;
    paintButton();
    if (event === "PASSWORD_RECOVERY") { mode = "newpw"; render(); if (!dlg.open) dlg.showModal(); return; }
    if (event === "SIGNED_IN" && was !== (user && user.id)) appResync(true);
    if (event === "SIGNED_OUT") appResync(false);
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
