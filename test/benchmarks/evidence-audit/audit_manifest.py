#!/usr/bin/env python3
"""Validate campaign completeness and provenance against an external manifest."""
import argparse
import hashlib
import json
from pathlib import Path
import sys
import zipfile


def require(condition, label):
    if not condition:
        raise ValueError(label)


def verify(archive_path, manifest):
    digest = hashlib.sha256(archive_path.read_bytes()).hexdigest()
    require(digest == manifest['sha256'], 'archive SHA-256 mismatch')
    with zipfile.ZipFile(archive_path) as archive:
        require(archive.testzip() is None, 'archive CRC failure')
        data = json.loads(archive.read('results.json'))
        for key in ('ref', 'candidateRef', 'experimentRef'):
            require(data.get(key) == manifest.get(key), 'revision mismatch: ' + key)
        expected = [(s['name'], s['objects'], s['dynamic'], mode)
                    for s in manifest['scenarios'] for mode in s['order']]
        rows = data['results']
        require(len(rows) == len(expected), 'campaign incomplete or extra runs')
        names = {'results.json', 'summary.json'}
        adapters = []
        for i, (row, fixture) in enumerate(zip(rows, expected)):
            scenario = row['scenario']
            require(row['index'] == i, f'run {i}: index mismatch')
            require((scenario['name'], scenario['objects'], scenario['dynamic'], row['mode']) == fixture, f'run {i}: workload or mode mismatch')
            require(row['frames'] == row['allocation']['frames'] == manifest['frames'], f'run {i}: frame count mismatch')
            require(row['allocation']['samplingInterval'] == manifest['samplingInterval'], f'run {i}: sampling interval mismatch')
            require(row['metadata']['backend'] == 'WebGPU' and row['metadata']['revision'] == manifest['revision'], f'run {i}: engine metadata mismatch')
            require(row['metadata']['userAgent'] == manifest['userAgent'], f'run {i}: browser mismatch')
            require(row['drawCalls'] == row['maxDrawCalls'] == scenario['objects'] + 1, f'run {i}: draw workload mismatch')
            require(row['minTriangles'] == row['maxTriangles'] == scenario['objects'] * 12 + 1, f'run {i}: triangle workload mismatch')
            adapters.append(row['metadata'].get('adapter'))
            tag = f"{i}-{row['mode']}"
            names.update({tag + '.json.gz', tag + '.heapprofile.json.gz'})
        require(len(archive.namelist()) == len(names) and set(archive.namelist()) == names, 'missing, extra or duplicate evidence files')
        require(all(a == manifest.get('adapter') for a in adapters), 'adapter mismatch')
        return {'status': 'PASS', 'runs': len(rows), 'framesPerPhase': sum(r['frames'] for r in rows), 'evidenceFiles': len(names), 'adapter': adapters[0] if adapters else None, 'experimentRefEmbedded': data.get('experimentRef'), 'sha256': digest}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('manifest', type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(verify(args.archive, json.loads(args.manifest.read_text(encoding='utf-8'))), indent=2))
    except (ValueError, KeyError, TypeError, OSError, zipfile.BadZipFile) as exc:
        print(json.dumps({'status': 'FAIL', 'reason': str(exc)}), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
