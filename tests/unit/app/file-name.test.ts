import { describe, expect, it } from 'vitest';
import { baseName, projectNameFromFile } from '$app/lib/file-name';

describe('file names', () => {
  it('drops the last extension for a base name', () => {
    expect(baseName('photo.png')).toBe('photo');
    expect(baseName('README')).toBe('README');
  });

  it('names a project after its file', () => {
    expect(projectNameFromFile('Coaster set.olaser')).toBe('Coaster set');
    expect(projectNameFromFile('Sign.OLASER')).toBe('Sign');
    expect(projectNameFromFile('  Tray  .olaser')).toBe('Tray');
    // A file that lost its extension keeps every dot in its name.
    expect(projectNameFromFile('Sign v1.5')).toBe('Sign v1.5');
    expect(projectNameFromFile('.olaser')).toBeNull();
  });
});
