/** Object-edit undo stacks. The plugin folder keeps the saved snapshots; memory is the live copy. */
export const OBJECT_HISTORY_LIMIT = 25;

export interface HistoryAdapter {
	exists(path: string): Promise<boolean>;
	read(path: string): Promise<string>;
	write(path: string, data: string): Promise<void>;
	mkdir(path: string): Promise<void>;
}

const histories = new Map<string, Uint8Array[]>();

export function getObjectHistory(key: string): Uint8Array[] {
	return [...(histories.get(key) ?? [])];
}

export function setObjectHistory(key: string, history: Uint8Array[]): void {
	if (!key) return;
	const kept = history.slice(-OBJECT_HISTORY_LIMIT);
	if (kept.length === 0) histories.delete(key);
	else histories.set(key, [...kept]);
}

export function clearObjectHistory(key: string): void {
	histories.delete(key);
}

function hash(text: string): string {
	let value = 0x811c9dc5;
	for (let index = 0; index < text.length; index++) {
		value ^= text.charCodeAt(index);
		value = Math.imul(value, 0x01000193);
	}
	return (value >>> 0).toString(16).padStart(8, "0");
}

export function objectHistoryPath(pluginDir: string, key: string): string {
	const folder = `${pluginDir.replace(/\/+$/, "")}/object-history`;
	const slug = key.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(-40) || "pdf";
	return `${folder}/${hash(key)}-${slug}.json`;
}

function encodeBase64(bytes: Uint8Array): string {
	let binary = "";
	for (let index = 0; index < bytes.length; index += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
	}
	return btoa(binary);
}

function decodeBase64(text: string): Uint8Array {
	const binary = atob(text);
	const bytes = new Uint8Array(binary.length);
	for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
	return bytes;
}

/** Read the 25 latest snapshots for a saved PDF. A broken file is treated as empty. */
export async function loadStoredObjectHistory(adapter: HistoryAdapter, pluginDir: string, key: string): Promise<Uint8Array[]> {
	if (!key || !pluginDir) return getObjectHistory(key);
	const path = objectHistoryPath(pluginDir, key);
	try {
		if (!(await adapter.exists(path))) return [];
		const parsed = JSON.parse(await adapter.read(path)) as { path?: string; snapshots?: unknown[] };
		if (parsed.path !== key || !Array.isArray(parsed.snapshots)) return [];
		const snapshots = parsed.snapshots
			.filter((entry): entry is string => typeof entry === "string")
			.map((entry) => decodeBase64(entry))
			.slice(-OBJECT_HISTORY_LIMIT);
		setObjectHistory(key, snapshots);
		return snapshots;
	} catch {
		return [];
	}
}

/** Write the snapshots to the plugin folder, keeping only the latest 25. */
export async function storeObjectHistory(adapter: HistoryAdapter, pluginDir: string, key: string, history: Uint8Array[]): Promise<void> {
	if (!key || !pluginDir) return;
	const kept = history.slice(-OBJECT_HISTORY_LIMIT);
	const folder = `${pluginDir.replace(/\/+$/, "")}/object-history`;
	if (!(await adapter.exists(folder))) await adapter.mkdir(folder);
	await adapter.write(
		objectHistoryPath(pluginDir, key),
		JSON.stringify({ version: 1, path: key, limit: OBJECT_HISTORY_LIMIT, snapshots: kept.map(encodeBase64) }),
	);
	setObjectHistory(key, kept);
}
