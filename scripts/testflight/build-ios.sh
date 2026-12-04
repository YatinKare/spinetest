#!/usr/bin/env bash
set -euo pipefail

usage() { echo "Usage: $0 MANIFEST_JSON OUTPUT_DIR" >&2; exit 2; }
[[ $# -eq 2 ]] || usage
manifest=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
out=$2
[[ "$out" = /* ]] || { echo "OUTPUT_DIR must be absolute" >&2; exit 2; }
repo=$(git rev-parse --show-toplevel)
cd "$repo"
export BUNDLE_GEMFILE="$repo/scripts/testflight/Gemfile"
[[ -f "$manifest" ]] || { echo "Manifest not found" >&2; exit 2; }
mkdir -p "$out"
out=$(cd "$out" && pwd)

python3 - "$manifest" > "$out/.manifest-values" <<'PY'
import json, re, sys
m=json.load(open(sys.argv[1]))
for key in ('version','build_number','sha'):
    if key not in m: raise SystemExit(f"manifest missing {key}")
version=str(m['version']); build=str(m['build_number']); sha=str(m['sha'])
if not re.fullmatch(r'\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?',version): raise SystemExit('invalid version')
if not re.fullmatch(r'[1-9]\d*',build): raise SystemExit('invalid build_number')
if not re.fullmatch(r'[0-9a-fA-F]{40}',sha): raise SystemExit('manifest sha must be a full 40-character commit')
print(version); print(build); print(sha)
PY
version=$(sed -n '1p' "$out/.manifest-values"); build=$(sed -n '2p' "$out/.manifest-values"); sha=$(sed -n '3p' "$out/.manifest-values")
rm -f "$out/.manifest-values"
[[ "$(git rev-parse HEAD)" == "$sha" ]] || { echo "Manifest SHA does not match checked-out HEAD" >&2; exit 1; }
[[ "$(xcodebuild -version | awk '/^Xcode /{print $2}')" == "26.0.1" ]] || { echo "Xcode 26.0.1 is required" >&2; exit 1; }
[[ "$(xcrun --sdk iphoneos --show-sdk-version)" == "26.0" ]] || { echo "iOS SDK 26.0 is required" >&2; exit 1; }
[[ "$(node -p 'process.versions.node')" == "24.19.0" ]] || { echo "Node 24.19.0 is required" >&2; exit 1; }
[[ "$(ruby -e 'print RUBY_VERSION')" == "3.3.6" ]] || { echo "Ruby 3.3.6 is required" >&2; exit 1; }

for v in IOS_DISTRIBUTION_P12_BASE64 IOS_DISTRIBUTION_P12_PASSWORD IOS_PROVISIONING_PROFILE_BASE64; do
  [[ -n "${!v:-}" ]] || { echo "Missing required signing environment variable: $v" >&2; exit 1; }
done
work=$(mktemp -d "${TMPDIR:-/tmp}/spinetest-sign.XXXXXX")
keychain="spinetest-ci-$$.keychain-db"
keypass=$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')
profile_path="$HOME/Library/MobileDevice/Provisioning Profiles"
mkdir -p "$profile_path"
cert="$work/distribution.p12"; profile="$work/profile.mobileprovision"
python3 - "$cert" "$profile" <<'PY'
import base64,os,sys
for env,path in zip(('IOS_DISTRIBUTION_P12_BASE64','IOS_PROVISIONING_PROFILE_BASE64'),sys.argv[1:]):
    with open(path,'wb') as f: f.write(base64.b64decode(os.environ[env],validate=True))
    os.chmod(path,0o600)
PY
security cms -D -i "$profile" > "$work/profile.plist"
profile_info=$(python3 - "$work/profile.plist" <<'PY'
import plistlib,sys,datetime
p=plistlib.load(open(sys.argv[1],'rb')); e=p['Entitlements']
assert e.get('application-identifier','').endswith('.org.spinetest'), 'profile bundle identifier mismatch'
assert e.get('com.apple.developer.team-identifier') == '7CLS8FT3WS', 'profile team mismatch'
assert e.get('get-task-allow') is False, 'profile is not App Store distribution'
assert not p.get('ProvisionedDevices') and not p.get('ProvisionsAllDevices'), 'profile is not App Store distribution'
assert datetime.datetime.now(datetime.timezone.utc) < p['ExpirationDate'].replace(tzinfo=datetime.timezone.utc), 'profile expired'
print(p['UUID']); print(p['Name'])
PY
)
profile_uuid=$(printf '%s\n' "$profile_info" | sed -n '1p')
profile_name=$(printf '%s\n' "$profile_info" | sed -n '2p')
existing_profile="$work/existing-profile.mobileprovision"
if [[ -f "$profile_path/$profile_uuid.mobileprovision" ]]; then
  cp "$profile_path/$profile_uuid.mobileprovision" "$existing_profile"
fi
cp "$profile" "$profile_path/$profile_uuid.mobileprovision"
old_keychains=()
while IFS= read -r line; do
  line=$(printf '%s' "$line" | sed 's/^[[:space:]]*//;s/^"//;s/"$//')
  [[ -n "$line" ]] && old_keychains+=("$line")
done < <(security list-keychains -d user)
cleanup() {
  security list-keychains -d user -s "${old_keychains[@]}" >/dev/null 2>&1 || true
  security delete-keychain "$keychain" >/dev/null 2>&1 || true
  if [[ -f "$existing_profile" ]]; then cp "$existing_profile" "$profile_path/$profile_uuid.mobileprovision"; else rm -f "$profile_path/$profile_uuid.mobileprovision"; fi
  rm -rf "$work"
}
trap cleanup EXIT
security create-keychain -p "$keypass" "$keychain"
security set-keychain-settings -lut 21600 "$keychain"
security unlock-keychain -p "$keypass" "$keychain"
security import "$cert" -k "$keychain" -P "$IOS_DISTRIBUTION_P12_PASSWORD" -T /usr/bin/codesign -T /usr/bin/security
security set-key-partition-list -S apple-tool:,apple: -s -k "$keypass" "$keychain" >/dev/null 2>&1
security list-keychains -d user -s "$keychain" "${old_keychains[@]}"
identity=$(security find-identity -v -p codesigning "$keychain" | awk -F '"' '/(Apple|iPhone) Distribution:/{print $2}')
[[ -n "$identity" && "$identity" != *$'\n'* ]] || { echo "Expected one valid Apple/iPhone Distribution signing identity" >&2; exit 1; }
python3 - "$work/signing-check" <<'PY'
from pathlib import Path
import sys
binary=Path(sys.argv[1]); binary.write_bytes(Path('/usr/bin/true').read_bytes()); binary.chmod(0o755)
PY
codesign --force --sign "$identity" --keychain "$keychain" "$work/signing-check"
codesign --verify --strict "$work/signing-check"

app_json=mobile/app.json
backup=$(mktemp)
cp "$app_json" "$backup"
restore_app_json() { cp "$backup" "$app_json"; rm -f "$backup"; }
trap 'restore_app_json; cleanup' EXIT
python3 - "$app_json" "$version" "$build" <<'PY'
import json,sys
p=sys.argv[1]; d=json.load(open(p)); d['expo']['version']=sys.argv[2]; d['expo']['ios']['buildNumber']=sys.argv[3]
open(p,'w').write(json.dumps(d,indent=2)+'\n')
PY
(cd mobile && npx expo prebuild --clean --no-install --platform ios)
cp mobile/release/Podfile.lock mobile/ios/Podfile.lock
(
  cd "$repo/mobile/ios"
  bundle exec pod install --deployment
)
(
cd scripts/testflight
bundle exec ruby - "$repo/mobile/ios/SpineTest.xcodeproj" "$profile_name" "$identity" <<'RUBY'
require 'xcodeproj'
project = Xcodeproj::Project.open(ARGV[0])
target = project.targets.find { |t| t.name == 'SpineTest' }
abort 'SpineTest app target not found' unless target
target.build_configurations.each do |config|
  next unless config.name == 'Release'
  s=config.build_settings
  s['CODE_SIGN_STYLE']='Manual'
  s['CODE_SIGN_IDENTITY']=ARGV[2]
  s['DEVELOPMENT_TEAM']='7CLS8FT3WS'
  s['PROVISIONING_PROFILE_SPECIFIER']=ARGV[1]
  s['CODE_SIGN_ENTITLEMENTS']='SpineTest/SpineTest.entitlements'
end
project.save
pods=File.join(File.dirname(ARGV[0]), 'Pods', 'Pods.xcodeproj')
if File.exist?(pods)
  pp=Xcodeproj::Project.open(pods)
  pp.targets.each do |t|
    t.build_configurations.each { |c| c.build_settings['CODE_SIGNING_ALLOWED']='NO' }
  end
  pp.save
end
RUBY
)
archive="$work/SpineTest.xcarchive"
xcodebuild -workspace mobile/ios/SpineTest.xcworkspace -scheme SpineTest -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$archive" \
  -derivedDataPath "$work/DerivedData" ENTRY_FILE=index.ts \
  MARKETING_VERSION="$version" CURRENT_PROJECT_VERSION="$build" archive
cat > "$work/ExportOptions.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>method</key><string>app-store-connect</string><key>destination</key><string>export</string><key>signingStyle</key><string>manual</string><key>teamID</key><string>7CLS8FT3WS</string><key>provisioningProfiles</key><dict><key>org.spinetest</key><string>$profile_name</string></dict><key>testFlightInternalTestingOnly</key><false/><key>manageAppVersionAndBuildNumber</key><false/><key>uploadSymbols</key><true/><key>compileBitcode</key><false/></dict></plist>
EOF
xcodebuild -exportArchive -archivePath "$archive" -exportPath "$out/export" -exportOptionsPlist "$work/ExportOptions.plist"
exported=$(find "$out/export" -maxdepth 1 -name '*.ipa' -print -quit)
[[ -n "$exported" ]] || { echo "Xcode export produced no IPA" >&2; exit 1; }
ipa="$out/SpineTest.ipa"
cp "$exported" "$ipa"
python3 scripts/testflight/verify-ipa.py "$ipa" "$manifest" "$out/verification.json"
python3 - "$ipa" "$manifest" "$out/artifact.json" "$version" "$build" "$sha" <<'PY'
import hashlib,json,os,sys
ipa,manifest,out,version,build,sha=sys.argv[1:]
doc={'ipa_path':ipa,'sha256':hashlib.sha256(open(ipa,'rb').read()).hexdigest(),'version':version,'build_number':build,'sha':sha}
with open(out,'w') as f: json.dump(doc,f,indent=2); f.write('\n')
print(json.dumps(doc))
PY
