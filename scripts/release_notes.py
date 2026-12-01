#!/usr/bin/env python3
"""Write a release's notes: the date and change list the update dialog shows.

The changes are the subjects of the commits since the previous release, newest first,
without the publish run's own commits. Writes two files to --out:

- release-notes.md, the GitHub release text. Browser editions read it from the API.
- release-notes.json, attached to the release. Native launchers read it from the
  release's download URL, like SHA256SUMS.txt, because GitHub's API is rate-limited.
"""
import argparse
import datetime
import json
import re
import subprocess
from pathlib import Path

REPO = 'gnomecatstudios/laserforge-native'
MAX_NOTES = 30
# Publish commits and merges say nothing about what changed for users.
SKIP = re.compile(r'(Refresh verified portable distributions|Merge (branch|pull request|remote-tracking branch))\b')


def change_list(subjects):
    """Readable, unique change lines, newest first, with a count of any left out."""
    notes = []
    for subject in subjects:
        line = ' '.join(subject.split())
        if line and not SKIP.match(line) and line not in notes:
            notes.append(line)
    if len(notes) > MAX_NOTES:
        notes = notes[:MAX_NOTES - 1] + [f'…and {len(notes) - MAX_NOTES + 1} more changes']
    return notes


def release_text(version, previous, notes, repo=REPO):
    """The release's Markdown: bullets that the app reads back as its change list."""
    lines = []
    if notes:
        lines += ["## What's new", '', *(f'- {note}' for note in notes), '']
    if previous:
        lines.append(f'**Full Changelog**: https://github.com/{repo}/compare/{previous}...v{version}')
    else:
        lines.append(f'Laser Forge v{version}')
    return '\n'.join(lines) + '\n'


def release_json(version, date, notes):
    return json.dumps({'version': version, 'date': date, 'notes': notes}, indent=2, ensure_ascii=False) + '\n'


def commit_subjects(repo, previous, head):
    """Subjects of the commits after the previous release tag up to head, newest first."""
    subjects, page = [], 1
    while True:
        result = subprocess.run(
            ['gh', 'api', f'repos/{repo}/compare/{previous}...{head}?per_page=100&page={page}',
             '--jq', r'{total: .total_commits, subjects: [.commits[].commit.message | split("\n")[0]]}'],
            check=True, capture_output=True, text=True)
        data = json.loads(result.stdout)
        subjects += data['subjects']
        if not data['subjects'] or len(subjects) >= data['total'] or page == 20:
            return subjects[::-1]  # GitHub lists them oldest first
        page += 1


def write_notes(out, version, previous, subjects, repo=REPO, date=None):
    """Write both files; returns their paths (Markdown, JSON)."""
    if not re.fullmatch(r'\d+\.\d+\.\d+', version):
        raise ValueError(f'Invalid stable version: {version}')
    date = date or datetime.datetime.now(datetime.timezone.utc).date().isoformat()
    notes = change_list(subjects)
    out.mkdir(parents=True, exist_ok=True)
    text, data = out / 'release-notes.md', out / 'release-notes.json'
    text.write_text(release_text(version, previous, notes, repo), encoding='utf-8', newline='\n')
    data.write_text(release_json(version, date, notes), encoding='utf-8', newline='\n')
    return text, data


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--version', required=True, help='the release being published, without the v')
    parser.add_argument('--previous', default='', help="the latest release's tag; empty for the first release")
    parser.add_argument('--head', required=True, help='the commit or branch being released')
    parser.add_argument('--repo', default=REPO)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    subjects = commit_subjects(args.repo, args.previous, args.head) if args.previous else []
    text, data = write_notes(args.out, args.version, args.previous, subjects, args.repo)
    print(text.read_text(encoding='utf-8'), end='')
    print(f'Wrote {text} and {data}')


if __name__ == '__main__':
    main()
