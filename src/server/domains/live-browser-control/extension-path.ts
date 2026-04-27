import { fileURLToPath } from 'node:url';

export function getLiveBrowserExtensionPath(): string {
  return fileURLToPath(
    new URL('../../../../chrome-extension/live-browser-control', import.meta.url),
  );
}
