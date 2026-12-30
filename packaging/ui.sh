#!/bin/sh
set -eu
rev=a05df2b11beff9aaf242ee3edb1f73ecc3c9e0d0
src=6691dd6aedb5b1afb7b881308538a5be623c70d2
mkdir -p .work
if [ ! -d .work/ui/.git ]; then
    git init -q .work/ui
    git -C .work/ui fetch --depth 1 https://github.com/MetaCubeX/metacubexd.git "$rev"
fi
mkdir -p .work/static/ui
git -C .work/ui archive "$rev" | tar -xf - -C .work/static/ui
rm -f .work/static/ui/CNAME .work/static/ui/.nojekyll .work/static/ui/200.html .work/static/ui/404.html
curl -fsSL "https://raw.githubusercontent.com/MetaCubeX/metacubexd/$src/LICENSE" -o .work/static/ui/LICENSE
tar=${TAR:-tar}
"$tar" --owner=0 --group=0 --numeric-owner --sort=name --mtime=@0 -C .work/static -czf luci-app-concord-clash/rootfs/opt/concord-clash/ui.tar.gz ui
