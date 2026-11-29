/**
 * The host seam: the nine things the core asks of the program around it.
 *
 * Every host answers the same nine names: `internal/core/host.go` for `ez`, and
 * the Node adapter beside the shims the bundle swaps in for `node:*`. This is
 * the only place the type is declared, so a host cannot be half-implemented: a
 * new method here is a compile error in every TypeScript host.
 */
export interface EzHost {
  // Every answer is a plain value (never a promise): goja cannot await one, so
  // the core's host calls settle synchronously.
  readText(path: string): string;
  readBytes(path: string): ArrayBuffer;
  encodeUtf8(text: string): ArrayBuffer;
  decodeUtf8(bytes: ArrayBuffer): string;
  sha256(bytes: Uint8Array): ArrayBuffer;
  cwd(): string;
  bundledFont(): ArrayBuffer;
  bundledFontMetrics(): string;
  // goja has no WebAssembly, so resvg runs in the host.
  rasterise(svg: string, options: string): ArrayBuffer;
}

declare global {
  // eslint-disable-next-line no-var
  var __ezHost: EzHost;
}

export function host(): EzHost {
  return globalThis.__ezHost;
}

export function messageOf(error: unknown): string {
  return (error as Error).message;
}
