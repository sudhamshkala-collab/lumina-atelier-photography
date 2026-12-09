(function () {
  var allPhotos = [];
  var filteredPhotos = [];
  var activeCategory = "All";
  var currentLightboxIndex = 0;

  function makePhotoCard(item, index) {
    var fig = document.createElement("figure");
    fig.className = "gallery-item";
    if (activeCategory === "All" && (index === 0 || index === 5)) {
      fig.classList.add("featured-tall");
    }
    fig.dataset.index = String(index);

    var img = document.createElement("img");
    img.src = item.url;
    img.alt = item.title || "KP Photography Frame";
    img.loading = "lazy";

    var overlay = document.createElement("figcaption");
    overlay.className = "gallery-overlay";

    var meta = document.createElement("div");
    meta.className = "mono";
    meta.textContent = [item.category || "Gallery", item.camera || ""].filter(Boolean).join(" · ");

    var h3 = document.createElement("h3");
    h3.textContent = item.title || "KP Photography";

    overlay.appendChild(meta);
    overlay.appendChild(h3);

    if (item.caption) {
      var cap = document.createElement("p");
      cap.textContent = item.caption;
      overlay.appendChild(cap);
    }

    fig.appendChild(img);
    fig.appendChild(overlay);
    return fig;
  }

  function makeVideoCard(item) {
    var card = document.createElement("article");
    card.className = "video-card";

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
    h3.textContent = item.title || "KP Photography Film";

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
      grid.innerHTML = '<p class="mono" style="color:var(--ink-muted);grid-column:1/-1;">No photos uploaded yet — photos added by KP Photography will appear here automatically.</p>';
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
    document.getElementById("lightboxTitle").textContent = item.title || "";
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

  var lastHomeSig = null;
  var lastPhotosSig = null;
  var lastVideosSig = null;

  function makeSig(items) {
    return (items || []).map(function (i) { return i.id + ":" + i.url; }).join("|");
  }

  function initHomePreview() {
    var preview = document.getElementById("featuredWorkGrid");
    var heroImg = document.getElementById("heroShowcaseImg");
    var heroCap = document.getElementById("heroShowcaseCaption");
    if (!preview && !heroImg) return;

    window.LuminaApp.api("/api/media?type=photo&_=" + Date.now()).then(function (items) {
      var top = items.slice(0, 3);
      var sig = makeSig(top);
      if (sig === lastHomeSig) return;
      lastHomeSig = sig;

      if (heroImg) {
        if (items.length && items[0].url) {
          heroImg.src = items[0].url;
          heroImg.alt = items[0].title || "KP Photography";
          if (heroCap) heroCap.textContent = items[0].title || "Latest Studio Upload";
        } else {
          heroImg.src = "images/studio-bg.jpg";
          heroImg.alt = "KP Photography Studio";
          if (heroCap) heroCap.textContent = "Live portfolio updated directly by KP Photography";
        }
      }

      if (!preview) return;
      preview.innerHTML = "";
      if (!top.length) {
        preview.innerHTML =
          '<p class="mono" style="color:var(--ink-muted);grid-column:1/-1;">No photos uploaded yet — uploads from the host studio appear here automatically.</p>';
        return;
      }
      top.forEach(function (item) {
        var card = document.createElement("a");
        card.href = "photos.html";
        card.className = "editorial-card";
        card.innerHTML =
          '<div class="editorial-card-media"><img src="' +
          window.LuminaApp.escapeHtml(item.url) +
          '" alt="' +
          window.LuminaApp.escapeHtml(item.title || "KP Photography") +
          '" loading="lazy"></div>' +
          '<div class="editorial-card-body">' +
          '<div class="editorial-card-meta">' +
          window.LuminaApp.escapeHtml([item.category, item.camera].filter(Boolean).join(" · ")) +
          "</div>" +
          "<h3>" + window.LuminaApp.escapeHtml(item.title || "Studio Photo") + "</h3>" +
          "<p>" + window.LuminaApp.escapeHtml(item.caption || "") + "</p>" +
          "</div>";
        preview.appendChild(card);
      });
    }).catch(function () {});
  }

  function loadPhotos() {
    var grid = document.getElementById("photoGallery");
    if (!grid) return;

    window.LuminaApp.api("/api/media?type=photo&_=" + Date.now())
      .then(function (items) {
        var sig = makeSig(items);
        if (sig === lastPhotosSig) return;
        lastPhotosSig = sig;
        allPhotos = items;
        renderFilterPills(document.getElementById("photoFilterPills"), allPhotos);
        renderPhotoGrid();
      })
      .catch(function (err) {
        if (!allPhotos.length) {
          grid.innerHTML = '<p class="mono">Could not load gallery: ' + window.LuminaApp.escapeHtml(err.message) + "</p>";
        }
      });
  }

  function loadVideos() {
    var grid = document.getElementById("videoGrid");
    if (!grid) return;

    window.LuminaApp.api("/api/media?type=video&_=" + Date.now())
      .then(function (items) {
        var sig = makeSig(items);
        if (sig === lastVideosSig) return;
        lastVideosSig = sig;
        grid.innerHTML = "";
        if (!items.length) {
          grid.innerHTML =
            '<div class="cinema-empty-card" style="grid-column:1/-1;">' +
            '<h3 style="margin-bottom:0.5rem;">Screening Room Ready</h3>' +
            "<p>No films published yet.</p>" +
            "</div>";
          return;
        }
        items.forEach(function (item) {
          grid.appendChild(makeVideoCard(item));
        });
      })
      .catch(function (err) {
        if (!lastVideosSig) {
          grid.innerHTML = '<p class="mono">' + window.LuminaApp.escapeHtml(err.message) + "</p>";
        }
      });
  }

  function refreshActiveViews() {
    if (document.hidden) return;
    initHomePreview();
    loadPhotos();
    loadVideos();
  }

  document.addEventListener("DOMContentLoaded", function () {
    initHomePreview();
    if (document.getElementById("photoGallery")) {
      loadPhotos();
      initLightbox();
    }
    if (document.getElementById("videoGrid")) {
      loadVideos();
    }
    setInterval(refreshActiveViews, 5000);
    window.addEventListener("focus", refreshActiveViews);
    document.addEventListener("visibilitychange", refreshActiveViews);
  });
})();
