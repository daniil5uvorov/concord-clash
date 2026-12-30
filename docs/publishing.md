# Publishing a feed update

The `feed` branch is independent of the release workflows. Publish only verified app releases. Signing happens manually on a trusted host. Keep both signing keys outside the repository and back them up securely. The feed key ID and public key hash in [the installation guide](feed.md) must stay stable across releases.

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
cp ../opkg/* opkg/
cp ../apk/* apk/
sha256sum concord-clash-feed.* apk.pem opkg.pub concord-clash.list opkg/* apk/* >SHA256SUMS
git add SHA256SUMS apk opkg
git diff --cached --stat
```

4. Verify the feed on disposable routers and commit the reviewed changes to the feed branch. Push with `git push origin HEAD:feed`. Repeat the refresh and installation tests against the public URLs on both supported OpenWrt versions. Do not publish private keys or disable signature verification on clients.
