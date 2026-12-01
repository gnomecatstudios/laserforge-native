import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bodyNotes,
  DOWNLOAD_REPO,
  fetchRelease,
  isNewer,
  isPlatform,
  nativeRelease,
  parseRelease,
  PLATFORMS,
  releaseDate,
} from '$app/updates/releases';

function release() {
  const base = `https://github.com/${DOWNLOAD_REPO}/releases`;
  return {
    tag_name: 'v0.3.0',
    html_url: `${base}/tag/v0.3.0`,
    draft: false,
    prerelease: false,
    assets: Object.keys(PLATFORMS).map((platform) => ({
      name: `LaserForge-Portable-${platform}.zip`,
      state: 'uploaded',
      size: 100,
      browser_download_url: `${base}/download/v0.3.0/LaserForge-Portable-${platform}.zip`,
    })),
  };
}

afterEach(() => vi.unstubAllGlobals());
describe('portable releases', () => {
  it.each([
    ['0.10.0', '0.9.0', true],
    ['1.0.0', '0.99.99', true],
    ['0.2.1', '0.2.0', true],
    ['0.2.0', '0.2.0', false],
    ['0.1.9', '0.2.0', false],
    ['0.3.0-beta', '0.2.0', false],
    ['garbage', '0.2.0', false],
    ['0.3.0', 'unknown', false],
  ])('compares %s against %s', (next, current, expected) => {
    expect(isNewer(next, current)).toBe(expected);
  });
  it('maps all four supported architectures to their own package', () => {
    const parsed = parseRelease(release());
    expect(Object.keys(parsed.downloads)).toHaveLength(4);
    for (const p of Object.keys(PLATFORMS)) {
      expect(isPlatform(p)).toBe(true);
      if (isPlatform(p)) expect(parsed.downloads[p]).toContain(`${p}.zip`);
    }
    expect(isPlatform('__proto__')).toBe(false);
    expect(isPlatform('toString')).toBe(false);
    expect(isPlatform('linux-arm')).toBe(false);
  });
  it('ignores unsupported packages in historical releases', () => {
    const data = release();
    for (const platform of ['macos-intel', 'macos-apple-silicon']) {
      expect(isPlatform(platform)).toBe(false);
      data.assets.push({
        name: `LaserForge-Portable-${platform}.zip`,
        state: 'uploaded',
        size: 100,
        browser_download_url: `https://github.com/${DOWNLOAD_REPO}/releases/download/v0.3.0/LaserForge-Portable-${platform}.zip`,
      });
    }
    expect(Object.keys(parseRelease(data).downloads)).toEqual(Object.keys(PLATFORMS));
  });
  it('rejects drafts, prereleases, bad versions and redirected release URLs', () => {
    for (const change of [
      { draft: true },
      { prerelease: true },
      { tag_name: 'v1.0.0-rc' },
      { html_url: 'https://evil.example/release' },
      { assets: [] },
    ]) {
      expect(() => parseRelease({ ...release(), ...change })).toThrow();
    }
  });
  it('does not offer missing, incomplete or foreign downloads', () => {
    const data = release();
    data.assets[0].browser_download_url = 'javascript:alert(1)';
    data.assets[1].state = 'new';
    data.assets[2].size = 0;
    expect(Object.keys(parseRelease(data).downloads)).toEqual([
      'raspberry-pi-arm32',
    ]);
  });
  it('reads the release date and the change list from the release text', () => {
    const parsed = parseRelease({
      ...release(),
      published_at: '2026-12-01T18:22:31Z',
      body: [
        "## What's new",
        '',
        '- Keep tracing over a reference from being knocked off course',
        '* Tag images as   references',
        '-   ',
        '',
        '**Full Changelog**: https://github.com/example/compare/v0.2.0...v0.3.0',
      ].join('\r\n'),
    });
    expect(parsed.date).toBe('2026-12-01');
    expect(parsed.notes).toEqual([
      'Keep tracing over a reference from being knocked off course',
      'Tag images as references',
    ]);
  });
  it('shows nothing for releases without a change list or date', () => {
    const parsed = parseRelease({ ...release(), body: '**Full Changelog**: https://example/compare' });
    expect(parsed.notes).toEqual([]);
    expect(parsed.date).toBeUndefined();
    expect(parseRelease({ ...release(), body: null, published_at: 7 }).notes).toEqual([]);
  });
  it('keeps release text plain and bounded', () => {
    const notes = bodyNotes(Array.from({ length: 80 }, (_, i) => `- Change ${i}`).join('\n'));
    expect(notes).toHaveLength(50);
    expect(notes[49]).toBe('Change 49');
    const [long] = bodyNotes(`- ${'x'.repeat(400)}`);
    expect(long).toHaveLength(300);
    expect(long.endsWith('…')).toBe(true);
    expect(bodyNotes('- <img src=x onerror=alert(1)>')).toEqual(['<img src=x onerror=alert(1)>']);
  });
  it.each([
    ['2026-12-01', '2026-12-01'],
    ['2026-12-01T23:59:59Z', '2026-12-01'],
    ['2026-02-30', undefined],
    ['2026-13-01', undefined],
    ['20261201', undefined],
    ['2026-12-01 evil', undefined],
    [null, undefined],
  ])('accepts only real calendar days: %s', (value, expected) => {
    expect(releaseDate(value)).toBe(expected);
  });
  it('takes the date and change list the native launcher read', () => {
    const parsed = nativeRelease('3.1.0', 'linux-x64', {
      date: '2026-12-01',
      notes: ['  Faster   previews ', 7, '', 'Trace by hand'],
    });
    expect(parsed.date).toBe('2026-12-01');
    expect(parsed.notes).toEqual(['Faster previews', 'Trace by hand']);
    // Launchers before release notes send only the version.
    expect(nativeRelease('3.1.0', 'linux-x64')).toMatchObject({ notes: [], date: undefined });
    expect(nativeRelease('3.1.0', 'linux-x64', { notes: 'not a list' }).notes).toEqual([]);
  });
  it('reports HTTP failures and uses credential-free uncached checks with a timeout', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('', { status: 403 }));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchRelease()).rejects.toThrow('403');
    expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'omit', cache: 'no-store' });
    expect(fetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});

