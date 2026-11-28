/* TM Study: "Turn on reminders" (Web Push). Load after account.js.
 * Needs window.TM_CFG = {url, anonKey, site, vapidPublic} and the site's sw.js with the push handlers (sw-push.js).
 * Mounts a button at the top of the "Study reminders" card (.tm-rem) or, if none, before the site footer.
 * iPhone/iPad: pushes only work from the Home Screen icon (iOS 16.4+), so Safari users get "Add to Home Screen" steps. */
(function () {
  const CFG = window.TM_CFG || {};
  const DECK = { gc: "builder", realty: "realestate", cdl: "cdl" }[CFG.site];
  if (!DECK || !CFG.vapidPublic) return;
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const sb = () => window.__tmAuth || (window.supabase && CFG.url && CFG.anonKey ? (window.__tmAuth = window.supabase.createClient(CFG.url, CFG.anonKey)) : null);
  const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York"; } catch (e) { return "America/New_York"; } };
  const key = s => { const p = "=".repeat((4 - s.length % 4) % 4); const b = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, c => c.charCodeAt(0)); };

  async function save(sub) {
    const j = sub.toJSON(), c = sb(); if (!c) throw new Error("no server");
    const { error } = await c.rpc("push_subscribe", { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_site: CFG.site, p_deck: DECK, p_tz: tz() });
    if (error) throw error;
  }
  async function current() { const r = await navigator.serviceWorker.ready; return r.pushManager.getSubscription(); }

  const box = document.createElement("div"); box.className = "tm-push";
  const btn = document.createElement("button"); btn.type = "button"; btn.className = "tm-rem-btn tm-push-btn";
  const note = document.createElement("p"); note.className = "tm-push-note";
  box.append(btn, note);

  function show(state, msg) {
    btn.hidden = state === "ios-safari" || state === "unsupported";
    btn.textContent = state === "on" ? "Reminders on · turn off" : "Turn on reminders";
    btn.dataset.state = state;
    note.innerHTML = msg || (state === "on"
      ? "You'll get a nudge at 7:15 AM, 12:15 PM, 4:45 PM and 8:30 PM, Monday to Saturday. Sign in and it will tell you how many questions are due."
      : state === "ios-safari"
      ? "<b>Want reminders on iPhone?</b> Tap the Share button, then <b>Add to Home Screen</b>. Open the site from the new icon and tap Turn on reminders there."
      : state === "unsupported"
      ? "This browser can't show reminders. Use the calendar option below instead."
      : state === "blocked"
      ? "Notifications are blocked for this site. Allow them in your phone's settings, then try again."
      : "Real phone notifications, 4 a day, Monday to Saturday, at those times where you are.");
  }

  btn.addEventListener("click", async () => {
    btn.disabled = true;
    try {
      const reg = await navigator.serviceWorker.ready;
      if (btn.dataset.state === "on") {
        const s = await reg.pushManager.getSubscription();
        if (s) { try { await sb()?.rpc("push_unsubscribe", { p_endpoint: s.endpoint }); } catch (e) {} await s.unsubscribe(); }
        show("off");
      } else {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") { show("blocked"); return; }
        const s = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(CFG.vapidPublic) });
        await save(s);
        show("on");
      }
    } catch (e) { show(btn.dataset.state, "Something went wrong turning reminders on. Check your connection and try again."); }
    finally { btn.disabled = false; }
  });

  async function init() {
    const card = document.querySelector(".tm-rem");
    if (card) { const h = card.querySelector("h2"); h ? h.after(box) : card.prepend(box); }
    else { const f = document.querySelector(".site-foot"); f ? f.before(box) : document.body.append(box); }
    if (!supported) { show(isIOS && !standalone ? "ios-safari" : "unsupported"); return; }
    if (Notification.permission === "denied") { show("blocked"); return; }
    try {
      const s = await current();
      show(s ? "on" : "off");
      if (s) save(s).catch(() => {});   // refresh time zone and attach the account if they signed in since
      const c = sb(); if (c) c.auth.onAuthStateChange(ev => { if (ev === "SIGNED_IN") current().then(x => x && save(x)).catch(() => {}); });
    } catch (e) { show("off"); }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
