# Cloud Backup

openDAW can back up your work to Google Drive, Dropbox, [your own server](/manuals/custom-server) or, while the studio is
connected to it, your space on the [openDAW Community](/manuals/community). For single projects there is also
[Nextcloud](/manuals/nextcloud).

Google Drive and Dropbox require a one-time **OAuth login**. OAuth is the official login method provided by many cloud services.

## Flow

- You log in directly on the provider’s website
- openDAW receives a secure access token from them
- openDAW never sees your password or personal data
- No personal data or assets are stored on openDAW servers
- Everything stays in your own cloud account

---

## How to run a backup

Choose the service in the openDAW menu under **Backup**, or on the dashboard under **Backup & Sync**, and confirm with
**Sync**. openDAW synchronizes your projects, templates, samples, soundfonts, presets, scripts and plugins. It uploads new and changed
files and downloads what is missing in this browser. When you deleted something here, it asks whether to delete it from the
cloud as well.

## How it works

During backup, openDAW uploads new and modified files and updates one index.json catalog for each kind of
file. If a backup is aborted, some files may remain in the cloud without being referenced in the catalog. It is also
not recommended to modify or move the files directly in the cloud, as remote changes can confuse the backup system and
cause it to stop working as expected.

---

## How to remove your data and disconnect

### Google Drive

1. Go to [Google Drive settings](https://drive.google.com/drive/settings)
2. Click **Manage apps**
3. Find **openDAW** in the list
4. Choose one of the following:
    - **Disconnect from Drive** → removes openDAW’s access to your Drive
    - **Delete hidden app data** (if shown) → permanently deletes all files openDAW stored in your hidden appData space

### Dropbox (recommended, faster)

1. Go to [Dropbox connected apps](https://www.dropbox.com/account/connected_apps?utm_source=opendaw.studio)
2. Find **openDAW** in the list
3. Click **Disconnect**
4. When prompted, choose to also **delete all app folder data** if you want to remove files created by openDAW

---

Your projects are always under your control, and you can disconnect or delete them at any time.
