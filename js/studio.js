(function () {
  var TOKEN_KEY = "lumina_token";
  var USER_KEY = "lumina_user";
  var GUEST_KEY = "lumina_guest";
  var SYNC_KEY = "kp_sync_ping";
  var syncChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("kp_studio_sync") : null;
  var toastTimer = null;

  function getToken() {
    return localStorage.getItem(TOKEN_KEY);
  }

  function getUser() {
    try {
      return JSON.parse(localStorage.getItem(USER_KEY));
    } catch {
      return null;
    }
  }

  function getGuest() {
    try {
      return JSON.parse(localStorage.getItem(GUEST_KEY));
    } catch {
      return null;
    }
  }

  function setAuth(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  function clearAuth() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  function clearGuest() {
    localStorage.removeItem(GUEST_KEY);
  }

  function isOwner() {
    var user = getUser();
    return Boolean(user && user.role === "owner" && getToken());
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function api(path, options) {
    options = Object.assign({}, options || {});
    var headers = Object.assign({}, options.headers || {});
    var token = getToken();
    if (token) headers["Authorization"] = "Bearer " + token;
    options.headers = headers;
    if (!options.method || options.method.toUpperCase() === "GET") {
      options.cache = "no-store";
    }

    return fetch(path, options).then(function (res) {
      var ct = res.headers.get("content-type") || "";
      var parser = ct.indexOf("application/json") >= 0
        ? res.json()
        : res.text().then(function (t) { return { error: t || ("Request failed (" + res.status + ")") }; });

      return parser.then(function (data) {
        if (!res.ok) {
          var msg = (data && (data.error || data.message)) || "Request failed (" + res.status + ")";
          if (res.status === 413) {
            msg = "File is too large for web upload (max ~4.5 MB per file on Vercel). Please compress or choose a smaller file.";
          }
          throw new Error(msg);
        }
        return data;
      });
    });
  }

  function showToast(text) {
    var toast = document.getElementById("kpSyncToast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "kpSyncToast";
      toast.className = "sync-toast";
      document.body.appendChild(toast);
    }
    toast.textContent = text;
    toast.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.remove("show");
    }, 1800);
  }

  function broadcastSync(kind) {
    var payload = { kind: kind || "all", ts: Date.now() };
    try {
      localStorage.setItem(SYNC_KEY, JSON.stringify(payload));
    } catch {}
    if (syncChannel) {
      try { syncChannel.postMessage(payload); } catch {}
    }
  }

  function triggerRefresh(showNotification) {
    window.dispatchEvent(new CustomEvent("kp:refresh", { detail: { manual: Boolean(showNotification) } }));
    if (showNotification) {
      showToast("Refreshed · Live data updated");
    }
  }

  function initKeyAndCrossTabSync() {
    if (syncChannel) {
      syncChannel.addEventListener("message", function () {
        triggerRefresh(false);
      });
    }
    window.addEventListener("storage", function (e) {
      if (e.key === SYNC_KEY) triggerRefresh(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      var tag = (e.target && e.target.tagName ? e.target.tagName : "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable)) {
        return;
      }
      if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        triggerRefresh(true);
      }
    });
    document.querySelectorAll("[data-refresh-btn]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        triggerRefresh(true);
      });
    });
  }

  function applyStudioData(studio) {
    if (!studio) return;
    window.LUMINA_STUDIO = studio;
    if (studio.name && document.title) {
      document.title = document.title.replace(/Lumina Atelier|KP Photography/g, studio.name);
    }

    document.querySelectorAll('[data-studio="name"]').forEach(function (el) {
      el.textContent = studio.name;
    });
    document.querySelectorAll('[data-studio="tagline"]').forEach(function (el) {
      el.textContent = studio.tagline;
    });
    document.querySelectorAll('[data-studio="eyebrow"]').forEach(function (el) {
      el.textContent = studio.eyebrow;
    });
    document.querySelectorAll('[data-studio="description"]').forEach(function (el) {
      el.textContent = studio.description;
    });
    document.querySelectorAll('[data-studio="phone"]').forEach(function (el) {
      el.textContent = studio.phone;
      if (el.tagName === "A") {
        el.href = "tel:" + String(studio.phone).replace(/[^\d+]/g, "");
      }
    });
    document.querySelectorAll('[data-studio="email"]').forEach(function (el) {
      el.textContent = studio.email;
      if (el.tagName === "A") {
        el.href = "mailto:" + studio.email;
      }
    });
    document.querySelectorAll('[data-studio="location"]').forEach(function (el) {
      el.textContent = studio.location;
    });
    document.querySelectorAll('[data-studio="hours"]').forEach(function (el) {
      el.textContent = studio.hours;
    });
    document.querySelectorAll('[data-studio="instagram"]').forEach(function (el) {
      el.textContent = studio.instagram;
    });
    document.querySelectorAll('[data-studio="logo"]').forEach(function (el) {
      if (studio.logoUrl) el.src = studio.logoUrl;
      el.alt = studio.name + " Logo";
    });

    var statsEl = document.getElementById("studioStats");
    if (statsEl && Array.isArray(studio.stats)) {
      statsEl.innerHTML = studio.stats
        .map(function (s) {
          return (
            '<div class="metric-box reveal visible">' +
            '<div class="metric-num">' + escapeHtml(s.num) + "</div>" +
            '<div class="metric-label">' + escapeHtml(s.label) + "</div>" +
            "</div>"
          );
        })
        .join("");
    }
  }

  function hydrateStudioBranding() {
    return api("/api/studio")
      .then(function (studio) {
        applyStudioData(studio);
        return studio;
      })
      .catch(function () {
        return null;
      });
  }

  function enforcePublicEntry() {
    var pageType = document.body ? document.body.dataset.page : "";
    if (pageType === "public" && !getGuest()) {
      window.location.replace("start.html");
      return false;
    }
    return true;
  }

  function renderNavActions() {
    var box = document.getElementById("navActions");
    if (!box) return;
    var pageType = document.body ? document.body.dataset.page : "";

    if (pageType === "host") {
      var user = getUser();
      if (user && user.role === "owner" && getToken()) {
        box.innerHTML =
          '<button type="button" class="refresh-pill-btn hide-sm" data-refresh-btn title="Press R to refresh">↻ Refresh (R)</button>' +
          '<span class="user-chip hide-sm">' + escapeHtml(user.name) + "</span>" +
          '<button type="button" class="btn btn-outline btn-sm" id="logoutBtn">Logout</button>';

        var btn = document.getElementById("logoutBtn");
        if (btn) {
          btn.addEventListener("click", function () {
            var done = function () {
              clearAuth();
              window.location.href = "host.html";
            };
            api("/api/auth/logout", { method: "POST" }).then(done, done);
          });
        }
      } else {
        box.innerHTML = "";
      }
      return;
    }

    // Public header: never show host login or dashboard links
    var guest = getGuest();
    if (guest && guest.name) {
      box.innerHTML =
        '<button type="button" class="refresh-pill-btn hide-sm" data-refresh-btn title="Press R to refresh">↻ Refresh (R)</button>' +
        '<span class="user-chip hide-sm">Hi, ' + escapeHtml(guest.name.split(" ")[0]) + "</span>" +
        '<a class="btn btn-primary btn-sm" href="about.html#contact">Enquire</a>' +
        '<button type="button" class="btn btn-outline btn-sm hide-sm" id="guestSignOutBtn">Switch Visitor</button>';

      var signOutBtn = document.getElementById("guestSignOutBtn");
      if (signOutBtn) {
        signOutBtn.addEventListener("click", function () {
          clearGuest();
          window.location.href = "start.html";
        });
      }
    } else {
      box.innerHTML = '<a class="btn btn-primary btn-sm" href="start.html">Visitor Sign-In</a>';
    }
  }

  function initNavToggle() {
    var toggle = document.getElementById("navToggle");
    var links = document.getElementById("navLinks");
    if (!toggle || !links) return;
    toggle.addEventListener("click", function () {
      links.classList.toggle("open");
    });
  }

  function initReveal() {
    var items = document.querySelectorAll(".reveal");
    if (!items.length) return;
    if ("IntersectionObserver" in window) {
      var obs = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              entry.target.classList.add("visible");
              obs.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.02, rootMargin: "0px 0px 80px 0px" }
      );
      items.forEach(function (el) {
        var rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight + 80) {
          el.classList.add("visible");
        } else {
          obs.observe(el);
        }
      });
    } else {
      items.forEach(function (el) { el.classList.add("visible"); });
    }
  }

  window.LuminaApp = {
    api: api,
    getToken: getToken,
    getUser: getUser,
    getGuest: getGuest,
    setAuth: setAuth,
    clearAuth: clearAuth,
    clearGuest: clearGuest,
    isOwner: isOwner,
    escapeHtml: escapeHtml,
    applyStudioData: applyStudioData,
    hydrateStudioBranding: hydrateStudioBranding,
    broadcastSync: broadcastSync,
    triggerRefresh: triggerRefresh,
    showToast: showToast,
    setGuest: function (info) {
      localStorage.setItem(GUEST_KEY, JSON.stringify(info || { guest: true }));
    },
  };

  document.addEventListener("DOMContentLoaded", function () {
    if (!enforcePublicEntry()) return;
    var yearEl = document.getElementById("year");
    if (yearEl) yearEl.textContent = String(new Date().getFullYear());
    initNavToggle();
    renderNavActions();
    initKeyAndCrossTabSync();
    initReveal();
    hydrateStudioBranding();
  });
})();
