# Releasing, updating and rolling back Lekka

How a Windows release is built and handed over, how a computer moves to a new
version, and how to go back to an older one. Lekka is distributed **unsigned**
(no code-signing certificate, DECISIONS D-040).

## Where things live

| What          | Where                                                                                                                |
| ------------- | -------------------------------------------------------------------------------------------------------------------- |
| Installer     | `release/Lekka-Setup-<version>.exe` (NSIS, x64, per-user)                                                            |
| Program files | The folder chosen during install (per-user by default)                                                               |
| Data          | `%APPDATA%\moulder-billing\MoulderBilling\` (database `billing.sqlite3`, `backups\`, `exports\`, `assets\`, `logs\`) |

Installing, reinstalling, updating and uninstalling never touch the data folder.

## 1. Build a release

1. Set the new version in `package.json` (`"version"`), for example `1.1.0`.
2. Check whether the release changes the database: compare the highest
   `version` in `MIGRATIONS` (`src/main/db/migrations.ts`) with the previous
   release. Write "database changes: yes/no" in the release notes. This
   decides how rollback works (section 4).
3. Run the checks: `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`.
4. Build and test the packaged app: `npm run e2e:build`, then `npm run e2e`.
5. Build the installer: `npm run dist`. The output is `release/Lekka-Setup-<version>.exe`.
6. Record its checksum and send it with the installer:
   `Get-FileHash release\Lekka-Setup-<version>.exe -Algorithm SHA256`
7. Keep a copy of every installer you hand out. Rolling back needs the older one.

## 2. Install on a new computer

1. Check the file: `Get-FileHash <installer> -Algorithm SHA256` must print the
   checksum from step 1.6.
2. Run the installer. Because it is unsigned, Windows SmartScreen shows
   "Windows protected your PC". Click **More info**, check that the file name
   is `Lekka-Setup-<version>.exe`, then click **Run anyway**. Some antivirus
   programs ask for the same confirmation.
3. Follow the installer (per-user; the folder can be changed). Lekka creates
   its data folder on first start.

## 3. Update to a new version

1. In Lekka, open **Settings → Backup & Restore → Create Backup**. Note the folder it shows.
2. Close Lekka.
3. Check and run the new installer as in section 2. It installs over the old
   version; the data folder stays as it is.
4. Start Lekka. If the release changes the database, the update runs on this
   first start; each step is applied in its own transaction. If Lekka cannot
   start after the update, restore the backup from step 1 (section 4).
5. Open a recent invoice and its PDF to confirm everything is there.

## 4. Roll back to an older version

### If the newer release did not change the database

Close Lekka and run the older installer. Your data opens as before.

### If the newer release changed the database

An older Lekka refuses to open a database that a newer version has updated
and says so ("Your data was last opened by a newer version of Lekka"). It
changes nothing.

Going back means restoring the backup made before the update (section 3,
step 1), which loses everything done in the newer version since then.

**If the newer version has issued any document number since that backup**
(invoice, purchase bill, challan, order, receipt or payment), **do not roll
back.** The older version cannot see those numbers and could issue them again,
and a number must never be reused (DECISIONS D-016). Stay on the newer version
and install a fixed release instead.

If nothing was numbered since the backup:

1. Close Lekka and run the older installer.
2. Move the current database aside: rename
   `%APPDATA%\moulder-billing\MoulderBilling\billing.sqlite3` to
   `billing.sqlite3.newer`. Keep the file.
3. Start the older Lekka. It creates an empty database.
4. **Settings → Backup & Restore → Restore Backup**, and choose the backup from
   section 3, step 1. Lekka restarts on the restored data.

## 5. Uninstall

Use **Settings → Apps → Lekka → Uninstall** in Windows. The data folder stays.
Delete `%APPDATA%\moulder-billing` yourself only if the data is no longer needed
and you have a backup.

## 6. Portable build for testers

A single `.exe` that runs without installing, for handing to testers.

1. Build it: `npm run dist:portable`. The output is `release/Lekka-Portable-<version>.exe`.
2. Record the checksum as in section 1, step 6, and send both.
3. The tester double-clicks the file. SmartScreen asks for confirmation as in
   section 2. The first start takes up to a minute while the file unpacks itself.
4. It uses the same data folder as the installed app
   (`%APPDATA%\moulder-billing\MoulderBilling\`). To keep test data separate,
   start it from a shortcut or command line with a folder of its own:
   `Lekka-Portable-<version>.exe --data-dir=C:\LekkaTest`
   (an absolute path; Lekka creates `MoulderBilling` inside it).

The portable build is Windows x64 only; macOS builds need a Mac to produce.
