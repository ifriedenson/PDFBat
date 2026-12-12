/** In-memory object-edit undo stacks, keyed by the open PDF path. */
export const OBJECT_HISTORY_LIMIT = 25;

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
