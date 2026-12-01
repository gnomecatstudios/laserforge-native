/** The native app's own releases: browser-tab Laser Forge releases would replace the app-window launcher. */
export const DOWNLOAD_REPO = 'gnomecatstudios/laserforge-native';
export const DOWNLOADS_URL = `https://github.com/${DOWNLOAD_REPO}/releases/latest`;
export const RELEASE_API = `https://api.github.com/repos/${DOWNLOAD_REPO}/releases/latest`;

export const PLATFORMS = {
  'windows-x64': 'Windows · 64-bit',
  'linux-x64': 'Linux · x64',
  'raspberry-pi-arm64': 'Linux / Raspberry Pi · ARM64',
  'raspberry-pi-arm32': 'Linux / Raspberry Pi · ARM32',
} as const;
export type Platform = keyof typeof PLATFORMS;
export interface Release {
  version: string;
  url: string;
  downloads: Partial<Record<Platform, string>>;
  /** The day it was published, YYYY-MM-DD in UTC, when known. */
  date?: string;
  /** What changed, as plain text: release text is never rendered as markup. */
  notes: string[];
}

/** Room for a long release, small enough that a malformed one cannot flood the dialog. */
const MAX_NOTES = 50;
const MAX_NOTE_LENGTH = 300;

function releaseNotes(lines: unknown[]): string[] {
  const notes: string[] = [];
  for (const line of lines) {
    if (typeof line !== 'string') continue;
    const note = line.replace(/\s+/g, ' ').trim();
    if (!note) continue;
    notes.push(note.length > MAX_NOTE_LENGTH ? note.slice(0, MAX_NOTE_LENGTH - 1) + '…' : note);
    if (notes.length === MAX_NOTES) break;
  }
  return notes;
}

/** The change list in a release's text: its Markdown bullets (scripts/release_notes.py writes them). */
export function bodyNotes(body: unknown): string[] {
  if (typeof body !== 'string') return [];
  return releaseNotes(body.split(/\r?\n/).map((line) => /^\s*[-*]\s+(.+)$/.exec(line)?.[1]));
}

/** A real calendar day from a date or timestamp, as YYYY-MM-DD. */
export function releaseDate(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const day = /^(\d{4}-\d{2}-\d{2})(?:$|T)/.exec(value)?.[1];
  if (!day) return undefined;
  const parsed = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(day) ? day : undefined;
}

export function isPlatform(value: unknown): value is Platform {
  return typeof value === 'string' && Object.hasOwn(PLATFORMS, value);
}

function versionParts(value: string): number[] | null {
  if (!/^\d+\.\d+\.\d+$/.test(value)) return null;
  const parts = value.split('.').map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}

export function isNewer(candidate: string, current: string): boolean {
  const next = versionParts(candidate);
  const previous = versionParts(current);
  if (!next || !previous) return false;
  for (let i = 0; i < 3; i++) {
    if (next[i] !== previous[i]) return next[i] > previous[i];
  }
  return false;
}

function packagePlatform(platform: Platform): string {
  return platform === 'raspberry-pi-arm64' ? 'RPi-ARM64' : platform === 'raspberry-pi-arm32' ? 'RPi-ARM32' : platform;
}

/**
 * The release the native launcher found, with this platform's package from its release page
 * and the date and change list the launcher read from the release's release-notes.json.
 */
export function nativeRelease(
  version: string,
  platform: Platform,
  details: { date?: unknown; notes?: unknown } = {},
): Release {
  if (!versionParts(version)) throw new Error('Invalid release');
  const base = `https://github.com/${DOWNLOAD_REPO}/releases`;
  const tag = `v${version}`;
  const name = `LaserForge-Portable-${packagePlatform(platform)}-${tag}.zip`;
  return {
    version,
    url: `${base}/tag/${tag}`,
    downloads: { [platform]: `${base}/download/${tag}/${name}` },
    date: releaseDate(details.date),
    notes: Array.isArray(details.notes) ? releaseNotes(details.notes) : [],
  };
}

/** Only stable releases and exact package URLs from our public downloads repository. */
export function parseRelease(value: unknown): Release {
  if (!value || typeof value !== 'object') throw new Error('Invalid release');
  const data = value as Record<string, unknown>;
  const tag = data.tag_name;
  if (
    typeof tag !== 'string' ||
    !tag.startsWith('v') ||
    !versionParts(tag.slice(1)) ||
    data.draft !== false ||
    data.prerelease !== false ||
    !Array.isArray(data.assets)
  ) {
    throw new Error('Invalid release');
  }
  const base = `https://github.com/${DOWNLOAD_REPO}/releases`;
  if (data.html_url !== `${base}/tag/${tag}`) throw new Error('Invalid release URL');
  const downloads: Release['downloads'] = {};
  for (const platform of Object.keys(PLATFORMS) as Platform[]) {
    const short = packagePlatform(platform);
    for (const suffix of new Set([`${short}-${tag}`, `${platform}-${tag}`, short, platform])) {
    const name = `LaserForge-Portable-${suffix}.zip`;
    const url = `${base}/download/${tag}/${name}`;
    if (
      data.assets.some((asset: unknown) => {
        if (!asset || typeof asset !== 'object') return false;
        const entry = asset as Record<string, unknown>;
        return (
          entry.name === name &&
          entry.browser_download_url === url &&
          entry.state === 'uploaded' &&
          typeof entry.size === 'number' &&
          entry.size > 0
        );
      })
    )
      {
        downloads[platform] = url;
        break;
      }
    }
  }
  if (!Object.keys(downloads).length) throw new Error('No portable downloads');
  return {
    version: tag.slice(1),
    url: `${base}/tag/${tag}`,
    downloads,
    date: releaseDate(data.published_at),
    notes: bodyNotes(data.body),
  };
}

export async function fetchRelease(): Promise<Release> {
  const response = await fetch(RELEASE_API, {
    signal: AbortSignal.timeout(10_000),
    cache: 'no-store',
    credentials: 'omit',
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (!response.ok) throw new Error(`Update check failed (${response.status})`);
  return parseRelease(await response.json());
}

