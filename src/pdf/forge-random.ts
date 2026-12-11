import forge from "node-forge";

let installed = false;

/**
 * Electron in Obsidian reports itself as Node, so node-forge asks for
 * crypto.randomBytes. The renderer exposes WebCrypto instead. Replace only the
 * entropy source; the Fortuna PRNG and all key math stay in node-forge.
 */
export function installSecureForgeRandom(): void {
	if (installed) return;
	const source = globalThis.crypto;
	if (!source?.getRandomValues) {
		throw new Error("This device has no secure random source.");
	}
	const bytes = (needed: number): string => {
		const output = new Uint8Array(needed);
		source.getRandomValues(output);
		return forge.util.binary.raw.encode(output);
	};
	const random = forge.random as unknown as {
		seedFileSync(needed: number): string;
		seedFile(needed: number, callback: (error: Error | null, value?: string) => void): void;
	};
	random.seedFileSync = bytes;
	random.seedFile = (needed, callback) => {
		try {
			callback(null, bytes(needed));
		} catch (error) {
			callback(error instanceof Error ? error : new Error(String(error)));
		}
	};
	installed = true;
}
