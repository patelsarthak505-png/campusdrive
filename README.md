# CampusDrive — Multi-Tenant SaaS File Vault

## 1. Project Overview
- **Project Name:** CampusDrive
- **Student Name:** Sarthak Patel
- **University Roll Number:** 2500321531019
- **Section:**  CSE AIML-B
- **Problem Chosen:** Problem 3 — CampusDrive
- **Summary:** Multi-tenant SaaS file vault for ABES clubs with cloud storage, quotas, versions, and expiring links.

---

## 2. System Parameters
All hackathon system parameters are centralized in a single file: **`backend/src/config/systemParams.js`**.

| Parameter | Value | Config Key |
| :--- | :--- | :--- |
| Quota per tenant | 15 MB (`15,728,640` bytes) | `QUOTA_PER_TENANT_MB` / `QUOTA_PER_TENANT_BYTES` |
| Share-link expiry | 10 minutes | `SHARE_LINK_EXPIRY_MINUTES` |
| Versions kept | 3 (older versions deleted automatically) | `MAX_VERSIONS_KEPT` |
| Allowed file types | PDF, PNG, JPG, and DOCX (anything else rejected) | `ALLOWED_EXTENSIONS` / `ALLOWED_MIME_TYPES` |

---

## 3. Technical Architecture

![CampusDrive Architecture](docs/architecture.png)

| Layer | Technology & Platform | Cloud Service Model | Why This Model Fits |
| :--- | :--- | :--- | :--- |
| **Frontend (UI)** | React + Vite hosted on **Vercel (Free Hobby)** | **PaaS / Edge CDN** | Automatic Git deployments, HTTPS, and global static asset delivery with zero server management. |
| **Backend (API)** | Node.js + Express hosted on **Render (Free Web Service)** | **PaaS** | Managed runtime with automatic Git deploys and `RENDER_GIT_COMMIT` injection. Completely **stateless** — uses `multer.memoryStorage()` so files never touch the ephemeral local disk. |
| **Database** | PostgreSQL on **Supabase Postgres (Free)** | **DBaaS (PaaS)** | Managed relational database storing tenants, users, file metadata, versions, share links, activity logs, and usage snapshots across restarts. |
| **Object Storage** | **Supabase Storage (Free, 1 GB)** | **Cloud Object Storage (IaaS/Storage-as-a-Service)** | Durable private bucket (`campusdrive-files`) keyed by `tenants/<tenant_id>/<sha256>`. Survives PaaS restarts and enables SHA-256 deduplication. |
| **Source & CI/CD** | **GitHub (Public Repository)** | **SaaS** | Version control and webhook triggers to Vercel and Render. |

**Deployment Model:** Public Cloud (multi-tenant SaaS shared across ABES clubs and departments on one deployment, with logical tenant isolation enforced via signed JWTs and `tenant_id` checks on every query).

**Bonus Features Implemented:**
1. **Content-Hash Deduplication:** Computes SHA-256 of every upload; identical files within a tenant reuse the existing cloud object and count only once toward the 15 MB quota.
2. **Usage Chart Over Time:** Snapshots tenant storage usage in `usage_snapshots` on every upload/delete/restore and renders a live SVG timeline chart.
3. **In-Browser Previews:** Renders PDFs (`<iframe>`) and PNG/JPG images (`<img>`) directly in a modal without leaving the app.

---

## 4. Proof of Zero Cost
Every cloud service used in CampusDrive runs strictly on its free tier:
- **Vercel Hobby (Free):** ~100 GB bandwidth/month, pauses instead of billing over limit.
- **Render Free Web Service:** 750 free instance hours/month per workspace.
- **Supabase Free Tier:** 500 MB PostgreSQL + 1 GB Object Storage + 5 GB egress.
- **GitHub Free:** Public repository hosting.

**Zero-Cost Confirmation:** No credit or debit card was entered on any platform, and no paid or pay-as-you-go plan (or paid trial) was started.

---

## 5. Scaling to 800 Users
If all 800 ABES students use CampusDrive simultaneously:
1. **What fails first:**
   - **Render Free Web Service (512 MB RAM, single instance):** Because `multer.memoryStorage()` buffers uploads in RAM before streaming to Supabase Storage, 50+ concurrent 5–10 MB uploads would exhaust the 512 MB container memory (OOM crash) and saturate the single Node.js event loop.
   - **Supabase Free Storage Egress (5 GB/month) & Postgres Connections:** 800 students downloading large PDFs repeatedly would hit the 5 GB egress cap, and concurrent queries would saturate direct DB connections without pooling.
2. **How elasticity handles it:**
   - **Horizontal Auto-Scaling (PaaS / Serverless):** Because the Express API is **100% stateless** (JWT auth, zero local disk, external DB/object storage), a load balancer can immediately spin up multiple identical backend instances or move routes to serverless functions that scale out automatically with request volume.
   - **Direct-to-Object-Storage Presigned URLs:** Moving uploads/downloads from proxying through Node.js RAM to short-lived presigned upload/download URLs removes the backend memory bottleneck completely.
   - **Connection Pooling & CDN Caching:** Enabling Supabase PgBouncer connection pooling and placing a CDN in front of public share downloads absorbs burst traffic smoothly.

---

## 6. Setup and API

### Run Locally
1. Create a free Supabase project, run `supabase/schema.sql` in the **SQL Editor**, and create a private storage bucket named **`campusdrive-files`**.
2. **Backend:**
   ```bash
   cd backend
   cp .env.example .env   # fill in your Supabase & JWT values
   npm install
   npm run dev
   ```
3. **Frontend:**
   ```bash
   cd frontend
   cp .env.example .env   # set VITE_API_BASE_URL=http://localhost:5000
   npm install
   npm run dev
   ```

### Environment Variables (`.env.example`)
**Backend (`backend/.env.example`):** `PORT`, `NODE_ENV`, `ROLL_NO`, `GIT_COMMIT`, `FRONTEND_URL`, `PUBLIC_API_URL`, `JWT_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`

**Frontend (`frontend/.env.example`):** `VITE_API_BASE_URL`

### REST API Endpoints
| Method & Endpoint | Auth | Description |
| :--- | :--- | :--- |
| `GET /health` | Public | Returns `{ "roll_no", "problem": 3, "commit" }` |
| `POST /api/auth/signup` | Public | Create a new tenant workspace as `owner` |
| `POST /api/auth/join` | Public | Join an existing tenant via `inviteCode` as `member` |
| `POST /api/auth/login` | Public | Sign in and receive a stateless JWT |
| `GET /api/auth/me` | JWT | Current user, role, tenant info, and invite code |
| `POST /api/files` | JWT | Upload file (`multipart/form-data`, field `file`) with type check, quota check, dedup & versioning |
| `GET /api/files` | JWT | List all files and stored versions for the authenticated tenant |
| `GET /api/files/:id/download` | JWT | Download or preview (`?inline=1&versionId=...`) a tenant file |
| `POST /api/files/:id/restore/:versionId` | JWT | Restore an older version as the new latest version |
| `DELETE /api/files/:id` | JWT | Delete file, all versions, and unreferenced cloud objects (frees quota immediately) |
| `POST /api/files/:id/share` | JWT | Generate a 10-minute expiring share link |
| `GET /s/:token` | Public | Download shared file; returns **HTTP 410 Gone** after 10 minutes |
| `GET /api/tenants/:id/usage` | JWT | Tenant quota usage, dedup savings, and usage timeline history (strict tenant isolation) |
| `GET /api/tenants/:id/activity` | JWT | Tenant activity log (upload, download, share, restore, delete) |

---

## 7. Important Links
- **Live Demo (Frontend):** `https://[your-app].vercel.app`
- **Backend `/health` Endpoint:** `https://[your-api].onrender.com/health`
- **GitHub Repository:** `https://github.com/[your-username]/campusdrive`
- **Demo Video (2–3 min):** `[Unlisted YouTube or Google Drive link]`

---

## 8. Declaration
I declare that this project is my own individual work completed within the 48-hour hackathon window, and I can explain every file and make live changes during the viva.

**AI Tools Used:** Gemini — used for initial project scaffolding, architecture diagram generation, and deployment documentation review. All code was reviewed, configured, tested, and deployed by me.
