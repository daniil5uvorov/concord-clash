const assert = require('node:assert/strict');
const fs = require('node:fs');
const js = fs.readFileSync('luci-app-concord-clash/rootfs/www/luci-static/resources/view/concord-clash/config.js','utf8');
const { dashboard, subscription } = Function(js.split('return view.extend')[0] + '\nreturn {dashboard, subscription}')();
const link = new URL(dashboard('192.168.1.1','secretABC'));
assert.equal(link.pathname, '/ui/');
assert.equal(link.search, '');
assert.ok(link.hash.includes('secret=secretABC'));
assert.throws(() => subscription('http://insecure.local'));
assert.throws(() => subscription('https://x.net\nexternal-ui: /'));
assert.ok(subscription('https://x.net/a?x=1&b=2').includes('https://x.net/a?x=1&b=2'));
assert.match(subscription('https://x.net/proxies'),/^    proxy: DIRECT$/m);
const {releaseBuild}=Function(js.split('return view.extend')[0]+'\nreturn {releaseBuild}')();
const list = [
 'aarch64 anytls,vless upx 123 000 https://github.com/x/y/releases/download/v1/concord-aarch64-popular-upx',
 'aarch64 anytls,vless raw 300 000 https://github.com/x/y/releases/download/v1/concord-aarch64-popular-raw',
 'x86_64 anytls,vless upx 99 000 https://github.com/x/y/releases/download/v1/concord-x86_64-popular-upx',
 'aarch64 anytls,ss,vless upx 155 000 https://github.com/x/y/releases/download/v1/concord-aarch64-extended-upx'
].join('\n');
assert.equal(releaseBuild(list,'aarch64','popular').bytes,123);
assert.equal(releaseBuild(list,'aarch64','extended').bytes,155);
assert.equal(releaseBuild(list,'aarch64','full'),null);
assert.equal(releaseBuild(list,'x86_64','popular').bytes,99);
assert.doesNotMatch(js,/builder\.tmp|type:'checkbox'/);
assert.match(js,/VLESS · REALITY · XHTTP/);
