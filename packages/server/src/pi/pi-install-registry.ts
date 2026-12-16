/**
 * Registry of user-added pi installs, persisted at
 * `~/.pi/dashboard/pi-installs.json`.
 *
 * Its own file, not `tool-overrides.json`: the overrides file holds ONE path
 * per tool and is read by the Tools section and the resolve-tool bootstrap;
 * a list with derived entries does not belong there (design). The SELECTION
 * stays in `tool-overrides.json`, so nothing about spawn changes.
 *
 * Re-read on every call (no cache), written atomically (tmp + rename). Two
 * tabs adding at once: last write wins, and the next GET shows the result.
 *
 * See change: pi-runtime-install-registry.
 */

import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { readJsonFile, writeJsonFile } from "../persistence/json-store.js";

export interface PiInstallRecord {
	id: string;
	/** The path the user typed (after `~` expansion). */
	path: string;
	spawnEntry: string;
	moduleEntry: string;
	addedAt: string;
}

interface RegistryFile {
	version: 1;
	installs: PiInstallRecord[];
}

function defaultPiInstallsPath(): string {
	return path.join(os.homedir(), ".pi", "dashboard", "pi-installs.json");
}

function isRecord(v: unknown): v is PiInstallRecord {
	const r = v as Partial<PiInstallRecord> | null;
	return (
		!!r &&
		typeof r.id === "string" &&
		typeof r.path === "string" &&
		typeof r.spawnEntry === "string" &&
		typeof r.moduleEntry === "string"
	);
}

export class PiInstallRegistryStore {
	private readonly filePath: string;

	constructor(deps: { filePath?: string } = {}) {
		this.filePath = deps.filePath ?? defaultPiInstallsPath();
	}

	list(): PiInstallRecord[] {
		const raw = readJsonFile<Partial<RegistryFile> | null>(this.filePath, null);
		return Array.isArray(raw?.installs) ? raw.installs.filter(isRecord) : [];
	}

	/** Add an install; the same spawn entry already listed returns the existing record. */
	add(input: Omit<PiInstallRecord, "id" | "addedAt">): PiInstallRecord {
		const installs = this.list();
		const existing = installs.find((r) => r.spawnEntry === input.spawnEntry);
		if (existing) return existing;
		const record: PiInstallRecord = { id: randomUUID().slice(0, 8), addedAt: new Date().toISOString(), ...input };
		this.write([...installs, record]);
		return record;
	}

	/** Remove by id; returns the removed record, or null when the id is unknown. */
	remove(id: string): PiInstallRecord | null {
		const installs = this.list();
		const hit = installs.find((r) => r.id === id) ?? null;
		if (hit) this.write(installs.filter((r) => r.id !== id));
		return hit;
	}

	private write(installs: PiInstallRecord[]): void {
		writeJsonFile<RegistryFile>(this.filePath, { version: 1, installs });
	}
}
