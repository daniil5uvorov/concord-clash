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
const {coreChoice}=Function(js.split('return view.extend')[0]+'\nreturn {coreChoice}')();
const list = fs.readFileSync('luci-app-concord-clash/rootfs/opt/concord-clash/catalog','utf8');
for (const arch of ['aarch64','x86_64','armv7','i686']) {
    const both = ['aarch64','x86_64'].includes(arch);
    for (const id of ['popular','extended','full']) {
        const choose = (free, override) => coreChoice(list, arch, id, free, override);
        const large = choose(100000);
        assert.equal(large.packing, both ? 'raw' : 'upx');
        assert.equal(large.canSwitch, both);
        assert.equal(large.missing, 0);
        const packed = choose(100000, 'upx');
        assert.equal(packed.packing, 'upx');
        const minimum = 1024 + Math.ceil(packed.bytes/1024);
        assert.equal(choose(minimum).missing, 0);
        assert.equal(choose(minimum-1).missing, 1);
        assert.equal(choose(0).packing, 'upx');
        assert.equal(choose(minimum).packing, 'upx');
        if (both) {
            const threshold = 1024 + Math.ceil(large.bytes/1024);
            assert.equal(choose(threshold).packing, 'raw');
            assert.equal(choose(threshold-1).packing, 'upx');
            assert.equal(choose(minimum,'raw').packing, 'raw');
            assert.equal(choose(minimum,'raw').missing, threshold-minimum);
            assert.ok(packed.bytes < large.bytes);
        }
    }
}
assert.equal(coreChoice(list,'unsupported','full',999999),null);
assert.equal(coreChoice('', 'aarch64', 'popular', 50000),null);
assert.doesNotMatch(js,/builder\.tmp/);
assert.match(js,/VLESS · REALITY · XHTTP/);
