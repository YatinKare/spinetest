#!/usr/bin/env python3
"""Dispatch one manual release and return its URL without monitoring the build."""
import argparse
import json
import re
import subprocess
import time
import uuid
from pathlib import Path

REPOSITORY = 'YatinKare/spinetest'
WORKFLOW = 'testflight.yml'


def gh(*args, payload=None):
    result = subprocess.run(
        ['gh', *args], input=payload, text=True, capture_output=True, check=True
    )
    return result.stdout


def existing_run(request_id):
    runs = json.loads(gh(
        'run', 'list', '--repo', REPOSITORY, '--workflow', WORKFLOW,
        '--event', 'workflow_dispatch', '--branch', 'main', '--limit', '100',
        '--json', 'displayTitle,url'
    ))
    return next((r['url'] for r in runs if r['displayTitle'].endswith(' · ' + request_id)), None)


def start(notes, request_id):
    if not notes.strip() or len(notes) > 4000:
        raise ValueError('What to Test must contain 1–4000 characters.')
    if not re.fullmatch(r'[A-Za-z0-9_-]{1,80}', request_id):
        raise ValueError('request-id must contain 1–80 letters, digits, hyphens or underscores.')
    found = existing_run(request_id)
    if found:
        return found
    gh('api', '--method', 'POST',
       f'repos/{REPOSITORY}/actions/workflows/{WORKFLOW}/dispatches', '--input', '-',
       payload=json.dumps({'ref': 'main', 'inputs': {
           'what_to_test': notes, 'request_id': request_id
       }}))
    for _ in range(10):
        found = existing_run(request_id)
        if found:
            return found
        time.sleep(1)
    # Dispatch succeeded. Never dispatch again just because GitHub's list is delayed.
    return (f'https://github.com/{REPOSITORY}/actions/workflows/{WORKFLOW}'
            f' (dispatched request {request_id}; run listing is delayed)')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--notes-file', required=True, type=Path)
    parser.add_argument('--request-id', default=None)
    args = parser.parse_args()
    try:
        print(start(args.notes_file.read_text(), args.request_id or uuid.uuid4().hex))
    except (ValueError, OSError, subprocess.CalledProcessError, json.JSONDecodeError) as exc:
        parser.exit(1, f'Release was not confirmed: {exc}\n')


if __name__ == '__main__':
    main()
