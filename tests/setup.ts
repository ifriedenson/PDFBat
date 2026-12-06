import { DOMMatrix, ImageData, Path2D } from "@napi-rs/canvas";

const globals = globalThis as unknown as Record<string, unknown>;

globals.DOMMatrix = globals.DOMMatrix ?? DOMMatrix;
globals.ImageData = globals.ImageData ?? ImageData;
globals.Path2D = globals.Path2D ?? Path2D;
