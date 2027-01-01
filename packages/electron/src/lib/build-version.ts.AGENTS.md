# build-version.ts — index

Windows-safe build version helper. Exports `deriveWindowsBuildVersion(pkgVersion, runNumber)` → 4-integer `MAJOR.MINOR.PATCH.RUN_NUMBER` for PE VERSIONINFO resource (packager `resedit.js` rejects SemVer prerelease slugs). Pure function, env reads in caller.

`deriveWindowsProductVersion(pkgVersion, runNumber)` → plain `X.Y.Z` unchanged, else the 4-integer build version; used for Windows `appVersion` so `ProductVersion` equals the NSIS installer's. See change: windows-authenticode-signing.
