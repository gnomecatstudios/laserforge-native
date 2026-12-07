/**
 * Service worker registration (SPEC §10): offline after the first load. A new version that has
 * downloaded and waits to install is offered in the update dialog, whose Reload installs it; there
 * is no separate toast. Reloading never happens while the laser is running, moving or held.
 */
import { registerSW } from 'virtual:pwa-register';
import { reportError } from '$lib/ui/errors';
import { toast } from '$lib/ui/toasts.svelte';
import { importFiles } from './actions';
import { laserBusy } from './updates/updates.svelte';

class PwaState {
  offlineReady = $state(false);
  /** A new version has downloaded and waits to install: reloading installs it. */
  updateReady = $state(false);
}

export const pwa = new PwaState();

let update: ((reload?: boolean) => Promise<void>) | null = null;

/** The update dialog's Reload: installs the waiting version and reloads into it. */
export function reloadToUpdate(): void {
  if (laserBusy()) {
    toast.warning('Reload after the job finishes.');
    return;
  }
  void update?.(true);
}

export function installPwa(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  try {
    update = registerSW({
      onNeedRefresh() {
        pwa.updateReady = true;
      },
      onOfflineReady() {
        pwa.offlineReady = true;
      },
      onRegisteredSW(_url, registration) {
        if (registration?.active) pwa.offlineReady = true;
      },
      onRegisterError(error) {
        reportError(error, 'Service worker');
      },
    });
  } catch (error) {
    reportError(error, 'Service worker');
  }
}

/** Files opened with the installed app (file handlers in the manifest). */
export function installLaunchQueue(): void {
  window.launchQueue?.setConsumer(async (params) => {
    const files = await Promise.all(
      params.files.map(async (handle) => ({ file: await handle.getFile(), handle })),
    );
    if (files.length) await importFiles(files);
  });
}
