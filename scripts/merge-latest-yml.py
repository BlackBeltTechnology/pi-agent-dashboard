#!/usr/bin/env python3
"""Merge per-arch electron-builder update-metadata legs into one file, and
verify a merged Windows `latest.yml` or macOS `latest-mac.yml` against its
installers.

Each Electron matrix leg emits its own metadata file (`latest-mac.yml` on
macOS, `latest.yml` on Windows) listing a single installer in `files[]`.
softprops dedups release assets by basename, so without a merge one arch's
metadata silently overwrites the other's.

Usage:
  merge-latest-yml.py <file> [<file> ...]
      The FIRST path is rewritten with the merged document; the remaining ones
      are deleted, so only the merged file uploads. A single path is a no-op.
  merge-latest-yml.py --refresh <yml> <file>
      Re-hash <file> (size + base64 sha512) into its files[] entry (matched by
      basename) and, when the root `path` names it, the root sha512. For an
      installer mutated after electron-builder wrote the yml (DMG codesign +
      staple). Blockmaps are NOT refreshed (unused by MacUpdater, skipped by --verify). See change: macos-notarization.
  merge-latest-yml.py --verify <yml> --version <v> [--platform win|mac] <dir> [<dir> ...]
      Exit 1 (one `::error::` line per problem). `--platform` defaults to win.
      win: the merged `latest.yml` lists exactly the `PI-Dashboard-Setup-*.exe`
        files found under <dir>s, with matching size + base64 sha512, root
        version <v>, x64-first order, and root path/sha512 equal to files[0].
      mac (<dir>s = the electron-darwin-* dirs): the merged `latest-mac.yml`
        lists exactly the `PI-Dashboard-<n>.dmg|.zip` files found (blockmaps
        excluded), each with matching size + sha512; every arch with a DMG has
        exactly one ZIP (MacUpdater installs only the ZIP); root version and
        every filename's version token equal <v>; root path/sha512 equal
        files[0]; minimumSystemVersion is present.

Windows order (`.exe` entries only): x64, then arm64, then anything else.
electron-updater reads one `latest.yml` for every Windows arch and picks the
`.exe` whose URL contains `process.arch`, else the FIRST `.exe` — x64 runs on
both shipped arches, so it is the safe fallback. Root keys are seeded from the
leg owning the first-ranked `.exe`, so the result does not depend on the
caller's glob order. Non-`.exe` entries (macOS DMGs) keep argv order and
first-leg root seeding, byte-for-byte as before.

See change: add-macos-update-zip (macOS --verify, flag parsing),
release-pipeline-followups-0-12 (Windows merge + --verify, rename
of the macOS-only merge script), upgrade-electron-runtime (extraction) and
fix-electron-auto-update-pipeline (original merge).
"""

import base64
import fnmatch
import hashlib
import os
import re
import sys

import yaml

INSTALLER_GLOB = "PI-Dashboard-Setup-*.exe"
ARCH_RANK = {"x64": 0, "arm64": 1}


def is_exe(entry):
    return str(entry.get("url", "")).endswith(".exe")


def arch_rank(url):
    m = re.search(r"-([A-Za-z0-9_]+)\.exe$", str(url))
    return ARCH_RANK.get(m.group(1) if m else None, 2)


def windows_order(files):
    """Stable-sort only the `.exe` entries by arch rank, in their own slots."""
    exe_slots = [i for i, fe in enumerate(files) if is_exe(fe)]
    ranked = sorted((files[i] for i in exe_slots), key=lambda fe: arch_rank(fe["url"]))
    out = list(files)
    for slot, fe in zip(exe_slots, ranked):
        out[slot] = fe
    return out


def merge(paths):
    """Return (merged_document, error_message). One of the two is None."""
    name = os.path.basename(paths[0])
    docs, seen, files, owner = [], set(), [], {}
    min_os = set()

    for p in paths:
        with open(p) as fh:
            d = yaml.safe_load(fh)
        docs.append(d)
        for fe in d.get("files", []):
            if fe["url"] not in seen:
                seen.add(fe["url"])
                files.append(fe)
                owner[fe["url"]] = d
        min_os.add(d.get("minimumSystemVersion"))

    if not files:
        return None, f"no files[] entries across the given {name} legs"

    files = windows_order(files)
    seed = owner[files[0]["url"]] if is_exe(files[0]) else docs[0]
    merged = dict(seed)

    merged["files"] = files
    # path/sha512 mirror the first file for single-file legacy readers.
    merged["path"] = files[0]["url"]
    merged["sha512"] = files[0]["sha512"]

    # minimumSystemVersion gates the update stream on the OS floor. Root keys
    # are seeded from one leg, so if only one arch leg injected the field the
    # outcome would depend on glob order rather than on intent. Require every
    # leg to agree instead of inheriting silently.
    if min_os != {None}:
        if len(min_os) != 1:
            return None, (
                f"{name} legs disagree on minimumSystemVersion: "
                + str(sorted(str(v) for v in min_os))
                + ". Every leg must inject the same value, or the merged "
                "gate depends on glob order."
            )
        merged["minimumSystemVersion"] = next(iter(min_os))

    return merged, None


def sha512_b64(path):
    h = hashlib.sha512()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return base64.b64encode(h.digest()).decode()


def find_installers(dirs):
    found = {}
    for d in dirs:
        for root, _subdirs, names in os.walk(d):
            for n in sorted(names):
                if fnmatch.fnmatch(n, INSTALLER_GLOB) and n not in found:
                    found[n] = os.path.join(root, n)
    return found


def verify(yml_path, version, dirs):
    """Return the list of problems (empty = pass)."""
    installers = find_installers(dirs)
    if not installers and not os.path.exists(yml_path):
        return None

    if not os.path.exists(yml_path):
        return [f"{yml_path}: missing, but Windows installers exist: {', '.join(sorted(installers))}"]
    try:
        with open(yml_path) as fh:
            doc = yaml.safe_load(fh)
    except yaml.YAMLError as exc:
        return [f"{yml_path}: not valid YAML ({str(exc).splitlines()[0]})"]
    if not isinstance(doc, dict) or not isinstance(doc.get("files"), list):
        return [f"{yml_path}: no files[] list"]

    problems = []
    entries = [fe for fe in doc["files"] if isinstance(fe, dict) and is_exe(fe)]
    listed = {str(fe["url"]) for fe in entries}

    for name in sorted(set(installers) - listed):
        problems.append(f"{yml_path}: installer {name} is not listed in files[]")
    for fe in entries:
        url = str(fe["url"])
        path = installers.get(url)
        if path is None:
            problems.append(f"{yml_path}: files[] entry {url} has no installer under {' '.join(dirs)}")
            continue
        size = os.path.getsize(path)
        if fe.get("size") != size:
            problems.append(f"{yml_path}: {url} size {fe.get('size')} != file size {size}")
        if fe.get("sha512") != sha512_b64(path):
            problems.append(f"{yml_path}: {url} sha512 does not match the installer")

    if str(doc.get("version")) != version:
        problems.append(f"{yml_path}: version expected {version}, found {doc.get('version')}")

    urls = [str(fe["url"]) for fe in entries]
    if urls != [str(fe["url"]) for fe in windows_order(entries)]:
        problems.append(f"{yml_path}: files[] order {urls} is not x64-first (x64, arm64, others)")

    first = doc["files"][0] if doc["files"] else {}
    if doc.get("path") != first.get("url"):
        problems.append(f"{yml_path}: root path {doc.get('path')} != files[0].url {first.get('url')}")
    if doc.get("sha512") != first.get("sha512"):
        problems.append(f"{yml_path}: root sha512 != files[0].sha512")

    return problems


# ── macOS ────────────────────────────────────────────────────────────────────
# `PI-Dashboard-<version>-<arch>.dmg|.zip`; the leading digit keeps the Windows
# portable ZIP (`PI-Dashboard-win32-x64.zip`) out, the exact extension keeps
# `*.zip.blockmap` sidecars out.
MAC_INSTALLER_RE = re.compile(r"^PI-Dashboard-\d.*\.(dmg|zip)$")
MAC_ARCHS = ("arm64", "x64", "universal")
# `PI-Dashboard-<version>-<arch>.<ext>`: the arch is the LAST hyphen segment, the
# version everything between the prefix and it (a prerelease such as
# `0.13.0-rc-arm64` may itself contain an arch-like segment).
MAC_NAME_RE = re.compile(r"^PI-Dashboard-(.+)-([A-Za-z0-9_]+)\.(dmg|zip)$")


def mac_name_parts(name):
    """(version, arch) parsed from the basename, or (None, None)."""
    m = MAC_NAME_RE.match(name)
    return (m.group(1), m.group(2)) if m else (None, None)


def mac_arch(name):
    arch = mac_name_parts(name)[1]
    return arch if arch in MAC_ARCHS else None


def find_mac_installers(dirs):
    found = {}
    for d in dirs:
        for root, _subdirs, names in os.walk(d):
            for n in sorted(names):
                if MAC_INSTALLER_RE.match(n) and n not in found:
                    found[n] = os.path.join(root, n)
    return found


def verify_mac(yml_path, version, dirs):
    """Return the list of problems (empty = pass), or None if nothing to verify."""
    installers = find_mac_installers(dirs)
    if not installers and not os.path.exists(yml_path):
        return None
    if not os.path.exists(yml_path):
        return [f"{yml_path}: missing, but macOS installers exist: {', '.join(sorted(installers))}"]
    try:
        with open(yml_path) as fh:
            doc = yaml.safe_load(fh)
    except yaml.YAMLError as exc:
        return [f"{yml_path}: not valid YAML ({str(exc).splitlines()[0]})"]
    if not isinstance(doc, dict) or not isinstance(doc.get("files"), list) or not doc["files"]:
        return [f"{yml_path}: no files[] list"]

    problems = []
    entries = [fe for fe in doc["files"] if isinstance(fe, dict)]
    for i, fe in enumerate(doc["files"]):
        if not isinstance(fe, dict):
            problems.append(f"{yml_path}: files[{i}] is not a mapping ({fe!r})")
    listed = [str(fe.get("url")) for fe in entries]

    for name in sorted(set(installers) - set(listed)):
        problems.append(f"{yml_path}: installer {name} is not listed in files[]")
    for fe in entries:
        url = str(fe.get("url"))
        path = installers.get(url)
        if path is None:
            problems.append(f"{yml_path}: extra entry {url} has no file under {' '.join(dirs)}")
            continue
        size = os.path.getsize(path)
        if fe.get("size") != size:
            problems.append(f"{yml_path}: {url} size {fe.get('size')} != file size {size}")
        if fe.get("sha512") != sha512_b64(path):
            problems.append(f"{yml_path}: {url} sha512 does not match the file")
        name_version, name_arch = mac_name_parts(url)
        if name_version != version:
            problems.append(f"{yml_path}: {url} filename version token {name_version} is not {version}")
        if name_arch not in MAC_ARCHS:
            problems.append(f"{yml_path}: {url} has no known arch suffix ({', '.join(MAC_ARCHS)})")

    names = set(installers) | set(listed)
    dmg_archs = sorted({mac_arch(n) for n in names if n.endswith(".dmg")} - {None})
    for arch in dmg_archs:
        zips = sorted(n for n in names if n.endswith(".zip") and mac_arch(n) == arch)
        if not zips:
            problems.append(
                f"{yml_path}: {arch} has a DMG but no ZIP (expected PI-Dashboard-{version}-{arch}.zip); "
                "MacUpdater fails with ERR_UPDATER_ZIP_FILE_NOT_FOUND"
            )
        elif len(zips) > 1:
            problems.append(f"{yml_path}: {arch} has {len(zips)} ZIPs, expected exactly one (duplicates: {', '.join(zips)})")

    if str(doc.get("version")) != version:
        problems.append(f"{yml_path}: version expected {version}, found {doc.get('version')}")
    first = doc["files"][0] if isinstance(doc["files"][0], dict) else {}
    if doc.get("path") != first.get("url"):
        problems.append(f"{yml_path}: root path {doc.get('path')} != files[0].url {first.get('url')}")
    if doc.get("sha512") != first.get("sha512"):
        problems.append(f"{yml_path}: root sha512 != files[0].sha512")
    if not doc.get("minimumSystemVersion"):
        problems.append(f"{yml_path}: minimumSystemVersion is missing (the macOS update gate)")

    return problems


VERIFY_USAGE = "usage: merge-latest-yml.py --verify <yml> --version <v> [--platform win|mac] <dir> [<dir> ...]"


def parse_verify_args(args):
    """Return (yml, version, platform, dirs) or None on a usage error."""
    if not args or args[0].startswith("--"):
        return None
    yml_path, version, platform, dirs = args[0], None, "win", []
    i = 1
    while i < len(args):
        a = args[i]
        if a in ("--version", "--platform"):
            if i + 1 >= len(args):
                return None
            if a == "--version":
                version = args[i + 1]
            else:
                platform = args[i + 1]
            i += 2
        else:
            dirs.append(a)
            i += 1
    if version is None or platform not in ("win", "mac") or not dirs:
        return None
    return yml_path, version, platform, dirs


def main_verify(args):
    parsed = parse_verify_args(args)
    if parsed is None:
        print(f"::error::{VERIFY_USAGE}")
        return 1
    yml_path, version, platform, dirs = parsed
    label = "macOS" if platform == "mac" else "Windows"
    problems = (verify_mac if platform == "mac" else verify)(yml_path, version, dirs)
    if problems is None:
        print(f"no {label} installers under {' '.join(dirs)} — nothing to verify")
        return 0
    for p in problems:
        print(f"::error::{p}")
    if problems:
        return 1
    print(f"{yml_path} verified against the {label} installers (version {version})")
    return 0


def main_refresh(args):
    if len(args) != 2:
        print("::error::usage: merge-latest-yml.py --refresh <yml> <file>")
        return 1
    yml_path, file_path = args
    name = os.path.basename(file_path)
    if not os.path.isfile(file_path):
        print(f"::error::{file_path}: no such file")
        return 1
    if not os.path.isfile(yml_path):
        print(f"::error::{yml_path}: no such file")
        return 1
    with open(yml_path) as fh:
        doc = yaml.safe_load(fh)
    if not isinstance(doc, dict):
        print(f"::error::{yml_path}: not a YAML mapping")
        return 1
    entries = [fe for fe in (doc.get("files") or []) if isinstance(fe, dict) and fe.get("url") == name]
    if len(entries) != 1:
        print(f"::error::{yml_path}: expected exactly one files[] entry for {name}, found {len(entries)}")
        return 1
    digest = sha512_b64(file_path)
    entries[0]["sha512"] = digest
    entries[0]["size"] = os.path.getsize(file_path)
    if doc.get("path") == name:
        doc["sha512"] = digest
    with open(yml_path, "w") as fh:
        yaml.safe_dump(doc, fh, sort_keys=False)
    print(f"refreshed {name} in {yml_path}")
    return 0


def main(argv):
    args = argv[1:]
    if args and args[0] == "--refresh":
        return main_refresh(args[1:])
    if args and args[0] == "--verify":
        return main_verify(args[1:])
    paths = args
    if not paths:
        print("::error::merge-latest-yml.py: no metadata paths given")
        return 1
    name = os.path.basename(paths[0])
    if len(paths) == 1:
        print(f"1 {name} given — no merge needed ({paths[0]})")
        return 0

    merged, error = merge(paths)
    if error:
        print(f"::error::{error}")
        return 1

    with open(paths[0], "w") as fh:
        yaml.safe_dump(merged, fh, sort_keys=False)
    for extra in paths[1:]:
        os.remove(extra)
    print(
        f"Merged {len(merged['files'])} file(s) into {paths[0]} "
        f"(minimumSystemVersion={merged.get('minimumSystemVersion')})"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
