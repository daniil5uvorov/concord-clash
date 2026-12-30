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
const match = Function(js.split('return view.extend')[0] + '\nreturn bestBuild')();
const list = [
 'aarch64 ss,vless upx 123 000 https://example.com/arm',
 'x86_64 vless upx 100 000 https://example.com/x86',
 'aarch64 vless raw 300 000 https://example.com/raw',
 'aarch64 ssh,ss,vless upx 151 000 https://example.com/full'
].join('\n');
assert.equal(match(list,'aarch64',['vless'],'upx').bytes,123);
assert.equal(match(list,'aarch64',['ssh','ss'],'upx').bytes,151);
assert.equal(match(list,'aarch64',['vless'],'raw').bytes,300);
assert.equal(match(list,'x86_64',['ssh'],'raw'),null);
