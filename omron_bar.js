(function () {
  var mount = document.getElementById("omron-bar");
  if (!mount) return;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c];
    });
  }

  function fmtSync(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s || "");
    if (!m) return s || "";
    var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var h = +m[4];
    var ap = h >= 12 ? "PM" : "AM";
    h = h % 12; if (h === 0) h = 12;
    return months[+m[2] - 1] + " " + (+m[3]) + ", " + m[1] + " · " + h + ":" + m[5] + " " + ap;
  }

  function render(st, msg, isErr, forceForm) {
    var inner = '<div class="card sync-card"><div class="sync-row"><div class="sync-title">🩺 OMRON cloud</div>';
    if (st && st.configured && !forceForm) {
      inner += '<div class="sync-status">' + (st.last_sync ? "Last synced " + esc(fmtSync(st.last_sync)) : "Connected — not synced yet") + (st.auto_sync ? " · 🔄 Auto-sync daily" : "") + '</div>';
      inner += '<button type="button" class="sync-btn" id="om-sync">⟳ Sync now</button>';
      inner += '<button type="button" class="sync-linkbtn" id="om-replace">Use different account</button>';
    } else {
      inner += '<div class="sync-status">Sign in with your OMRON account to pull readings straight from OMRON\u2019s cloud.</div>';
      inner += '<form class="sync-form" id="om-form">'
        + '<input type="email" id="om-email" placeholder="OMRON account email" autocomplete="username" required>'
        + '<input type="password" id="om-pass" placeholder="OMRON password" autocomplete="current-password" required>'
        + '<button type="submit" class="sync-btn">Save &amp; Sync</button></form>';
      inner += '<div class="sync-note">Saved only on this Mac, in the app\u2019s own settings file — never sent anywhere except OMRON\u2019s own cloud. Readings arrive with their exact time and pulse.</div>';
    }
    inner += "</div>";
    if (msg) inner += '<div class="sync-msg' + (isErr ? " err" : "") + '">' + esc(msg) + "</div>";
    inner += "</div>";
    mount.innerHTML = inner;

    var form = document.getElementById("om-form");
    if (form) form.addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = form.querySelector("button[type=submit]");
      btn.disabled = true; btn.textContent = "Saving…";
      fetch("/api/omron/config", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          email: document.getElementById("om-email").value.trim(),
          password: document.getElementById("om-pass").value,
        }),
      }).then(function (r) { return r.json(); }).then(function (d) {
        if (!d.ok) { render(st, d.error || "Could not save.", true, true); return; }
        doSync();
      }).catch(function () { render(st, "Could not reach the app — try again.", true, true); });
    });

    var syncBtn = document.getElementById("om-sync");
    if (syncBtn) syncBtn.addEventListener("click", doSync);

    var replaceBtn = document.getElementById("om-replace");
    if (replaceBtn) replaceBtn.addEventListener("click", function () { render(st, "", false, true); });
  }

  function doSync() {
    render({configured: true}, "", false, false);
    var btn = document.getElementById("om-sync");
    if (btn) { btn.disabled = true; btn.textContent = "Syncing…"; }
    fetch("/api/omron/sync", {method: "POST"}).then(function (r) { return r.json(); }).then(function (d) {
      if (!d.ok) {
        fetchStatus(d.error || "Sync failed.", true);
        return;
      }
      var msg = "Synced ✓ · " + d.pulled + " readings from OMRON cloud, " + d.appended + " new · "
        + d.range.start + " → " + d.range.end + ". Reloading with the new readings…";
      fetchStatus(msg, false);
      setTimeout(function () { location.reload(); }, 1400);
    }).catch(function () { fetchStatus("Could not reach the app — try again.", true); });
  }

  function fetchStatus(msg, isErr) {
    fetch("/api/omron/status").then(function (r) { return r.json(); }).then(function (st) {
      render(st, msg, isErr, false);
    }).catch(function () { render(null, msg || "Could not reach the app.", true, false); });
  }

  fetchStatus("", false);
})();
