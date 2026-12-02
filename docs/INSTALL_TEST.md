# Installation Test

Verifies that the packaged application installs and runs on a clean Windows
environment, and that first run creates the per-user data directory outside the
install location (Req 27; DECISIONS D-013, D-038).

The distributable is the electron-builder NSIS installer produced by
`npm run dist`: `release/MoulderBilling-Setup-<version>.exe` (x64, per-user,
install folder selectable).

**Status:** this procedure has not yet been run for the Electron build. The
results recorded earlier for the Python/PyInstaller build no longer apply and
were removed.

## Definition of Done

- [ ] Installer runs and creates Start menu and desktop shortcuts.
- [ ] Data directory created on first run, outside the install folder.
- [ ] Application opens (window launches, no crash) with networking disabled.
- [ ] Reinstalling or uninstalling does not remove existing invoices or backups.

## Clean-environment test procedure

A "clean environment" means: a Windows user account where the app has never run,
so there is no existing user-data directory.

1. Close Moulder Billing if it is running.
2. Find and move aside any existing user-data folder (it is the `MoulderBilling`
   folder inside Electron's `userData` directory under `%APPDATA%`).
3. Build: `npm run dist`.
4. Run `release\MoulderBilling-Setup-<version>.exe`; accept the default
   per-user install location.
5. Disable networking; start **Moulder Billing** from the Start menu.
6. Confirm the user-data folder and its contents are created:
   `billing.sqlite3`, `backups\` (with today's `daily-YYYY-MM-DD`), `exports\`,
   `assets\`, `logs\`.
7. Confirm the window opens, the Dashboard loads, and developer tools do not
   open (Ctrl+Shift+I).
8. Run sections 1, 9, 10 and 11 of `MANUAL_SMOKE_TEST.md` in this build.
9. Reinstall the same installer; confirm existing data is still there.
10. Uninstall; confirm the user-data folder is still there. Restore the original
    folder from step 2.

### PowerShell helpers

```powershell
# 2. Find the data folder
Get-ChildItem $env:APPDATA -Directory -Recurse -Depth 2 -Filter MoulderBilling

# 6. Inspect it
$data = (Get-ChildItem $env:APPDATA -Directory -Recurse -Depth 2 -Filter MoulderBilling).FullName
Get-ChildItem $data | Select-Object Name, Length
Test-Path (Join-Path $data "billing.sqlite3")
```

## Notes

- `better-sqlite3` must be built for Electron before packaging (`npm run dist`
  does this via `rebuild:electron`). If the app fails to start with a
  `NODE_MODULE_VERSION` error, the native module was built for Node instead.
- The installer is not code-signed yet, so Windows SmartScreen may warn on first
  run (roadmap P3-3).
