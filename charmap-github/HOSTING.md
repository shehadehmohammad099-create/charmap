# How to host CharMap

CharMap is a static website — just HTML, CSS, and JavaScript. No backend or database needed. Here are your options from easiest to most customisable.

---

## Option 1 — Netlify (recommended, free, 5 minutes)

1. Go to **https://netlify.com** and sign up for a free account.
2. Click **"Add new site" → "Deploy manually"**.
3. Drag and drop the entire `vocab-tool` folder onto the page.
4. Done — Netlify gives you a URL like `https://charmap-abc123.netlify.app`.
5. To use a custom domain (e.g. `charmap.yourschool.com`), go to **Site settings → Domain management** and follow the steps.

To update the site later, just drag the folder again.

---

## Option 2 — GitHub Pages (free, good for schools)

1. Go to **https://github.com** and create a free account.
2. Create a new repository called `charmap` and make it **Public**.
3. Upload all files from the `vocab-tool` folder into the repository.
4. Go to **Settings → Pages**, set source to **"Deploy from a branch"**, choose `main` and `/ (root)`.
5. Your site will be live at `https://yourusername.github.io/charmap` within a minute.

---

## Option 3 — Vercel (free, fast)

1. Go to **https://vercel.com** and sign up.
2. Click **"Add New → Project"**.
3. Import from GitHub (connect your repo from Option 2), or use the Vercel CLI:
   ```
   npm i -g vercel
   cd vocab-tool
   vercel
   ```
4. Follow the prompts — your site is live instantly.

---

## Option 4 — Run locally (no internet hosting needed)

If you just want to use it on your own computer or school network:

**Mac:**
```
cd vocab-tool
bash start_server.sh
```

**Windows:**
Double-click `start_server.bat`

This starts a local server at `http://localhost:8000`. Others on the same WiFi network can access it at `http://YOUR-IP-ADDRESS:8000`.

To find your IP on Mac: **System Settings → Wi-Fi → Details**
To find your IP on Windows: Run `ipconfig` in Command Prompt and look for "IPv4 Address"

---

## Important note about the API key

The API key is embedded in `app.js`. This is fine for internal school use, but if you publish the site publicly anyone could find and use your key. For a public deployment, consider:

- Restricting the key in your API dashboard to only allow requests from your domain.
- Building a simple backend proxy (contact a developer for help with this).

