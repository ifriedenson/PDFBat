const { Plugin, Notice } = require("obsidian");
// A plugin built like an older Babel plugin: it ships regenerator-runtime,
// which publishes the runtime as a public global on load.
require("/workspace/chats/d06a2c4c51c313f97b687bcb/node_modules/regenerator-runtime/runtime.js");
const runtime = globalThis.regeneratorRuntime;
runtime.__probeTag = "probe";

const _marked = regeneratorRuntime.mark(sequence);
function sequence() {
	return regeneratorRuntime.wrap(function sequence$(_context) {
		while (1) switch ((_context.prev = _context.next)) {
			case 0:
				_context.next = 2;
				return 1;
			case 2:
				_context.next = 4;
				return 2;
			case 4:
				return _context.abrupt("return", 3);
			case 5:
			case "end":
				return _context.stop();
		}
	}, _marked);
}

function runSequence() {
	const iterator = sequence();
	const out = [];
	let step = iterator.next();
	while (!step.done) {
		out.push(step.value);
		step = iterator.next();
	}
	out.push(step.value);
	return out.join(",");
}

module.exports = class RegenProbe extends Plugin {
	onload() {
		this.addCommand({
			id: "probe-regenerator",
			name: "Probe: check regeneratorRuntime",
			callback: () => {
				const current = globalThis.regeneratorRuntime;
				const tagged = !!current && current.__probeTag === "probe";
				const state = tagged ? "own object (tagged)" : current ? "replaced by another plugin" : "missing";
				let result = "not run";
				try {
					result = runSequence();
				} catch (error) {
					result = `failed: ${String(error && error.message ? error.message : error)}`;
				}
				new Notice(`PROBE runtime: ${state}; sequence: ${result}; wrap: ${typeof current?.wrap}`, 20000);
			},
		});
	}
};
