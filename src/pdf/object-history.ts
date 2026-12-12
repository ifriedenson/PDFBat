/** Object-edit undo stacks. The plugin folder keeps the saved snapshots; memory is the live copy. */
export const OBJECT_HISTORY_LIMIT = 25;

export interface HistoryAdapter {
	exists(path: string): Promise<boolean>;
	read(path: string): Promise<string>;
	write(path: string, data: string): Promise<void>;
	mkdir(path: string): Promise<void>;
}

const histories = new Map<string, Uint8Array[]>();
const redos = new Map<string, Uint8Array[]>();

export interface StoredHistory {
	undo: Uint8Array[];
	redo: Uint8Array[];
}

export function getObjectHistory(key: string): Uint8Array[] {
	return [...(histories.get(key) ?? [])];
}

export function getObjectRedo(key: string): Uint8Array[] {
	return [...(redos.get(key) ?? [])];
}

export function setObjectRedo(key: string, redo: Uint8Array[]): void {
	if (!key) return;
	const kept = redo.slice(-OBJECT_HISTORY_LIMIT);
	if (kept.length === 0) redos.delete(key);
	else redos.set(key, [...kept]);
}

export function setObjectHistory(key: string, history: Uint8Array[]): void {
	if (!key) return;
	const kept = history.slice(-OBJECT_HISTORY_LIMIT);
	if (kept.length === 0) histories.delete(key);
	else histories.set(key, [...kept]);
}

export function clearObjectHistory(key: string): void {
	histories.delete(key);
	redos.delete(key);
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

/** Read the 25 latest undo and redo snapshots for a saved PDF. A broken file is treated as empty. */
export async function loadStoredHistory(adapter: HistoryAdapter, pluginDir: string, key: string): Promise<StoredHistory> {
	if (!key || !pluginDir) return { undo: getObjectHistory(key), redo: getObjectRedo(key) };
	const path = objectHistoryPath(pluginDir, key);
	try {
		if (!(await adapter.exists(path))) return { undo: [], redo: [] };
		const parsed = JSON.parse(await adapter.read(path)) as { path?: string; snapshots?: unknown[]; redo?: unknown[] };
		if (parsed.path !== key || !Array.isArray(parsed.snapshots)) return { undo: [], redo: [] };
		const decode = (entries: unknown[]) =>
			entries
				.filter((entry): entry is string => typeof entry === "string")
				.map((entry) => decodeBase64(entry))
				.slice(-OBJECT_HISTORY_LIMIT);
		const undo = decode(parsed.snapshots);
		const redo = decode(Array.isArray(parsed.redo) ? parsed.redo : []);
		setObjectHistory(key, undo);
		setObjectRedo(key, redo);
		return { undo, redo };
	} catch {
		return { undo: [], redo: [] };
	}
}

/** Read only the undo snapshots for callers that do not need redo. */
export async function loadStoredObjectHistory(adapter: HistoryAdapter, pluginDir: string, key: string): Promise<Uint8Array[]> {
	return (await loadStoredHistory(adapter, pluginDir, key)).undo;
}

/** Write the snapshots to the plugin folder, keeping only the latest 25 in each stack. */
export async function storeObjectHistory(
	adapter: HistoryAdapter,
	pluginDir: string,
	key: string,
	history: Uint8Array[],
	redo: Uint8Array[] = [],
): Promise<void> {
	if (!key || !pluginDir) return;
	const kept = history.slice(-OBJECT_HISTORY_LIMIT);
	const keptRedo = redo.slice(-OBJECT_HISTORY_LIMIT);
	const folder = `${pluginDir.replace(/\/+$/, "")}/object-history`;
	if (!(await adapter.exists(folder))) await adapter.mkdir(folder);
	await adapter.write(
		objectHistoryPath(pluginDir, key),
		JSON.stringify({
			version: 1,
			path: key,
			limit: OBJECT_HISTORY_LIMIT,
			snapshots: kept.map(encodeBase64),
			redo: keptRedo.map(encodeBase64),
		}),
	);
	setObjectHistory(key, kept);
	setObjectRedo(key, keptRedo);
}
