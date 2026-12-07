# KP Photography — Photography & Cinema Studio Website

A full-stack editorial photography and cinema portfolio website with client booking concierge, interactive lightbox gallery, and an owner studio dashboard.

## Features

- **Home (`index.html`)**: Editorial hero, curated archive preview, studio stats, and cinema teaser.
- **Photo Archive (`photos.html`)**: Dynamic category filtering and keyboard-accessible lightbox (`Esc`, `←`, `→`).
- **Screening Room (`videos.html`)**: Dark-room video showcase with HTTP Range streaming.
- **About & Packages (`about.html`)**: Studio story, transparent packages, and direct enquiry form.
- **Booking Concierge (`start.html`)**: Client session enquiry intake with instant guest browsing.
- **Owner Portal (`host.html` → `admin.html`)**:
  - Upload/delete photos and videos (local file upload up to 60 MB or external URL)
  - Manage client booking enquiries (`new`, `contacted`, `booked`, `archived`)
  - Customize studio name, tagline, contact details, and logo live

## Quick Start

Requires Node.js 20+.

```bash
node server.js
```

Open `http://localhost:8080/index.html`.

### Environment Variables

Set these before starting the server in production (defaults are only used when `storage/db.json` does not exist yet):

- `HOST_EMAIL` (default: `kpphotography2205@gmail.com`)
- `HOST_PASSWORD` (set via environment variable; fallback: `siri1122`)
- `HOST_NAME` (default: `Aarav Mehta`)
- `PORT` (default: `8080`)

## Deployment Note

This server stores runtime state in `storage/db.json` and uploaded files in `uploads/`. When deploying to a cloud host (Render, Railway, Fly.io, or a VPS), mount a persistent disk/volume to `storage/` and `uploads/`.
