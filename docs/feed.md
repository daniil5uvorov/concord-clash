# Install from the Concord Clash package feed

This is a third-party feed. It adds a trusted signing key to the router. That key is trusted system-wide, including for packages outside Concord Clash. Only enable the feed if you trust the publisher. The feed currently serves one universal package, `luci-app-concord-clash`. It includes MetaCubeXD and downloads the selected core during setup.

For a single command that sets up the feed and installs the app, see [Quick install](../README.md#quick-install-over-ssh).

## OpenWrt 24.10 (opkg)

1. Open **System → Software** in LuCI.
2. Paste the following URL in **Download and install package** and confirm installation. The small `concord-clash-feed` package contains only the repository address and public key.

   ```text
   https://raw.githubusercontent.com/daniil5uvorov/concord-clash/feed/concord-clash-feed.ipk
   ```

3. Click **Update lists**, search for `luci-app-concord-clash` under **Available**, then click **Install**.

You can also [download the feed IPK](https://raw.githubusercontent.com/daniil5uvorov/concord-clash/feed/concord-clash-feed.ipk), verify it and choose **Upload Package**. The first IPK establishes trust. Its SHA-256 is `2dff8f956a0aca05b704e90fbe4be112ff977079ff6fc84e018223410ac42d1e`. The opkg key ID is `b3d5cbd109383d7e`.

## OpenWrt 25.12 (apk)

Stock LuCI cannot install a package signed by an unknown key. Connect to the router over SSH as root once and paste the block below. It checks the public key's SHA-256 before adding it. It leaves the official feeds and signature verification enabled.

```sh
(
  set -e
  base=https://raw.githubusercontent.com/daniil5uvorov/concord-clash/feed
  key=$(mktemp)
  trap 'rm -f "$key"' EXIT
  wget -O "$key" "$base/apk.pem"
  echo "70a80c12fcb2222682c99003f467ee82713408d53f4854a6724bf490fedc7117  $key" | sha256sum -c -
  cp "$key" /etc/apk/keys/concord-clash.pem
  echo "$base/apk/packages.adb" > /etc/apk/repositories.d/concord-clash.list
  apk update
)
```

In LuCI, open **System → Software**, search for `luci-app-concord-clash` under **Available** and click **Install**.

## First run and updates

Refresh LuCI, then open **Services → Concord Clash**. Choose a core and [configure a subscription or YAML profile](../README.md#first-setup). The wizard detects the firmware architecture. Unsupported platforms can install the UI but cannot run the core. Check [compatibility](../README.md#compatibility-and-storage) first.

For future application versions, refresh **Update lists** and check **Updates** for this package. The app pins a verified core catalog. Installing a new app version does not replace an existing core by itself.

## Remove the feed

Removing the feed stops updates from this source. It leaves the installed app and its configuration in place.

- **24.10** — remove `concord-clash-feed` in LuCI and update the package lists. If you used the quick installer instead, run `rm -f /etc/opkg/concord-clash.conf /etc/opkg/keys/b3d5cbd109383d7e` and then `opkg update`.
- **25.12** — remove only the two files added above and refresh the index.

```sh
rm -f /etc/apk/repositories.d/concord-clash.list /etc/apk/keys/concord-clash.pem
apk update
```

## Verification

The public feed was tested with OpenWrt 24.10.8 x86-64 and 25.12.7 ARM64 in QEMU. The LuCI package manager backend listed and installed the app by name on both machines. The opkg test also installed the feed IPK directly by URL. The apk test used the key setup above. No physical router was used.
