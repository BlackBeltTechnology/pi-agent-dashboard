#!/usr/bin/env python3
"""Merge per-arch electron-builder update-metadata legs into one file, and
verify a merged Windows `latest.yml` against its installers.

Each Electron matrix leg emits its own metadata file (`latest-mac.yml` on
macOS, `latest.yml` on Windows) listing a single installer in `files[]`.
softprops dedups release assets by basename, so without a merge one arch's
metadata silently overwrites the other's.

Usage:
  merge-latest-yml.py <file> [<file> ...]
      The FIRST path is rewritten with the merged document; the remaining ones
      are deleted, so only the merged file uploads. A single path is a no-op.
  merge-latest-yml.py --verify <latest.yml> --version <v> <dir> [<dir> ...]
      Exit 1 (one `::error::` line per problem) unless the merged Windows
      `latest.yml` lists exactly the `PI-Dashboard-Setup-*.exe` files found
      under <dir>s, with matching size + base64 sha512, root version <v>,
      x64-first order, and root path/sha512 equal to files[0].

Windows order (`.exe` entries only): x64, then arm64, then anything else.
electron-updater reads one `latest.yml` for every Windows arch and picks the
`.exe` whose URL contains `process.arch`, else the FIRST `.exe` — x64 runs on
both shipped arches, so it is the safe fallback. Root keys are seeded from the
leg owning the first-ranked `.exe`, so the result does not depend on the
caller's glob order. Non-`.exe` entries (macOS DMGs) keep argv order and
first-leg root seeding, byte-for-byte as before.

See change: release-pipeline-followups-0-12 (Windows merge + --verify, rename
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


def main_verify(args):
    if len(args) < 4 or args[1] != "--version":
        print("::error::usage: merge-latest-yml.py --verify <latest.yml> --version <v> <dir> [<dir> ...]")
        return 1
    yml_path, version, dirs = args[0], args[2], args[3:]
    problems = verify(yml_path, version, dirs)
    if problems is None:
        print(f"no Windows installers under {' '.join(dirs)} — nothing to verify")
        return 0
    for p in problems:
        print(f"::error::{p}")
    if problems:
        return 1
    print(f"{yml_path} verified against the Windows installers (version {version})")
    return 0


def main(argv):
    args = argv[1:]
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
