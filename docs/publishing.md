# Publishing application and core updates

The [core repository](https://github.com/daniil5uvorov/concord-openwrt) checks upstream every three hours and publishes the OpenWrt core matrix separately. The [catalog workflow](../.github/workflows/catalog.yml) checks the latest stable OpenWrt core release hourly. It verifies the complete matrix, sizes, digests and URLs against GitHub release metadata before updating the catalog and creating the next patch tag. It dispatches the build workflow for this tag explicitly.

After a successful versioned build, [the feed workflow](../.github/workflows/feed.yml) checks for a newer stable app release. A six-hour schedule covers missed events. The signing job runs from main using the protected `feed-signing` environment and its two secrets, `OPKG_SIGNING_KEY` and `APK_SIGNING_KEY`. It only accepts release tags from the main branch history and releases published by the build bot. Manually triggering it on an already published version checks signing without replacing files. Keep private keys outside git and back them up securely.

An incompatible upstream release or failed build requires investigation. Retry transient failures in Actions. If a dispatch failed after creating a tag, run the build workflow on that tag with publishing enabled.

## What LuCI consumes

The universal IPK and APK contain the same pinned core catalog. The optional VPS installer uses its raw x86-64 or ARM64 entry for the selected bundle. Router updates leave existing VPS services unchanged. The feed job also extracts the catalog from the verified universal IPK to create `opkg/updates`. Its first line contains the format ID `concord-clash-updates-v1`, the full app version including its revision and the universal IPK SHA-256. The remaining lines contain the complete release catalog. The job signs that exact file with usign and verifies `opkg/updates.sig` before publishing. Both router package managers use this manifest.

The APK job signs the universal APK and builds a signed `apk/packages.adb`. The app uses its own public keys under `/opt/concord-clash/keys/`. It verifies both APK signatures or compares the IPK against the signed digest. Keep these public keys aligned with the feed. A key rotation needs a transition release trusted by installed clients. Never commit signing keys.

The `feed` branch publishes both indexes, the manifest and signatures together. Cached URLs can refresh separately. If files do not match, clients refuse the update. Never work around this by disabling verification.

## Release checks

1. Run the [local checks and VM scenarios](verification.md). Confirm the application tag and embedded core release are correct.
2. Confirm the [app build](../.github/workflows/build.yml) published 16 IPKs, 16 APKs, checksums, both source archives, NOTICE and the component licenses. Public release APKs are unsigned. The signed universal APK is on the feed.
3. Wait for signing to finish. Check `opkg/updates`, `opkg/updates.sig`, `opkg/Packages.sig`, `apk/packages.adb` and both referenced packages at the same feed commit.
4. Test **Check for updates**, **Update app**, **Update core** and **Update all** on disposable guests as applicable. Compare the running PID and saved profile before and after an app-only update.

## Manual recovery

Publish only verified app releases from a trusted host. The feed key ID and public key hash in [the installation guide](feed.md) must stay stable across releases.

1. Download a single release into a clean directory, including its `SHA256SUMS`, universal IPK and universal APK. Verify the release and confirm the tag before signing.
2. On a trusted Linux build host with Python 3, OpenWrt usign and the full apk-tools 3 suite, stage the feed and verify both signatures. The key directory contains `opkg.key` and `opkg.pub` for usign, plus `apk.key` and `apk.pem` for apk-tools. The latter pair uses prime256v1. Use a disposable build environment with root file ownership for the APK bootstrap.

```sh
set -eu
keys="$HOME/.config/concord-clash/keys"
stage=$(mktemp -d)
python3 packaging/feed.py dist "$stage" "$keys"
sh packaging/feed-apk.sh "$stage" "$keys/apk.key"
```

3. In a separate checkout of the `feed` branch, compare both public keys with their staged copies. Keep the existing bootstrap packages and old versioned files so cached indexes remain usable. Copy only new packages and indexes. Inspect the diff before pushing. If the bootstrap needs to change, update its version and the published digest separately.

```sh
git worktree add --detach "$stage/public" origin/feed
cd "$stage/public"
cmp ../opkg.pub opkg.pub
cmp ../apk.pem apk.pem
usign -V -p opkg.pub -m ../opkg/updates -x ../opkg/updates.sig
cp ../opkg/* opkg/
cp ../apk/* apk/
sha256sum concord-clash-feed.* apk.pem opkg.pub concord-clash.list opkg/* apk/* >SHA256SUMS
git add SHA256SUMS apk opkg
git diff --cached --stat
```

4. Verify the feed on disposable routers and commit the reviewed changes to the feed branch. Push with `git push origin HEAD:feed`. Repeat the refresh and installation tests against the public URLs on both supported OpenWrt versions. Do not publish private keys or disable signature verification on clients.
