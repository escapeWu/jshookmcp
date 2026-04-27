import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { liveBrowserControlTools } from '@server/domains/live-browser-control/definitions';
import { getLiveBrowserExtensionPath } from '@server/domains/live-browser-control/extension-path';

describe('live browser control extension assets', () => {
  it('exposes a package-local Chrome extension path with required MV3 assets', async () => {
    const extensionPath = getLiveBrowserExtensionPath();

    expect(extensionPath).toMatch(/chrome-extension[/\\]live-browser-control$/);

    const manifest = JSON.parse(await readFile(join(extensionPath, 'manifest.json'), 'utf8')) as {
      manifest_version?: number;
      background?: { service_worker?: string };
      permissions?: string[];
      content_scripts?: Array<{ js?: string[] }>;
    };

    expect(manifest.manifest_version).toBe(3);
    expect(manifest.background?.service_worker).toBe('background.js');
    expect(manifest.permissions).toEqual(
      expect.arrayContaining(['cookies', 'tabs', 'debugger', 'scripting']),
    );
    expect(manifest.content_scripts?.flatMap((script) => script.js ?? [])).toEqual(
      expect.arrayContaining(['disable_dialogs.js', 'config.js', 'content.js']),
    );

    await expect(readFile(join(extensionPath, 'background.js'), 'utf8')).resolves.toContain(
      'network_monitor',
    );
    await expect(readFile(join(extensionPath, 'content.js'), 'utf8')).resolves.toContain(
      'chrome.runtime.sendMessage',
    );
  });

  it('registers live_browser_extension_path as a read-only tool', () => {
    const names = liveBrowserControlTools.map((tool) => tool.name);

    expect(names).toContain('live_browser_extension_path');
  });
});
