import importlib.util
import json
import re
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('release_notes', ROOT / 'scripts/release_notes.py')
release_notes = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release_notes)


class ReleaseNotesTest(unittest.TestCase):
    """Every release carries the change list the update dialog shows."""

    def test_change_list_skips_publish_commits_merges_and_repeats(self):
        notes = release_notes.change_list([
            'Keep tracing over a reference from being knocked off course',
            'Refresh verified portable distributions v3.0.15',
            "Merge branch 'main' into feature",
            '  Tag images   as references  ',
            '',
            'Keep tracing over a reference from being knocked off course',
        ])
        self.assertEqual(notes, ['Keep tracing over a reference from being knocked off course',
                                 'Tag images as references'])

    def test_long_release_is_summarised(self):
        notes = release_notes.change_list([f'Change {i}' for i in range(40)])
        self.assertEqual(len(notes), release_notes.MAX_NOTES)
        self.assertEqual(notes[-2], f'Change {release_notes.MAX_NOTES - 2}')
        self.assertEqual(notes[-1], f'…and {40 - release_notes.MAX_NOTES + 1} more changes')

    def test_writes_matching_release_text_and_asset(self):
        with tempfile.TemporaryDirectory() as folder:
            text, data = release_notes.write_notes(
                Path(folder), '3.0.17', 'v3.0.16', ['Second change', 'First change'], date='2026-12-01')
            self.assertEqual(data.name, 'release-notes.json')
            self.assertEqual(json.loads(data.read_text(encoding='utf-8')), {
                'version': '3.0.17', 'date': '2026-12-01', 'notes': ['Second change', 'First change']})
            body = text.read_text(encoding='utf-8')
            # The app reads the bullets back as the change list (bodyNotes in releases.ts).
            self.assertEqual(re.findall(r'^\s*[-*]\s+(.+)$', body, re.M), ['Second change', 'First change'])
            self.assertIn('/compare/v3.0.16...v3.0.17', body)

    def test_first_release_and_empty_release(self):
        with tempfile.TemporaryDirectory() as folder:
            text, data = release_notes.write_notes(Path(folder), '1.0.0', '', [], date='2026-12-01')
            self.assertEqual(json.loads(data.read_text(encoding='utf-8'))['notes'], [])
            self.assertNotIn('- ', text.read_text(encoding='utf-8'))
            with self.assertRaises(ValueError):
                release_notes.write_notes(Path(folder), 'v1.0.0', '', [])


if __name__ == '__main__':
    unittest.main()
