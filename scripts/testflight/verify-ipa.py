#!/usr/bin/env python3
"""Strict structural and signing checks for the exported SpineTest IPA."""
import argparse
import hashlib
import json
import plistlib
import re
import struct
import subprocess
import tempfile
import zlib
import zipfile
from pathlib import Path

TEAM = "7CLS8FT3WS"
BUNDLE = "org.spinetest"
REQUIRED_PRIVACY = {"NSPrivacyAccessedAPICategoryUserDefaults", "NSPrivacyAccessedAPICategoryFileTimestamp", "NSPrivacyAccessedAPICategoryDiskSpace", "NSPrivacyAccessedAPICategorySystemBootTime"}

def run(*args):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True).stdout

def fail(message):
    raise SystemExit(f"IPA verification failed: {message}")

def opaque_png(path):
    data=Path(path).read_bytes()
    if not data.startswith(b'\x89PNG\r\n\x1a\n'): return False
    pos=8; width=height=color=None; idat=[]
    while pos<len(data):
        n=struct.unpack('>I',data[pos:pos+4])[0]; kind=data[pos+4:pos+8]; chunk=data[pos+8:pos+8+n]; pos+=12+n
        if kind==b'IHDR': width,height,depth,color,_,_,_=struct.unpack('>IIBBBBB',chunk)
        if kind==b'IDAT': idat.append(chunk)
        if kind==b'IEND': break
    # App Store icons must not carry an alpha channel, even if every pixel is
    # fully opaque. The source asset is the controlled 1024px RGB icon.
    if width != 1024 or height != 1024 or depth!=8 or color != 2: return False
    channels=4 if color==6 else 3; raw=zlib.decompress(b''.join(idat)); stride=width*channels
    if len(raw)!=(stride+1)*height:return False
    prev=bytearray(stride); offset=0
    for _ in range(height):
        filt=raw[offset]; row=bytearray(raw[offset+1:offset+1+stride]); offset+=stride+1
        for i in range(stride):
            left=row[i-channels] if i>=channels else 0; up=prev[i]; ul=prev[i-channels] if i>=channels else 0
            if filt==1: row[i]=(row[i]+left)&255
            elif filt==2: row[i]=(row[i]+up)&255
            elif filt==3: row[i]=(row[i]+((left+up)//2))&255
            elif filt==4:
                q=left+up-ul; pa=abs(q-left); pb=abs(q-up); pc=abs(q-ul)
                row[i]=(row[i]+(left if pa<=pb and pa<=pc else up if pb<=pc else ul))&255
            elif filt!=0:return False
        if color==6 and any(row[i]!=255 for i in range(3,stride,4)):return False
        prev=row
    return True

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("ipa"); ap.add_argument("manifest"); ap.add_argument("output_json")
    a=ap.parse_args(); ipa=Path(a.ipa).resolve(); m=json.load(open(a.manifest))
    with tempfile.TemporaryDirectory(prefix="spinetest-ipa-verify-") as td:
        with zipfile.ZipFile(ipa) as z:
            bad=z.testzip()
            if bad: fail(f"corrupt ZIP member {bad}")
            z.extractall(td)
        apps=list(Path(td,"Payload").glob("*.app"))
        if len(apps)!=1: fail("expected exactly one Payload app")
        app=apps[0]; info=plistlib.load(open(app/"Info.plist","rb"))
        if info.get("CFBundleIdentifier")!=BUNDLE: fail("bundle identifier mismatch")
        if info.get("CFBundleShortVersionString")!=str(m["version"]): fail("marketing version mismatch")
        if info.get("CFBundleVersion")!=str(m["build_number"]): fail("build number mismatch")
        if info.get("MinimumOSVersion") and tuple(map(int,info["MinimumOSVersion"].split('.')[:2])) > (26,0): fail("minimum OS version exceeds SDK baseline")
        if info.get("DTSDKName","").startswith("iphoneos") and int(info["DTSDKName"].split('.')[0].replace('iphoneos',''))<26: fail("built with SDK older than iOS 26")
        if info.get("ITSAppUsesNonExemptEncryption") is not False: fail("encryption declaration missing/incorrect")
        if not info.get('NSCameraUsageDescription') or not info.get('NSMotionUsageDescription'): fail('camera/motion usage description missing')
        archs=run("lipo","-archs",str(app/"SpineTest")).split()
        if "arm64" not in archs: fail("arm64 executable missing")
        if "arm64e" in archs and "arm64" not in archs: fail("arm64e-only executable")
        # Validate code signature and embedded provisioning profile.
        run("codesign","--verify","--deep","--strict",str(app))
        ent_text=run("codesign","-d","--entitlements",":-",str(app))
        # codesign writes the plist to stdout on current macOS; support stderr variants too.
        try: ent=plistlib.loads(ent_text.encode())
        except Exception:
            raw=subprocess.run(["codesign","-d","--entitlements",":-",str(app)],stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True)
            try: ent=plistlib.loads(raw.stdout)
            except Exception: fail("could not read signed entitlements")
        if ent.get("application-identifier")!=f"{TEAM}.{BUNDLE}": fail("signed application identifier mismatch")
        if ent.get("get-task-allow") is not False: fail("development entitlement enabled")
        profile=app/"embedded.mobileprovision"
        if not profile.exists(): fail("embedded provisioning profile missing")
        decoded=run("security","cms","-D","-i",str(profile))
        p=plistlib.loads(decoded.encode()); pe=p["Entitlements"]
        if pe.get("application-identifier")!=f"{TEAM}.{BUNDLE}" or pe.get("com.apple.developer.team-identifier")!=TEAM: fail("profile team/bundle mismatch")
        if pe.get("get-task-allow") is not False or p.get("ProvisionedDevices") or p.get("ProvisionsAllDevices"): fail("profile is not App Store distribution")
        if p.get("ExpirationDate") is None: fail("profile expiration missing")
        if p["ExpirationDate"].timestamp() < __import__('time').time(): fail("profile expired")
        manifests=list(app.rglob('PrivacyInfo.xcprivacy'))
        if not manifests: fail('privacy manifests missing')
        accessed=set()
        for privacy in manifests:
            privacy_doc=plistlib.load(open(privacy,'rb'))
            accessed.update(x.get('NSPrivacyAccessedAPIType') for x in privacy_doc.get('NSPrivacyAccessedAPITypes',[]))
            if privacy_doc.get('NSPrivacyTracking') is not False: fail(f'tracking declaration missing/incorrect in {privacy.relative_to(app)}')
        if not REQUIRED_PRIVACY <= accessed: fail('privacy manifests omit required accessed API categories')
        icon_source=Path(__file__).resolve().parents[2]/'mobile'/'assets'/'icon.png'
        # Xcode compiles the icon into Assets.car, so exported apps need not
        # contain a PNG copy. Validate the exact source used by the asset catalog.
        if not opaque_png(icon_source): fail('source icon must be an opaque 8-bit RGB PNG')
        # Reject dev-only payloads and frameworks in the release bundle.
        for pth in app.rglob("*"):
            low=str(pth.relative_to(app)).lower()
            if any(x in low for x in ("expo-dev-client", "devlauncher", "react-native-debugger")): fail(f"development client payload found: {pth.relative_to(app)}")
        if list(app.rglob("*.dSYM")): fail("debug symbols were embedded in app")
    digest=hashlib.sha256(ipa.read_bytes()).hexdigest()
    result={"ok":True,"ipa_path":str(ipa),"sha256":digest,"version":str(m["version"]),"build_number":str(m["build_number"]),"team_id":TEAM,"bundle_id":BUNDLE}
    Path(a.output_json).write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps(result))

if __name__=="__main__": main()
