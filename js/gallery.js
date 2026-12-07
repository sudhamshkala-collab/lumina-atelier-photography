(function () {
  var allPhotos = [];
  var filteredPhotos = [];
  var activeCategory = "All";
  var currentLightboxIndex = 0;
  var ownerVerified = false;

  function makePhotoCard(item, index) {
    var fig = document.createElement("figure");
    fig.className = "gallery-item";
    if (activeCategory === "All" && (index === 0 || index === 5)) {
      fig.classList.add("featured-tall");
    }
    fig.dataset.index = String(index);

    var img = document.createElement("img");
    img.src = item.url;
    img.alt = item.title || "Photo Frame";
    img.loading = "lazy";

    var overlay = document.createElement("figcaption");
    overlay.className = "gallery-overlay";

    var meta = document.createElement("div");
    meta.className = "mono";
    meta.textContent = [item.category || "Editorial", item.camera || ""].filter(Boolean).join(" · ");

    var h3 = document.createElement("h3");
    h3.textContent = item.title || "Untitled Frame";

    overlay.appendChild(meta);
    overlay.appendChild(h3);

    if (item.caption) {
      var cap = document.createElement("p");
      cap.textContent = item.caption;
      overlay.appendChild(cap);
    }

    if (ownerVerified) {
      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "card-delete-btn";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        if (!window.confirm('Delete "' + item.title + '"?')) return;
        window.LuminaApp.api("/api/media/" + encodeURIComponent(item.id), { method: "DELETE" })
          .then(function () {
            loadPhotos();
          })
          .catch(function (err) {
            window.alert(err.message);
          });
      });
      fig.appendChild(delBtn);
    }

    fig.appendChild(img);
    fig.appendChild(overlay);
    return fig;
  }

  function makeVideoCard(item) {
    var card = document.createElement("article");
    card.className = "video-card";

    if (ownerVerified) {
      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "card-delete-btn";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", function () {
        if (!window.confirm('Delete "' + item.title + '"?')) return;
        window.LuminaApp.api("/api/media/" + encodeURIComponent(item.id), { method: "DELETE" })
          .then(function () {
            loadVideos();
          })
          .catch(function (err) {
            window.alert(err.message);
          });
      });
      card.appendChild(delBtn);
    }

    var video = document.createElement("video");
    video.controls = true;
    video.playsInline = true;
    video.preload = "metadata";

    var src = document.createElement("source");
    src.src = item.url;
    src.type = item.mimeType || "video/mp4";
    video.appendChild(src);

    var body = document.createElement("div");
    body.className = "video-body";

    var meta = document.createElement("div");
    meta.className = "mono";
    meta.textContent = [item.category || "Film", item.camera || ""].filter(Boolean).join(" · ");

    var h3 = document.createElement("h3");
    h3.textContent = item.title || "Untitled Film";

    var p = document.createElement("p");
    p.textContent = item.caption || "Motion picture crafted at KP Photography.";

    body.appendChild(meta);
    body.appendChild(h3);
    body.appendChild(p);

    card.appendChild(video);
    card.appendChild(body);
    return card;
  }

  function renderFilterPills(container, items) {
    if (!container) return;
    var categories = ["All"];
    items.forEach(function (item) {
      if (item.category && categories.indexOf(item.category) === -1) {
        categories.push(item.category);
      }
    });

    container.innerHTML = "";
    categories.forEach(function (cat) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "filter-pill" + (cat === activeCategory ? " active" : "");
      btn.textContent = cat;
      btn.addEventListener("click", function () {
        activeCategory = cat;
        renderFilterPills(container, items);
        renderPhotoGrid();
      });
      container.appendChild(btn);
    });
  }

  function renderPhotoGrid() {
    var grid = document.getElementById("photoGallery");
    var countEl = document.getElementById("galleryCount");
    if (!grid) return;

    filteredPhotos = activeCategory === "All"
      ? allPhotos
      : allPhotos.filter(function (p) {
          return (p.category || "").toLowerCase() === activeCategory.toLowerCase();
        });

    if (countEl) {
      countEl.textContent = filteredPhotos.length + (filteredPhotos.length === 1 ? " frame" : " frames");
    }

    grid.innerHTML = "";
    if (!filteredPhotos.length) {
      grid.innerHTML = '<p class="mono" style="color:var(--ink-muted);">No photographs in this category yet.</p>';
      return;
    }

    filteredPhotos.forEach(function (item, index) {
      grid.appendChild(makePhotoCard(item, index));
    });
  }

  function openLightbox(index) {
    var lightbox = document.getElementById("lightbox");
    if (!lightbox || !filteredPhotos.length) return;
    currentLightboxIndex = (index + filteredPhotos.length) % filteredPhotos.length;
    var item = filteredPhotos[currentLightboxIndex];

    document.getElementById("lightboxImg").src = item.url;
    document.getElementById("lightboxImg").alt = item.title || "Photo";
    document.getElementById("lightboxMeta").textContent = [item.category || "Photo", item.camera || ""].filter(Boolean).join(" · ");
    document.getElementById("lightboxTitle").textContent = item.title || "Untitled";
    document.getElementById("lightboxCaption").textContent = item.caption || "";
    lightbox.classList.add("open");
    lightbox.setAttribute("aria-hidden", "false");
  }

  function closeLightbox() {
    var lightbox = document.getElementById("lightbox");
    if (!lightbox) return;
    lightbox.classList.remove("open");
    lightbox.setAttribute("aria-hidden", "true");
    document.getElementById("lightboxImg").removeAttribute("src");
  }

  function initLightbox() {
    var grid = document.getElementById("photoGallery");
    var lightbox = document.getElementById("lightbox");
    if (!grid || !lightbox) return;

    grid.addEventListener("click", function (e) {
      var card = e.target.closest(".gallery-item");
      if (!card) return;
      openLightbox(Number(card.dataset.index || 0));
    });

    document.getElementById("lightboxClose").addEventListener("click", closeLightbox);
    document.getElementById("lightboxPrev").addEventListener("click", function () {
      openLightbox(currentLightboxIndex - 1);
    });
    document.getElementById("lightboxNext").addEventListener("click", function () {
      openLightbox(currentLightboxIndex + 1);
    });
    lightbox.addEventListener("click", function (e) {
      if (e.target === lightbox) closeLightbox();
    });
    document.addEventListener("keydown", function (e) {
      if (!lightbox.classList.contains("open")) return;
      if (e.key === "Escape") closeLightbox();
      if (e.key === "ArrowLeft") openLightbox(currentLightboxIndex - 1);
      if (e.key === "ArrowRight") openLightbox(currentLightboxIndex + 1);
    });
  }

  function initHomePreview() {
    var preview = document.getElementById("featuredWorkGrid");
    if (!preview) return;

    window.LuminaApp.api("/api/media?type=photo").then(function (items) {
      var top = items.slice(0, 3);
      preview.innerHTML = "";
      top.forEach(function (item) {
        var card = document.createElement("a");
        card.href = "photos.html";
        card.className = "editorial-card";
        card.innerHTML =
          '<div class="editorial-card-media"><img src="' +
          window.LuminaApp.escapeHtml(item.url) +
          '" alt="' +
          window.LuminaApp.escapeHtml(item.title) +
          '" loading="lazy"></div>' +
          '<div class="editorial-card-body">' +
          '<div class="editorial-card-meta">' +
          window.LuminaApp.escapeHtml([item.category, item.camera].filter(Boolean).join(" · ")) +
          "</div>" +
          "<h3>" + window.LuminaApp.escapeHtml(item.title) + "</h3>" +
          "<p>" + window.LuminaApp.escapeHtml(item.caption || "") + "</p>" +
          "</div>";
        preview.appendChild(card);
      });
    }).catch(function () {});
  }

  function loadPhotos() {
    var grid = document.getElementById("photoGallery");
    if (!grid) return;

    window.LuminaApp.api("/api/media?type=photo")
      .then(function (items) {
        allPhotos = items;
        renderFilterPills(document.getElementById("photoFilterPills"), allPhotos);
        renderPhotoGrid();
      })
      .catch(function (err) {
        grid.innerHTML = '<p class="mono">Could not load gallery: ' + window.LuminaApp.escapeHtml(err.message) + "</p>";
      });
  }

  function loadVideos() {
    var grid = document.getElementById("videoGrid");
    if (!grid) return;

    window.LuminaApp.api("/api/media?type=video")
      .then(function (items) {
        grid.innerHTML = "";
        if (!items.length) {
          grid.innerHTML =
            '<div class="cinema-empty-card" style="grid-column:1/-1;">' +
            '<h3 style="margin-bottom:0.5rem;">Screening Room Ready</h3>' +
            "<p>No films uploaded yet. Studio owners can upload MP4 or WebM films right above.</p>" +
            "</div>";
          return;
        }
        items.forEach(function (item) {
          grid.appendChild(makeVideoCard(item));
        });
      })
      .catch(function (err) {
        grid.innerHTML = '<p class="mono">' + window.LuminaApp.escapeHtml(err.message) + "</p>";
      });
  }

  function initOwnerInlineStudio() {
    var bar = document.getElementById("ownerMediaBar");
    if (!bar || !window.LuminaApp.isOwner()) return;

    window.LuminaApp.api("/api/auth/me")
      .then(function (res) {
        ownerVerified = Boolean(res && res.user && res.user.role === "owner");
        if (!ownerVerified) return;

        bar.classList.add("visible");
        var note = document.getElementById("ownerStorageNote");
        if (note && res.persistentStorage === false) {
          note.textContent = "Owner mode active · Note: Vercel serverless preview uses temporary storage unless connected to persistent storage.";
        }

        // Re-render cards so Delete buttons appear for the verified owner
        if (document.getElementById("photoGallery")) renderPhotoGrid();
        if (document.getElementById("videoGrid")) loadVideos();

        var drawer = document.getElementById("ownerUploadDrawer");
        var typeSelect = document.getElementById("inlineMediaType");
        var addPhotoBtn = document.getElementById("openAddPhotoBtn");
        var addVideoBtn = document.getElementById("openAddVideoBtn");
        var closeBtn = document.getElementById("closeInlineDrawer");
        var form = document.getElementById("inlineMediaForm");
        var alertBox = document.getElementById("inlineMediaAlert");

        function openWithType(mediaType) {
          if (typeSelect) typeSelect.value = mediaType;
          if (drawer) drawer.classList.add("open");
          if (alertBox) alertBox.className = "form-alert";
        }

        if (addPhotoBtn) addPhotoBtn.addEventListener("click", function () { openWithType("photo"); });
        if (addVideoBtn) addVideoBtn.addEventListener("click", function () { openWithType("video"); });
        if (closeBtn && drawer) {
          closeBtn.addEventListener("click", function () {
            drawer.classList.remove("open");
          });
        }

        if (form) {
          form.addEventListener("submit", function (e) {
            e.preventDefault();
            var btn = form.querySelector('button[type="submit"]');
            var type = typeSelect.value;
            var title = document.getElementById("inlineMediaTitle").value.trim();
            var category = document.getElementById("inlineMediaCategory").value.trim();
            var camera = document.getElementById("inlineMediaCamera").value.trim();
            var caption = document.getElementById("inlineMediaCaption").value.trim();
            var url = document.getElementById("inlineMediaUrl").value.trim();
            var fileInput = document.getElementById("inlineMediaFile");
            var file = fileInput.files && fileInput.files[0];

            if (!file && !url) {
              alertBox.textContent = "Please choose a file to upload or enter a media URL.";
              alertBox.className = "form-alert show error";
              return;
            }

            var fd = new FormData();
            fd.append("type", type);
            fd.append("title", title);
            fd.append("category", category);
            fd.append("camera", camera);
            fd.append("caption", caption);
            if (file) fd.append("file", file);
            else fd.append("url", url);

            btn.disabled = true;
            btn.textContent = "Publishing...";

            window.LuminaApp.api("/api/media", { method: "POST", body: fd })
              .then(function () {
                var defaultType = bar.dataset.defaultType || "photo";
                alertBox.textContent =
                  type === defaultType
                    ? "Published! Your new " + type + " is now live below."
                    : "Published! Open the " + (type === "video" ? "Videos / Cinema" : "Photos") + " slide to view it.";
                alertBox.className = "form-alert show success";
                form.reset();
                typeSelect.value = defaultType;
                if (type === "photo" && document.getElementById("photoGallery")) loadPhotos();
                if (type === "video" && document.getElementById("videoGrid")) loadVideos();
              })
              .catch(function (err) {
                alertBox.textContent = err.message;
                alertBox.className = "form-alert show error";
              })
              .finally(function () {
                btn.disabled = false;
                btn.textContent = "Publish Now";
              });
          });
        }
      })
      .catch(function () {
        window.LuminaApp.clearAuth();
      });
  }

  function initPhotosPage() {
    var grid = document.getElementById("photoGallery");
    if (!grid) return;
    loadPhotos();
    initLightbox();
  }

  function initVideosPage() {
    var grid = document.getElementById("videoGrid");
    if (!grid) return;
    loadVideos();
  }

  document.addEventListener("DOMContentLoaded", function () {
    initHomePreview();
    initPhotosPage();
    initVideosPage();
    initOwnerInlineStudio();
  });
})();
