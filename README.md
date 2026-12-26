# Property Launch Calendar

A reusable listing launch schedule for real estate: dual-month calendar, milestone timeline, client date-picking, admin editing, and `.ics` export.

**New owner?** See [docs/new-owner.md](docs/new-owner.md) to set up your own copy.

From your terminal, go to the project first (adjust the path if you cloned it elsewhere):

```bash
cd ~/Projects/property-launch-cal
```

## Deploy on Render (recommended)

Everything runs as **one Web Service** (API + UI) on Render's Starter plan — no spin-down, no cold starts. First deploy may take a few minutes.

### 1. Push to GitHub

```bash
cd ~/Projects/property-launch-cal
git init   # if needed
git add .
git commit -m "Initial commit"
git remote add origin git@github.com:YOU/property-launch-cal.git
git push -u origin main
```

### Push updates (after you change the app)

```bash
cd ~/Projects/property-launch-cal
git add .
git commit -m "Describe your change"
git push origin main
```

Render redeploys automatically when `main` updates (when auto-deploy is on). For a reliable manual deploy from the terminal or Cursor agent, see [`docs/render-deploy.md`](docs/render-deploy.md) (`./scripts/render-deploy.sh` + `.env` deploy hook).

### 2. Create a Render account

Sign up at [render.com](https://render.com) (GitHub login is fine).

### 3. New Blueprint / Web Service

- **Dashboard → New → Blueprint** (if `render.yaml` is in the repo) or **Web Service** connected to the same repo.
- Render reads [`render.yaml`](render.yaml): Python service, build script, health check at `/api/health`.
- After deploy, your app URL looks like `https://property-launch-cal-xxxx.onrender.com`.

### 4. Required environment variable

In **Render → your service → Environment**:

| Variable | Value |
|----------|--------|
| `ADMIN_PASSCODE` | A strong secret (not `rainbow`) |

Copied client links use `RENDER_EXTERNAL_URL` automatically. When you add a custom subdomain later, set:

| Variable | Value |
|----------|--------|
| `PUBLIC_BASE_URL` | `https://schedule.santacruzarea.com` |

### 5. Share with clients

1. Open your Render URL.
2. Toggle **Admin** → enter passcode.
3. **Send to client** → copy **Schedule link** or **Pick-a-date link**.

**Starter plan + persistent disk:** the service stays running and client picks survive redeploys (SQLite lives on a 1 GB disk mounted at `/var/data`). Use **Reset demo** any time you want a clean slate.

### Migrating existing data onto the disk (one-time)

If you already have client picks in your running Render service, save them **before** the disk-enabling deploy:

1. While the current (no-disk) service is still running, hit `GET /api/admin/db-download` with your admin token (e.g. in the browser DevTools or `curl -H "X-Admin-Token: $TOKEN" .../api/admin/db-download -o schedule.db`). Save `schedule.db` locally.
2. Push the disk change and wait for the new deploy to finish.
3. Restore: `curl -H "X-Admin-Token: $TOKEN" -F "file=@schedule.db" .../api/admin/db-upload`. This stages the file at `/var/data/migrate.db`.
4. Trigger a manual redeploy (Render dashboard → **Manual Deploy**). On boot the app auto-promotes `migrate.db` → `schedule.db`.

Auto-promotion is idempotent: once `schedule.db` exists with data, subsequent boots leave it alone.

### Optional: email when client picks

Add in Render environment: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`.

---

## Local development

From the repo root you can run `npm run dev` (frontend on port 5173) and `npm run dev:api` (API on port 8000) in two terminals.

### Backend

```bash
cd ~/Projects/property-launch-cal/backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
ADMIN_PASSCODE=rainbow uvicorn app.main:app --reload --port 8000
```

### Frontend (hot reload)

```bash
cd ~/Projects/property-launch-cal/frontend
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). API is proxied to port 8000.

### Local production-style (single port)

```bash
cd ~/Projects/property-launch-cal/frontend && npm run build
cd ~/Projects/property-launch-cal/backend && source .venv/bin/activate
ADMIN_PASSCODE=rainbow uvicorn app.main:app --port 8000
```

Open [http://localhost:8000](http://localhost:8000).

---

### Optional: timeline import (TC email / screenshot)

Set `OPENAI_API_KEY` so the server can read forwarded timeline emails and screenshots (uses `gpt-4o-mini` by default; override with `OPENAI_MODEL`).

Without the key, pasted email text still imports via basic date parsing; screenshots require the key.

| Variable | Description |
|----------|-------------|
| `OPENAI_API_KEY` | Enables AI conversion for timeline import |
| `OPENAI_MODEL` | Optional model override (default `gpt-4o-mini`) |

In admin mode, use **Import timeline** to paste a forwarded TC email or screenshot, review events, then import.

---

### Offers (listing side)

On a listing, in admin mode, the **Offers** section holds every offer. Upload offer PDFs there, click **Offer** next to an emailed PDF in the Documents inbox, or email the offer to `new@` and choose **Add as an offer** when the address matches a listing. Claude reads each offer (price, deposit, loan type, down payment, contingencies, close, seller credit, rent-back, escalation, expiration) into one sortable table. Check every term against the PDF. Needs `ANTHROPIC_API_KEY`, the same key the contract reader uses.

Click **Accept** on the winning offer. Enter the acceptance date and, if there were counter offers, upload the final signed contract. The app marks the offer accepted, files the contract in Documents as Purchase agreement, and Claude reads it. You check the dates, price, deposit and people, then press **Apply** to put them in Deadlines and Contacts.

---

## Send links to your client

1. Open the schedule, toggle **Admin**, enter your passcode.
2. In **Send to client**, copy either link:
   - **Schedule link** — full calendar + timeline (`/?view=share&property=sample-listing`).
   - **Pick-a-date link** — key handover date choice only (`/pick/...?property=sample-listing`).

Each listing has a `property_slug` in config (Sample Listing → `sample-listing`). Copied links include it automatically.
3. When the client submits a date, you see a **green banner** on the admin page (polls every ~30s). Email goes to the listing’s notification email if SMTP is configured.

## Rebrand for a new listing

1. Sign in as admin.
2. Edit events or use **Reset demo**.
3. Update branding via `PUT /api/config` (property name, images, calendar months, etc.).

## Environment

| Variable | Default | Description |
|----------|---------|-------------|
| `ADMIN_PASSCODE` | `rainbow` (local only) | Admin passcode (hashed on first run) |
| `PUBLIC_BASE_URL` | `RENDER_EXTERNAL_URL` on Render | Base URL for copied share/pick links |
| `RENDER_EXTERNAL_URL` | (set by Render) | Used when `PUBLIC_BASE_URL` is unset |
| `DATABASE_URL` | local: `sqlite:///.../backend/data/schedule.db` · Render: `sqlite:////var/data/schedule.db` (on the persistent disk) | SQLAlchemy database URL |
| `VITE_BACKEND_URL` | empty | Leave empty on Render (same-origin `/api`) |
| `OPENAI_API_KEY` | (unset) | Timeline import from TC emails / screenshots |
| `OPENAI_MODEL` | `gpt-4o-mini` | Model for timeline import |

## API overview

- `GET /api/config` — property branding + calendar range
- `GET /api/events` — all milestones
- `POST /api/events/{id}/pick` — client date selection `{ date, picked_by }`
- `POST /api/admin/verify` — `{ passcode }` → `{ valid, admin_token }`
- `POST /api/events/import/parse` — convert pasted email or screenshot to draft events (admin)
- `POST /api/events/import/apply` — create events from import preview (admin)

## Verification checklist

- [ ] `/api/health` returns `{"ok": true}`
- [ ] Home page loads calendar + timeline
- [ ] Share URL `/?view=share&property=<slug>` hides admin controls
- [ ] Key handover shows **?** on option days until client picks
- [ ] Pick flow sets event to `picked` with chosen date
- [ ] Admin passcode unlocks CRUD
- [ ] Export `.ics` downloads a valid file
