#!/bin/sh
set -eu
rev=a05df2b11beff9aaf242ee3edb1f73ecc3c9e0d0
src=6691dd6aedb5b1afb7b881308538a5be623c70d2
mkdir -p .work
if [ ! -d .work/ui/.git ]; then
    git init -q .work/ui
fi
if ! git -C .work/ui cat-file -e "$rev^{commit}" 2>/dev/null; then
    git -C .work/ui fetch --depth 1 https://github.com/MetaCubeX/metacubexd.git "$rev"
fi
stage=$(mktemp -d .work/ui-build.XXXXXX)
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/ui"
git -C .work/ui archive "$rev" | tar -xf - -C "$stage"/ui
rm -f "$stage"/ui/CNAME "$stage"/ui/.nojekyll "$stage"/ui/200.html "$stage"/ui/404.html
curl -fsSL "https://raw.githubusercontent.com/MetaCubeX/metacubexd/$src/LICENSE" -o "$stage"/ui/LICENSE
tar=${TAR:-tar}
"$tar" --owner=0 --group=0 --numeric-owner --sort=name --mtime=@0 -C "$stage" -czf "$stage/ui.tar.gz" ui
mv "$stage/ui.tar.gz" luci-app-concord-clash/rootfs/opt/concord-clash/ui.tar.gz
