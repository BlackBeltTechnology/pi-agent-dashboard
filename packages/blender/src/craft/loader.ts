/**
 * Python loader shared by both `blender_craft` backends (design D4, D5): extract the closure archive into a
 * private directory, import `_craft_boot` from it, run the script, and return the bootstrap's envelope. The
 * extracted closure is removed afterwards, so nothing leaks into the next call.
 *
 * Kept free of imports: `host/jobs.ts` bundles it into the Blender host.
 * See change: port-blender-craft-skills.
 */

/** Reserved input name; a user input with this name or below `_craft/` is refused. */
export const CRAFT_ARCHIVE = "_craft.zip";
/** Closure-relative directory of the shared helpers and the bootstrap. */
export const SHARED_SCRIPTS = "blender/scripts";

export const LOADER_PY = `
def _craft_load(cfg):
    import shutil, sys, zipfile
    root = cfg["closure"]
    try:
        with zipfile.ZipFile(cfg["archive"]) as z:
            z.extractall(root)
        cfg["script"] = root + "/" + cfg["script"]
        cfg["path"] = [root + "/" + p for p in cfg["path"]]
        sys.path.insert(0, root + "/${SHARED_SCRIPTS}")
        try:
            import _craft_boot
        finally:
            sys.path.pop(0)
        return _craft_boot.run(cfg)
    finally:
        shutil.rmtree(root, ignore_errors=True)
`;

/**
 * The native entry (`--python <this file> -- <config.json>`): the config names every path, the envelope goes to
 * `cfg["result"]`. The parent watchdog starts before the script (design D8).
 */
export const NATIVE_ENTRY_PY = `import json, os, sys
${LOADER_PY}

def _main():
    with open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8") as f:
        cfg = json.load(f)
    for d in cfg["dirs"]:
        os.makedirs(d, exist_ok=True)
    envelope = _craft_load(cfg)
    tmp = cfg["result"] + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(envelope, f)
    os.replace(tmp, cfg["result"])


_main()
`;
