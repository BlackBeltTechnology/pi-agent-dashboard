/**
 * roles-plugin · agent-facing role tools `list_roles` / `update_roles`
 * (capability `agent-role-model-tools`), registered by this plugin's bridge
 * entry. Moved verbatim from core `packages/extension/src/role-model-tools.ts`
 * (change: extract-roles-from-core, P7); core keeps only `list_models`, so a
 * session gets these two tools only while the roles plugin bridge is loaded.
 *
 *   - `list_roles`   — READ. `{ roles(usable), unavailable, registryReady, reason?, presets, activePreset }`.
 *   - `update_roles` — WRITE, action-dispatched, `ask_user`-confirmed. Mutates
 *                      the global `~/.pi/agent/providers.json` role slice
 *                      through the hardened bridge store (`../shared/role-config-store.ts`).
 *
 * Cwd-independent: reads the session registry and the machine-wide
 * `~/.pi/agent/providers.json`; `ctx.cwd` is never consulted.
 * See change: add-agent-role-model-tools.
 */
import { parseModelRef } from "@blackbelt-technology/pi-dashboard-shared/model-ref.js";
import { addRoleName, loadRoleConfig, removeRoleFromSchema, saveRoleConfig } from "../shared/role-config-store.js";
import { overlayRoles } from "../shared/role-schema.js";

export interface RoleToolsDeps {
  /** The session ModelRegistry (absent = not hydrated yet → availability not checked). */
  getRegistry: () => any;
}

/** Minimal pi surface: `registerTool` (pi `ExtensionAPI`). */
export interface ToolHost {
  registerTool: (tool: any) => void;
}

export function registerRoleTools(pi: ToolHost, deps: RoleToolsDeps): void {
  // ── list_roles (read) ─────────────────────────────────────────────────────
  pi.registerTool({
    name: "list_roles",
    label: "List Roles",
    description:
      "List the roles you can use as `model: \"@<role>\"` (e.g. when launching subagents). `roles` maps each usable role to its model ref: assigned, not removed, and (when the model registry is ready) bound to an available model. `unavailable` lists assigned roles whose model is not available, with a reason. `registryReady:false` means availability was not checked. Also returns preset names and the active preset. No model catalogue — use list_models for that.",
    parameters: { type: "object", properties: {} },
    async execute(_id: any, _params: any, _signal: any, _onUpdate: any, _ctx: any) {
      const cfg = loadRoleConfig();
      const registry = deps.getRegistry();
      const availKeys = registry
        ? new Set(((registry.getAvailable?.() ?? []) as any[]).map((m) => `${m?.provider}/${m?.id}`))
        : null;
      const roles: Record<string, string> = {};
      const unavailable: Record<string, { ref: string; reason: string }> = {};
      // overlayRoles = effective schema (honours removedRoles). See change: roles-discovery-via-list-roles.
      for (const [k, v] of Object.entries(overlayRoles(cfg))) {
        const ref = v.trim();
        if (!ref) continue;
        const parsed = parseModelRef(ref);
        const model = parsed.kind === "direct" ? parsed.model : ref;
        if (availKeys && !availKeys.has(model)) {
          unavailable[k] = { ref, reason: "model-not-available" };
        } else roles[k] = ref;
      }
      const result = {
        roles,
        unavailable,
        registryReady: availKeys !== null,
        ...(availKeys ? {} : { reason: "model registry not hydrated yet; availability not checked" }),
        presets: cfg.rolePresets.map((p) => p.name),
        activePreset: cfg.activePreset,
      };
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        details: result,
      };
    },
  });

  // ── update_roles (write, confirmed, dispatched) ───────────────────────────
  pi.registerTool({
    name: "update_roles",
    label: "Update Roles",
    description:
      "Wire roles and presets. Actions: set_role {role, ref, preset?} (assigns a model ref to a role; creates the role if new; targets a named preset when `preset` given, else the active map), remove_role {role} (purges the role from the schema, the active map, and every preset), create_preset {name}, load_preset {name}, delete_preset {name}. EVERY action mutates the global ~/.pi/agent/providers.json shared by all sessions, so each requires user confirmation before writing.",
    // Plain JSON Schema (what core's typebox `Type.Object` emitted), so the
    // plugin needs no typebox dependency (as the other plugin bridge tools).
    parameters: {
      type: "object",
      required: ["action"],
      properties: {
        action: {
          anyOf: ["set_role", "remove_role", "create_preset", "load_preset", "delete_preset"].map((a) => ({
            type: "string",
            const: a,
          })),
          description: "Which mutation to perform.",
        },
        role: { type: "string", description: "Role name (set_role, remove_role)." },
        ref: { type: "string", description: "Model ref \"provider/id\" (set_role). Use list_models to find valid refs." },
        preset: {
          type: "string",
          description: "Target preset name for set_role (writes into that preset without loading it).",
        },
        name: { type: "string", description: "Preset name (create_preset, load_preset, delete_preset)." },
      },
    },
    async execute(_id: any, params: any, _signal: any, _onUpdate: any, ctx: any) {
      const fail = (error: string) => ({
        content: [{ type: "text", text: JSON.stringify({ success: false, error }) }],
        details: { success: false, error },
      });
      const ok = () => ({
        content: [{ type: "text", text: JSON.stringify({ success: true }) }],
        details: { success: true },
      });

      const action: string = params?.action;

      // Confirmation gate — every mutating action. `providers.json` is shared
      // machine-wide; confirm before any write.
      const confirmMsg = describeAction(params);
      const confirmed = await ctx?.ui?.confirm?.(
        "Update global roles?",
        `${confirmMsg}\n\nThis edits ~/.pi/agent/providers.json, shared by all sessions on this machine.`,
      );
      if (!confirmed) return { ...fail("User declined the change."), details: { success: false } };

      try {
        const cfg = loadRoleConfig();
        switch (action) {
          case "set_role": {
            const role = String(params?.role ?? "").trim();
            const ref = String(params?.ref ?? "").trim();
            if (!role || !ref) return fail("set_role requires `role` and `ref`.");
            addRoleName(cfg, role);
            const preset = typeof params?.preset === "string" ? params.preset.trim() : "";
            if (preset) {
              const p = cfg.rolePresets.find((x) => x.name === preset);
              if (!p) return fail(`Preset "${preset}" not found.`);
              p.roles[role] = ref;
            } else {
              cfg.roles[role] = ref;
              if (cfg.activePreset) {
                const p = cfg.rolePresets.find((x) => x.name === cfg.activePreset);
                if (p) p.roles = { ...cfg.roles };
              }
            }
            saveRoleConfig(cfg);
            return ok();
          }
          case "remove_role": {
            const role = String(params?.role ?? "").trim();
            if (!role) return fail("remove_role requires `role`.");
            removeRoleFromSchema(cfg, role);
            saveRoleConfig(cfg);
            return ok();
          }
          case "create_preset": {
            const name = String(params?.name ?? "").trim();
            if (!name) return fail("create_preset requires `name`.");
            const idx = cfg.rolePresets.findIndex((p) => p.name === name);
            const preset = { name, roles: { ...cfg.roles } };
            if (idx >= 0) cfg.rolePresets[idx] = preset;
            else cfg.rolePresets.push(preset);
            saveRoleConfig(cfg);
            return ok();
          }
          case "load_preset": {
            const name = String(params?.name ?? "").trim();
            if (!name) return fail("load_preset requires `name`.");
            const p = cfg.rolePresets.find((x) => x.name === name);
            if (!p) return fail(`Preset "${name}" not found.`);
            cfg.roles = { ...p.roles };
            cfg.activePreset = name;
            saveRoleConfig(cfg);
            return ok();
          }
          case "delete_preset": {
            const name = String(params?.name ?? "").trim();
            if (!name) return fail("delete_preset requires `name`.");
            const before = cfg.rolePresets.length;
            cfg.rolePresets = cfg.rolePresets.filter((p) => p.name !== name);
            if (cfg.rolePresets.length === before) return fail(`Preset "${name}" not found.`);
            if (cfg.activePreset === name) cfg.activePreset = null;
            saveRoleConfig(cfg);
            return ok();
          }
          default:
            return fail(`Unknown action "${action}".`);
        }
      } catch (err: any) {
        return fail(err?.message ?? String(err));
      }
    },
  });
}

function describeAction(params: any): string {
  switch (params?.action) {
    case "set_role":
      return params?.preset
        ? `Set role "${params?.role}" → "${params?.ref}" in preset "${params?.preset}".`
        : `Set role "${params?.role}" → "${params?.ref}".`;
    case "remove_role":
      return `Remove role "${params?.role}" from every preset.`;
    case "create_preset":
      return `Save the current roles as preset "${params?.name}".`;
    case "load_preset":
      return `Load preset "${params?.name}" (replaces the active roles).`;
    case "delete_preset":
      return `Delete preset "${params?.name}".`;
    default:
      return `Perform "${params?.action}".`;
  }
}
