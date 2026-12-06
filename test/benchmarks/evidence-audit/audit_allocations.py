#!/usr/bin/env python3
"""Read-only verifier for the scene benchmark archives (V4/V5/native)."""
import argparse
import gzip
import hashlib
import json
import math
import statistics
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path


class AuditError(Exception):
    pass


def audit(path, expected_sha=None):
    checks = 0

    def check(condition, label):
        nonlocal checks
        checks += 1
        if not condition:
            raise AuditError(label)

    def equal(actual, expected, label):
        if isinstance(actual, (int, float)) and isinstance(expected, (int, float)):
            check(math.isclose(actual, expected, rel_tol=1e-10, abs_tol=1e-7), label)
        else:
            check(actual == expected, label)

    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if expected_sha:
        equal(digest, expected_sha.lower(), 'SHA-256 mismatch')
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        check(len(names) == len(set(names)), 'duplicate archive paths')
        check(archive.testzip() is None, 'ZIP CRC failure')
        payload = json.loads(archive.read('results.json'))
        summary = json.loads(archive.read('summary.json'))
        rows = payload['results']
        check(bool(rows), 'empty campaign')
        equal([r['index'] for r in rows], list(range(len(rows))), 'run indices')
        groups = defaultdict(list)
        references = 0
        for row in rows:
            i, mode = row['index'], row['mode']
            tag = f'{i}-{mode}'
            check(mode in {'baseline', 'candidate', 'ordered'}, f'{tag}: mode')
            times = row['submissionMs']
            frames = row['frames']
            equal(len(times), frames, f'{tag}: frame count')
            check(frames > 0 and all(math.isfinite(x) and x >= 0 for x in times), f'{tag}: invalid times')
            equal(statistics.median(times), row['medianSubmissionMs'], f'{tag}: median')
            equal(sorted(times)[math.ceil(frames * .95)-1], row['p95SubmissionMs'], f'{tag}: p95')
            check(row['drawCalls'] >= row['scenario']['objects'], f'{tag}: draws')
            check(row['minTriangles'] >= row['scenario']['objects'] * 12, f'{tag}: triangles')
            trace = json.loads(gzip.decompress(archive.read(tag + '.json.gz')))
            events = trace if isinstance(trace, list) else trace['traceEvents']
            starts = [e for e in events if e.get('name') == 'oss-sort-start']
            ends = [e for e in events if e.get('name') == 'oss-sort-end']
            check(len(starts) == len(ends) == 1, f'{tag}: trace markers')
            start, end = starts[0], ends[0]
            check((start['pid'], start['tid']) == (end['pid'], end['tid']) and start['ts'] < end['ts'], f'{tag}: trace interval')
            for kind in ('MinorGC', 'MajorGC'):
                gc = [e for e in events if e.get('name') == kind and e.get('ph') == 'X' and (e.get('pid'), e.get('tid')) == (start['pid'], start['tid']) and start['ts'] <= e['ts'] < end['ts']]
                equal(len(gc), row['gc'][kind]['count'], f'{tag}: {kind} count')
                equal(sum(e.get('dur', 0) for e in gc)/1000, row['gc'][kind]['durationMs'], f'{tag}: {kind} duration')
            profile = json.loads(gzip.decompress(archive.read(tag + '.heapprofile.json.gz')))
            totals = Counter()
            ids = set()
            stack = [(profile['head'], False, False)]
            while stack:
                node, in_cmp, in_sort = stack.pop()
                check_id = node['id']
                if check_id in ids:
                    raise AuditError(f'{tag}: duplicate profile node')
                ids.add(check_id)
                cf = node['callFrame']
                engine = cf['url'].endswith('/' + mode + '/three.webgpu.js')
                cmp = engine and cf['functionName'] == 'painterSortStable'
                sort = engine and cf['functionName'] == 'sort'
                size = node['selfSize']
                if not math.isfinite(size) or size < 0:
                    raise AuditError(f'{tag}: invalid profile node size')
                totals['totalEstimatedBytes'] += size
                totals['comparatorNodes'] += int(cmp)
                totals['sortNodes'] += int(sort)
                totals['comparatorSelfBytes'] += size if cmp else 0
                totals['comparatorInclusiveBytes'] += size if cmp or in_cmp else 0
                totals['sortInclusiveBytes'] += size if sort or in_sort else 0
                stack.extend((child, cmp or in_cmp, sort or in_sort) for child in node.get('children', []))
            samples = profile['samples']
            check(all(s['nodeId'] in ids for s in samples), f'{tag}: orphan sample')
            references += len(samples)
            allocation = row['allocation']
            equal(len(samples), allocation['sampleCount'], f'{tag}: sample count')
            equal(allocation['frames'], frames, f'{tag}: profile frame count')
            for key, value in totals.items():
                equal(value, allocation[key], f'{tag}: {key}')
            groups[(row['scenario']['name'], mode)].append(row)
        equal(set(groups), {(scenario, mode) for scenario, modes in summary.items() for mode in modes}, 'summary groups')
        for (scenario, mode), runs in groups.items():
            med = statistics.median
            expected = summary[scenario][mode]
            calculated = {
                'runs': len(runs), 'frames': sum(r['frames'] for r in runs),
                'medianOfRunMedians': med(r['medianSubmissionMs'] for r in runs),
                'runMedianRange': [min(r['medianSubmissionMs'] for r in runs), max(r['medianSubmissionMs'] for r in runs)],
                'medianOfRunP95': med(r['p95SubmissionMs'] for r in runs),
                'totalElapsedMs': sum(r['elapsedMs'] for r in runs),
                'minorGC': sum(r['gc']['MinorGC']['count'] for r in runs),
                'majorGC': sum(r['gc']['MajorGC']['count'] for r in runs),
                'medianTotalEstimatedBytesPerFrame': med(r['allocation']['totalEstimatedBytes']/r['frames'] for r in runs),
                'medianComparatorEstimatedBytesPerFrame': med(r['allocation']['comparatorInclusiveBytes']/r['frames'] for r in runs),
                'medianSortEstimatedBytesPerFrame': med(r['allocation']['sortInclusiveBytes']/r['frames'] for r in runs),
                'comparatorNodes': [r['allocation']['comparatorNodes'] for r in runs],
                'sortNodes': [r['allocation']['sortNodes'] for r in runs],
            }
            for key, value in calculated.items():
                equal(value, expected[key], f'{scenario}/{mode}: {key}')
        for scenario in summary:
            sr = [r for r in rows if r['scenario']['name'] == scenario]
            for key in ('frames', 'drawCalls', 'maxDrawCalls', 'minTriangles', 'maxTriangles'):
                check(all(r[key] == sr[0][key] for r in sr), f'{scenario}: unmatched {key}')
        adapters = [r['metadata'].get('adapter') for r in rows]
        if any(a is not None for a in adapters):
            check(all(a == adapters[0] and a and a.get('isFallbackAdapter') is False for a in adapters), 'native adapter mismatch')
    return {'status': 'PASS', 'archive': path.name, 'sha256': digest, 'runs': len(rows), 'checks': checks, 'sampleReferences': references, 'reference': payload['ref'], 'candidate': payload['candidateRef']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('--sha256', help='Expected trusted archive SHA-256')
    args = parser.parse_args()
    try:
        print(json.dumps(audit(args.archive, args.sha256), indent=2))
    except (AuditError, OSError, ValueError, KeyError, TypeError, zipfile.BadZipFile) as exc:
        print(json.dumps({'status': 'FAIL', 'reason': str(exc)}), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
