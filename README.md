# wtr-lab-paperback

Personal **Paperback 0.9** extension repository for **WTR-LAB** (`wtr-lab.com`), built on the Inkdex `0.9/stable` toolchain (`@paperback/types` / `@paperback/toolchain` `^1.0.0-alpha.95`).

## Install URL (once deployed)

```text
https://aristurtle123.github.io/wtr-lab-paperback/0.9/stable
```

## Quick GitHub Setup

1. Create a **public** repository named `wtr-lab-paperback` under `aristurtle123`.
2. Unzip this archive first, then upload **all files and folders inside it** (including `.github/workflows/bundle-deploy.yaml`).
   - Do **not** upload the `.zip` file itself—GitHub will not unzip it.
   - If your file browser hides `.github/`, create `.github/workflows/bundle-deploy.yaml` via **Add file → Create new file**.
3. Open the **Actions** tab and wait for **Bundle and Deploy** to turn green.
4. Go to **Settings → Pages** → **Source**: **Deploy from a branch** → Branch: **`gh-pages`** → Folder: **`/ (root)`** → **Save**.
5. In Paperback 0.9: **Settings → Extensions → Add Repository** and paste:
   `https://aristurtle123.github.io/wtr-lab-paperback/0.9/stable`

## Notes

- **Translation:** choose AI (default), Web+ or Web in the extension settings, plus which one to use if your choice is unavailable. AI may need a WTR-LAB login. Web and Web+ open the site's own reader page in a hidden web view, so they load more slowly.
- **Sign-in:** titles stay hidden until you sign in to WTR-LAB from the extension settings. Turn off **Require Sign-in** there to browse as a guest (AI is limited to the first 10 chapters of a novel).
