import { PROJECT_EXTENSION } from '$lib/config/app';

/** "photo.png" → "photo"; names without an extension stay as they are. */
export function baseName(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/**
 * The name a project file gives the project it holds: "Coaster set.olaser" → "Coaster set".
 * Only the project extension comes off, so "Sign v1.5" (a file that lost its extension) stays
 * whole. Null when nothing is left.
 */
export function projectNameFromFile(fileName: string): string | null {
  const name = fileName.toLowerCase().endsWith(PROJECT_EXTENSION)
    ? fileName.slice(0, -PROJECT_EXTENSION.length)
    : fileName;
  return name.trim() || null;
}
