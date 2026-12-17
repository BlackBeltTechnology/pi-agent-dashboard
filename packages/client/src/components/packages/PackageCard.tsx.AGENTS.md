# PackageCard.tsx — index

Search-result card for one npm package. Exports `PackageCard`. Props: `pkg` (`NpmPackageResult`), `installed`, `installedScope`, `updateAvailable`, `operationStatus`, etc. Renders name, scope badge, weekly downloads, type badges (extension/skill/theme/prompt), install/update/uninstall/check-update actions. Click opens README.


- No scope label / update pill / check-update: installed npm entries are hidden by Browse; `installed` = success queue state. See change: addons-browse-hide-installed.
