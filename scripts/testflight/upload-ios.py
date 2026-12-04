#!/usr/bin/env python3
"""Upload one verified IPA to App Store Connect and persist its receipt."""
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import release


def delivery_id(response):
    """Return an explicit delivery identifier when altool supplies one."""
    def walk(value):
        if isinstance(value, dict):
            for key, child in value.items():
                if key.lower() in ('deliveryid', 'delivery_id', 'jobid', 'job_id') and isinstance(child, (str, int)):
                    return str(child)
                found = walk(child)
                if found:
                    return found
        elif isinstance(value, list):
            for child in value:
                found = walk(child)
                if found:
                    return found
        return None
    return walk(response)


def altool_succeeded(response):
    # Current altool success JSON reports success-message and an empty
    # product-errors array; it does not consistently return a delivery ID.
    return (isinstance(response, dict)
            and isinstance(response.get('success-message'), str)
            and bool(response['success-message'].strip())
            and response.get('product-errors', []) == [])

def main():
    p=argparse.ArgumentParser()
    p.add_argument('ipa'); p.add_argument('manifest'); p.add_argument('output_dir', nargs='?')
    a=p.parse_args(); ipa=Path(a.ipa).resolve(); manifest=Path(a.manifest).resolve(); out=Path(a.output_dir).resolve() if a.output_dir else ipa.parent; out.mkdir(parents=True,exist_ok=True)
    for name in ('ASC_KEY_ID','ASC_ISSUER_ID','ASC_PRIVATE_KEY'):
        if not os.environ.get(name): raise SystemExit(f'Missing required environment variable: {name}')
    # Re-run local verification before allowing any outbound upload.
    verify=out/'verification.json'
    subprocess.run([sys.executable,str(Path(__file__).with_name('verify-ipa.py')),str(ipa),str(manifest),str(verify)],check=True)
    checked=json.loads(verify.read_text())
    print('IPA verified; recording upload_started phase.',flush=True)
    m=release.load_manifest(manifest)
    if not release.begin_upload(release.ASC(),release.GitHub(),m):
        print('This exact release is already present in App Store Connect; skipping upload.')
        return
    with tempfile.TemporaryDirectory(prefix='spinetest-asc-key-') as td:
        private_dir=Path(td)/'private_keys'; private_dir.mkdir(parents=True)
        key=private_dir/f"AuthKey_{os.environ['ASC_KEY_ID']}.p8"
        key.write_text(os.environ['ASC_PRIVATE_KEY'].replace('\\n','\n'))
        key.chmod(0o600)
        cmd=['xcrun','altool','--upload-app','--type','ios','--file',str(ipa),'--apiKey',os.environ['ASC_KEY_ID'],'--apiIssuer',os.environ['ASC_ISSUER_ID'],'--output-format','json']
        print('Uploading IPA to App Store Connect.',flush=True)
        cp=subprocess.run(cmd,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,env={**os.environ,'API_PRIVATE_KEYS_DIR':str(private_dir)})
        if cp.returncode:
            raise SystemExit(f'App Store Connect upload failed (altool exit {cp.returncode}); upload_started remains recorded. Inspect App Store Connect before retrying.')
        try: response=json.loads(cp.stdout)
        except json.JSONDecodeError: raise SystemExit('altool returned success without valid JSON; upload_started remains recorded')
        delivery=delivery_id(response)
        if not altool_succeeded(response): raise SystemExit('altool response did not confirm upload success; upload_started remains recorded. Inspect App Store Connect before retrying.')
        receipt={'delivery_id':delivery,'version':checked['version'],'build_number':checked['build_number'],'sha256':checked['sha256'],'ipa_path':str(ipa),'result':'success'}
        receipt_path=out/'upload-receipt.json'
        receipt_path.write_text(json.dumps(receipt,indent=2)+'\n')
        receipt_path.chmod(0o600)
    # Only advance after the receipt is durable on disk.
    phase=[sys.executable,str(Path(__file__).with_name('release.py')),'phase','--manifest',str(manifest),'--phase','uploaded']
    if delivery: phase += ['--delivery-id',delivery]
    subprocess.run(phase,check=True)
    print(json.dumps({'uploaded':True,'delivery_id':delivery,'receipt_path':str(receipt_path)}))

if __name__=='__main__': main()
