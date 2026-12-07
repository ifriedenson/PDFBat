import type { BuildOptions } from "esbuild";

export function buildOptions(options?: { production?: boolean; outfile?: string }): BuildOptions;
