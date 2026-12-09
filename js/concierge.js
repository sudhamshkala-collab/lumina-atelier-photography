(function () {
  function showAlert(el, message, type) {
    if (!el) return;
    el.textContent = message;
    el.className = "form-alert show " + (type || "error");
  }

  function initEnquiryForm(formId, alertId, redirectOnSuccess) {
    var form = document.getElementById(formId);
    if (!form) return;
    var alertBox = document.getElementById(alertId);

    var params = new URLSearchParams(window.location.search);
    var pkgParam = params.get("package");
    var pkgEl = form.querySelector('[name="package"]');
    if (pkgParam && pkgEl) pkgEl.value = pkgParam;

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = form.querySelector('button[type="submit"]');
      var payload = {
        name: (form.querySelector('[name="name"]') || {}).value || "",
        phone: (form.querySelector('[name="phone"]') || {}).value || "",
        address: (form.querySelector('[name="address"]') || {}).value || "",
        eventType: (form.querySelector('[name="eventType"]') || {}).value || "",
        package: (form.querySelector('[name="package"]') || {}).value || "",
        notes: (form.querySelector('[name="notes"]') || {}).value || "",
      };

      btn.disabled = true;
      var originalLabel = btn.textContent;
      btn.textContent = "Submitting...";

      window.LuminaApp.api("/api/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
        .then(function () {
          window.LuminaApp.setGuest({
            name: payload.name,
            phone: payload.phone,
            address: payload.address,
          });
          window.LuminaApp.broadcastSync("enquiry");
          showAlert(
            alertBox,
            "Welcome, " + payload.name + ". Your details have been sent to KP Photography.",
            "success"
          );
          form.reset();
          if (redirectOnSuccess) {
            setTimeout(function () {
              window.location.href = redirectOnSuccess;
            }, 800);
          }
        })
        .catch(function (err) {
          showAlert(alertBox, err.message, "error");
        })
        .finally(function () {
          btn.disabled = false;
          btn.textContent = originalLabel;
        });
    });
  }

  function initHostLogin() {
    var form = document.getElementById("hostLoginForm");
    if (!form) return;
    var alertBox = document.getElementById("hostAlert");
    var toggleBtn = document.getElementById("toggleHostPassword");
    var passInput = document.getElementById("hostPassword");

    if (toggleBtn && passInput) {
      toggleBtn.addEventListener("click", function () {
        var hidden = passInput.type === "password";
        passInput.type = hidden ? "text" : "password";
        toggleBtn.textContent = hidden ? "Hide" : "Show";
      });
    }

    if (window.LuminaApp.isOwner()) {
      window.LuminaApp.api("/api/auth/me")
        .then(function () {
          showAlert(alertBox, "Already signed in as host. Opening Host Studio...", "success");
          setTimeout(function () {
            window.location.href = "admin.html";
          }, 450);
        })
        .catch(function () {
          window.LuminaApp.clearAuth();
        });
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = form.querySelector('button[type="submit"]');
      var email = document.getElementById("hostEmail").value.trim();
      var password = document.getElementById("hostPassword").value;

      btn.disabled = true;
      btn.textContent = "Verifying...";

      window.LuminaApp.api("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email, password: password }),
      })
        .then(function (res) {
          window.LuminaApp.setAuth(res.token, res.user);
          showAlert(alertBox, "Welcome back, " + res.user.name + ". Opening Host Studio...", "success");
          setTimeout(function () {
            window.location.href = "admin.html";
          }, 500);
        })
        .catch(function (err) {
          showAlert(alertBox, err.message, "error");
          btn.disabled = false;
          btn.textContent = "Sign In to Host Studio";
        });
    });
  }

  function initAdminDashboard() {
    var dashboardRoot = document.getElementById("adminDashboard");
    if (!dashboardRoot) return;

    if (!window.LuminaApp.isOwner()) {
      window.location.href = "host.html";
      return;
    }

    window.LuminaApp.api("/api/auth/me")
      .then(function (res) {
        var banner = document.getElementById("hostStorageBanner");
        if (banner && res) {
          banner.textContent = res.persistentStorage
            ? "Upload photos or videos directly — synced live and permanently to your public website."
            : "Upload photos or videos directly from your device. (Connect Vercel Blob storage to keep uploads permanently across deployments.)";
        }
      })
      .catch(function () {
        window.LuminaApp.clearAuth();
        window.location.href = "host.html";
      });

    // Tab switching
    var tabs = document.querySelectorAll(".admin-tab");
    var panels = document.querySelectorAll(".admin-panel");
    tabs.forEach(function (tab) {
      tab.addEventListener("click", function () {
        var target = tab.dataset.tab;
        tabs.forEach(function (t) { t.classList.toggle("active", t === tab); });
        panels.forEach(function (p) { p.classList.toggle("active", p.id === target); });
        if (target === "panelEnquiries") loadEnquiries(true);
        if (target === "panelMedia") loadAdminMedia(true);
      });
    });

    // 1. Simplified Host Media Upload (ONLY type + file(s))
    var mediaForm = document.getElementById("mediaUploadForm");
    var mediaTypeEl = document.getElementById("mediaType");
    var mediaFileEl = document.getElementById("mediaFile");
    var mediaAlert = document.getElementById("mediaAlert");
    var mediaList = document.getElementById("adminMediaList");

    if (mediaTypeEl && mediaFileEl) {
      mediaTypeEl.addEventListener("change", function () {
        mediaFileEl.accept = mediaTypeEl.value === "video" ? "video/*" : "image/*";
      });
    }

    var adminMediaItems = [];
    var lastAdminMediaSig = null;
    var lastAdminEnquirySig = null;
    var mediaTabBtn = document.querySelector('.admin-tab[data-tab="panelMedia"]');
    var enquiryTabBtn = document.querySelector('.admin-tab[data-tab="panelEnquiries"]');

    function renderAdminMediaList(items) {
      if (mediaTabBtn) {
        mediaTabBtn.textContent = "Photos & Videos (" + items.length + ")";
      }
      if (!items.length) {
        mediaList.innerHTML = '<p class="mono" style="color:var(--ink-muted);">No photos or videos uploaded yet.</p>';
        return;
      }
      mediaList.innerHTML = "";
      items.forEach(function (item) {
        var row = document.createElement("div");
        row.className = "media-row";

        var thumb = document.createElement("div");
        thumb.className = "media-thumb";
        if (item.type === "photo") {
          var img = document.createElement("img");
          img.src = item.url;
          img.alt = "Photo";
          thumb.appendChild(img);
        } else {
          var vid = document.createElement("video");
          vid.muted = true;
          vid.playsInline = true;
          vid.preload = "metadata";
          var src = document.createElement("source");
          src.src = item.url;
          src.type = item.mimeType || "video/mp4";
          vid.appendChild(src);
          thumb.appendChild(vid);
        }

        var info = document.createElement("div");
        var dateStr = item.createdAt ? new Date(item.createdAt).toLocaleString() : "";
        info.innerHTML =
          "<strong>" + (item.type === "photo" ? "Photo" : "Video") + "</strong>" +
          '<div class="mono" style="font-size:0.72rem;color:var(--ink-muted);margin-top:0.2rem;">' +
          window.LuminaApp.escapeHtml(dateStr || "Live on website") +
          "</div>";

        var del = document.createElement("button");
        del.type = "button";
        del.className = "btn btn-danger-outline btn-sm";
        del.textContent = "Delete";
        del.addEventListener("click", function () {
          if (!window.confirm("Remove this " + item.type + " from the website?")) return;
          window.LuminaApp.api("/api/media/" + encodeURIComponent(item.id), { method: "DELETE" })
            .then(function () {
              adminMediaItems = adminMediaItems.filter(function (m) { return m.id !== item.id; });
              lastAdminMediaSig = adminMediaItems.map(function (i) { return i.id + ":" + i.url; }).join("|");
              renderAdminMediaList(adminMediaItems);
              window.LuminaApp.broadcastSync("media");
              showAlert(mediaAlert, "Removed from website.", "success");
            })
            .catch(function (err) {
              showAlert(mediaAlert, err.message, "error");
            });
        });

        row.appendChild(thumb);
        row.appendChild(info);
        row.appendChild(del);
        mediaList.appendChild(row);
      });
    }

    function loadAdminMedia(force) {
      window.LuminaApp.api("/api/media?_=" + Date.now())
        .then(function (items) {
          var sig = (items || []).map(function (i) { return i.id + ":" + i.url; }).join("|");
          if (!force && sig === lastAdminMediaSig) return;
          lastAdminMediaSig = sig;
          adminMediaItems = items || [];
          renderAdminMediaList(adminMediaItems);
        })
        .catch(function (err) {
          mediaList.innerHTML = '<p class="mono">' + window.LuminaApp.escapeHtml(err.message) + "</p>";
        });
    }

    function prepareImageForUpload(file) {
      return new Promise(function (resolve) {
        var maxBytes = 3.2 * 1024 * 1024;
        var compressible = /^image\/(jpeg|jpg|png|webp)$/i.test(file.type || "");
        if (!compressible || file.size <= maxBytes) {
          resolve(file);
          return;
        }
        var img = new Image();
        var objUrl = URL.createObjectURL(file);
        img.onload = function () {
          URL.revokeObjectURL(objUrl);
          var maxDim = 2200;
          var scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          var w = Math.max(1, Math.round(img.width * scale));
          var h = Math.max(1, Math.round(img.height * scale));
          var canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          canvas.toBlob(function (blob) {
            if (!blob) {
              resolve(file);
              return;
            }
            var baseName = file.name.replace(/\.[^.]+$/, "") || "photo";
            resolve(new File([blob], baseName + ".jpg", { type: "image/jpeg" }));
          }, "image/jpeg", 0.88);
        };
        img.onerror = function () {
          URL.revokeObjectURL(objUrl);
          resolve(file);
        };
        img.src = objUrl;
      });
    }

    if (mediaForm) {
      mediaForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        var btn = mediaForm.querySelector('button[type="submit"]');
        var type = mediaTypeEl.value;
        var files = mediaFileEl.files ? Array.from(mediaFileEl.files) : [];

        if (!files.length) {
          showAlert(mediaAlert, "Please select at least one photo or video file.", "error");
          return;
        }

        btn.disabled = true;
        var uploadedCount = 0;

        try {
          for (var i = 0; i < files.length; i++) {
            var rawFile = files[i];
            btn.textContent = "Uploading " + (i + 1) + " of " + files.length + "...";
            var uploadFile = type === "photo" ? await prepareImageForUpload(rawFile) : rawFile;
            var fd = new FormData();
            fd.append("type", type);
            fd.append("file", uploadFile);
            var created = await window.LuminaApp.api("/api/media", { method: "POST", body: fd });
            if (created && created.id) {
              adminMediaItems.unshift(created);
              lastAdminMediaSig = adminMediaItems.map(function (m) { return m.id + ":" + m.url; }).join("|");
              renderAdminMediaList(adminMediaItems);
            }
            uploadedCount += 1;
          }
          showAlert(
            mediaAlert,
            "Uploaded " + uploadedCount + " " + type + (uploadedCount === 1 ? "" : "s") + " — now live on both Host and Public websites!",
            "success"
          );
          window.LuminaApp.broadcastSync("media");
          mediaForm.reset();
          mediaTypeEl.value = type;
          mediaFileEl.accept = type === "video" ? "video/*" : "image/*";
        } catch (err) {
          showAlert(mediaAlert, err.message, "error");
          if (uploadedCount > 0) loadAdminMedia(true);
        } finally {
          btn.disabled = false;
          btn.textContent = "Upload to Website";
        }
      });
    }

    // 2. Client Enquiries (Name, Contact Number, Event Address)
    var enquiryList = document.getElementById("adminEnquiryList");
    var enquiryAlert = document.getElementById("enquiryAlert");

    function loadEnquiries(force) {
      window.LuminaApp.api("/api/enquiries?_=" + Date.now())
        .then(function (items) {
          if (enquiryTabBtn) {
            enquiryTabBtn.textContent = "Client Enquiries (" + (items ? items.length : 0) + ")";
          }
          var sig = (items || []).map(function (e) { return e.id + ":" + e.status; }).join("|");
          if (!force && sig === lastAdminEnquirySig) return;
          lastAdminEnquirySig = sig;
          if (!items.length) {
            enquiryList.innerHTML = '<p class="mono" style="color:var(--ink-muted);">No client enquiries yet.</p>';
            return;
          }
          enquiryList.innerHTML = "";
          items.forEach(function (enq) {
            var card = document.createElement("div");
            card.className = "enquiry-card";
            var dateStr = enq.createdAt ? new Date(enq.createdAt).toLocaleString() : "";

            card.innerHTML =
              '<div class="enquiry-top">' +
              "<div><strong>" + window.LuminaApp.escapeHtml(enq.name) + "</strong> · " +
              '<span class="mono" style="font-size:0.8rem;color:var(--ink-soft);">' +
              window.LuminaApp.escapeHtml(enq.phone || enq.email || "") +
              "</span></div>" +
              '<span class="status-badge ' + window.LuminaApp.escapeHtml(enq.status) + '">' +
              window.LuminaApp.escapeHtml(enq.status) +
              "</span></div>" +
              '<div style="font-size:0.9rem;color:var(--ink-soft);"><strong>Event Address:</strong> ' +
              window.LuminaApp.escapeHtml(enq.address || "Not provided") +
              "</div>" +
              (enq.notes || enq.eventType || enq.package
                ? '<div class="mono" style="font-size:0.74rem;color:var(--ink-muted);">' +
                  window.LuminaApp.escapeHtml(
                    [enq.eventType, enq.package, enq.notes, dateStr].filter(Boolean).join(" · ")
                  ) +
                  "</div>"
                : '<div class="mono" style="font-size:0.74rem;color:var(--ink-muted);">' +
                  window.LuminaApp.escapeHtml(dateStr) +
                  "</div>");

            var controls = document.createElement("div");
            controls.style.display = "flex";
            controls.style.flexWrap = "wrap";
            controls.style.gap = "0.6rem";
            controls.style.alignItems = "center";

            var select = document.createElement("select");
            select.style.padding = "0.4rem 0.7rem";
            select.style.borderRadius = "6px";
            select.style.border = "1px solid var(--border-strong)";
            ["new", "contacted", "booked", "archived"].forEach(function (st) {
              var opt = document.createElement("option");
              opt.value = st;
              opt.textContent = "Status: " + st.charAt(0).toUpperCase() + st.slice(1);
              if (enq.status === st) opt.selected = true;
              select.appendChild(opt);
            });
            select.addEventListener("change", function () {
              window.LuminaApp.api("/api/enquiries/" + encodeURIComponent(enq.id), {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ status: select.value }),
              })
                .then(function () {
                  showAlert(enquiryAlert, "Updated enquiry status.", "success");
                  loadEnquiries(true);
                })
                .catch(function (err) {
                  showAlert(enquiryAlert, err.message, "error");
                });
            });

            var delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "btn btn-danger-outline btn-sm";
            delBtn.textContent = "Delete";
            delBtn.addEventListener("click", function () {
              if (!window.confirm("Delete enquiry from " + enq.name + "?")) return;
              window.LuminaApp.api("/api/enquiries/" + encodeURIComponent(enq.id), { method: "DELETE" })
                .then(function () {
                  showAlert(enquiryAlert, "Enquiry deleted.", "success");
                  loadEnquiries(true);
                })
                .catch(function (err) {
                  showAlert(enquiryAlert, err.message, "error");
                });
            });

            controls.appendChild(select);
            controls.appendChild(delBtn);
            card.appendChild(controls);
            enquiryList.appendChild(card);
          });
        })
        .catch(function (err) {
          enquiryList.innerHTML = '<p class="mono">' + window.LuminaApp.escapeHtml(err.message) + "</p>";
        });
    }

    // 3. Security & Change Password Form
    var secForm = document.getElementById("changePasswordForm");
    var secAlert = document.getElementById("securityAlert");
    if (secForm) {
      secForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var cur = document.getElementById("secCurrentPassword").value;
        var next = document.getElementById("secNewPassword").value;
        var confirm = document.getElementById("secConfirmPassword").value;
        var btn = secForm.querySelector('button[type="submit"]');

        if (next !== confirm) {
          showAlert(secAlert, "New passwords do not match.", "error");
          return;
        }
        btn.disabled = true;
        btn.textContent = "Updating...";

        window.LuminaApp.api("/api/auth/change-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ currentPassword: cur, newPassword: next }),
        })
          .then(function () {
            showAlert(secAlert, "Owner password updated.", "success");
            secForm.reset();
          })
          .catch(function (err) {
            showAlert(secAlert, err.message, "error");
          })
          .finally(function () {
            btn.disabled = false;
            btn.textContent = "Update Owner Password";
          });
      });
    }

    function refreshAdminDashboard(force) {
      if (!force && document.hidden) return;
      loadAdminMedia(Boolean(force));
      loadEnquiries(Boolean(force));
    }

    loadAdminMedia(true);
    loadEnquiries(true);
    setInterval(function () { refreshAdminDashboard(false); }, 2000);
    window.addEventListener("focus", function () { refreshAdminDashboard(false); });
    document.addEventListener("visibilitychange", function () { refreshAdminDashboard(false); });
    window.addEventListener("kp:refresh", function (e) {
      refreshAdminDashboard(Boolean(e && e.detail && e.detail.manual));
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    initEnquiryForm("startEnquiryForm", "startAlert", "index.html");
    initEnquiryForm("contactEnquiryForm", "contactAlert", null);
    initHostLogin();
    initAdminDashboard();
  });
})();
