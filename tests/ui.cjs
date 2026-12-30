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

const CCYaml = Function(fs.readFileSync('luci-app-concord-clash/rootfs/www/luci-static/resources/view/concord-clash/yaml.js','utf8')+';return CCYaml')();
const {profileModel, listLines} = Function('CCYaml',js.split('return view.extend')[0]+';return {profileModel,listLines}')(CCYaml);
const original = subscription('https://x.net/proxies?token=ABC');
const m = profileModel(original);
assert.equal(m.fallback,'Proxy');
assert.deepEqual(listLines('domain','Example.ORG\n+.example.org\n=one.example.org\nпример.рф'),['+.example.org','one.example.org','+.xn--e1afmkfd.xn--p1ai']);
assert.throws(()=>listLines('domain','example.org/path'));
assert.throws(()=>listLines('domain','x\nMATCH,DIRECT'));
assert.throws(()=>listLines('ipcidr','999.0.0.1/32'));
assert.deepEqual(listLines('ipcidr','1.2.3.4\n10.0.0.0/8'),['1.2.3.4/32','10.0.0.0/8']);
m.lists.push({name:'home',kind:'domain',text:'example.org',target:'DIRECT',enabled:true},
 {name:'other',kind:'ipcidr',text:'1.2.3.4',target:'Proxy',enabled:true});
m.fallback='REJECT';
m.settings.level='warning';
m.settings.sniff=false;
m.settings.interval=7200;
m.settings.quic=true;
m.settings.iface='br-lan';
let saved=m.serialize();
assert.match(saved,/^# Concord Clash subscription/m);
const again=profileModel(saved,m.files);
assert.equal(again.settings.iface,'br-lan');
assert.equal(again.settings.interval,7200);
assert.equal(again.settings.quic,true);
assert.equal(again.settings.level,'warning');
assert.equal(again.settings.sniff,false);
assert.equal(again.lists.length,2);
assert.equal(again.url,'https://x.net/proxies?token=ABC');
assert.equal(again.fallback,'REJECT');
assert.deepEqual(CCYaml.parse(saved).rules.slice(-3),['RULE-SET,home,DIRECT','RULE-SET,other,Proxy,no-resolve','MATCH,REJECT']);
again.lists[1].enabled=false;
again.lists.shift();
again.url='https://b.net/updated';
saved=again.serialize();
assert.equal(profileModel(saved).lists[0].enabled,false);
assert.doesNotMatch(saved,/home|RULE-SET,other|token=ABC/);
assert.equal(profileModel(saved).url,'https://b.net/updated');
const manual=profileModel('# note\nproxy-groups: [{name: EU, type: select, proxies: [DIRECT]}]\nrules:\n  - DOMAIN,test.org,EU\n  - MATCH,DIRECT\n');
manual.lists.push({name:'allow',kind:'domain',target:'EU',enabled:true,text:'test.com'});
assert.deepEqual(CCYaml.parse(manual.serialize()).rules,['RULE-SET,allow,EU','DOMAIN,test.org,EU','MATCH,DIRECT']);
assert.match(manual.serialize(),/# note/);
assert.throws(()=>profileModel('rules: ['));
const imported=profileModel('rule-providers:\n  docs: {type: http, behavior: domain, url: "https://example.org/list"}\nrules:\n  - DOMAIN,first.org,DIRECT\n  - RULE-SET,docs,DIRECT\n  - MATCH,REJECT\n');
imported.lists[0].target='REJECT';
const wired=CCYaml.parse(imported.serialize());
assert.equal(wired['rule-providers'].docs.url,'https://example.org/list');
assert.deepEqual(wired.rules,['DOMAIN,first.org,DIRECT','RULE-SET,docs,REJECT','MATCH,REJECT']);
const rename=profileModel(saved,again.files);
rename.lists[0].name='local';
rename.lists[0].enabled=true;
assert.deepEqual(Object.keys(CCYaml.parse(rename.serialize())['rule-providers']),['local']);
rename.lists[0].name='bad,name';
assert.throws(()=>rename.serialize());
const routes=profileModel(original);
routes.lists.push({name:'one',kind:'domain',text:'example.net',target:'REJECT',enabled:true});
routes.lists.push({...routes.lists[0]});
assert.throws(()=>routes.serialize());
routes.lists.pop();
routes.settings.boot=false;
assert.equal(profileModel(routes.serialize()).settings.boot,false);
routes.settings.iface='bad"if';
assert.throws(()=>routes.serialize());
assert.equal(m.files.get('home.txt'),'+.example.org');
assert.equal(m.files.get('other.txt'),'1.2.3.4/32');
assert.deepEqual(CCYaml.parse(saved)['rule-providers'].other,{type:'file',behavior:'ipcidr',format:'text',path:'./lst/other.txt'});
const old=profileModel('rule-providers:\n  cc-domains: {type: inline, behavior: domain, payload: [+.2ip.ru, +.2ip.io]}\nrules:\n  - RULE-SET,cc-domains,DIRECT\n  - MATCH,REJECT\n');
assert.ok(old.migrate);
const moved=old.serialize();
assert.doesNotMatch(moved,/inline|2ip.ru/);
assert.equal(old.files.get('cc-domains.txt'),'+.2ip.ru\n+.2ip.io');
assert.equal(profileModel(moved,old.files).lists[0].target,'DIRECT');
const net=profileModel(original,new Map(),'10.0.2.15','lan');
net.settings.transport='mixed';
net.settings.fake=true;
net.settings.only=true;
net.settings.extra='203.0.114.5';
net.settings.level='silent';
net.settings.persist=true;
net.settings.hwid=true;
net.device={id:'router',model:'test',version:'25.12'};
net.lists.push({name:'custom-ipcidr',kind:'ipcidr',text:'192.0.2.0/24',target:'Proxy',enabled:true});
const mixedText=net.serialize(), mixed=CCYaml.parse(mixedText);
assert.equal(mixed.tun.enable,true);
assert.equal(mixed.tun['auto-route'],false);
assert.equal(mixed.tun.device,'cc-tun');
assert.equal(mixed['log-level'],'silent');
assert.equal(mixed.dns['enhanced-mode'],'fake-ip');
assert.equal(mixed.dns.listen,'10.0.2.15:7874');
assert.equal(mixed['proxy-providers'].subscription.header['x-hwid'][0],'router');
assert.match(mixedText,/^# cc-only: 198.18.0.1\/16,203.0.114.5\/32,192.0.2.0\/24$/m);
assert.equal(mixed['rule-providers']['custom-ipcidr'].path,'./lst/custom-ipcidr.txt');
const back=profileModel(mixedText,net.files,'10.0.2.15','mixed');
assert.ok(back.settings.hwid && back.settings.fake && back.settings.persist);
back.settings.transport='local';
assert.throws(()=>back.serialize());
back.settings.fake=false;
back.settings.hwid=false;
const plain=CCYaml.parse(back.serialize());
assert.equal(plain.dns.enable,false);
assert.equal(plain.tun.enable,false);
assert.ok(!plain['proxy-providers'].subscription.header['x-hwid']);

const langModule=Function('globalThis','localStorage','CCYaml',js.split('return view.extend')[0]+';return {locale,serviceText,subscription,profileModel}');
const localized=(lang,saved)=>langModule({document:{documentElement:{lang}}},{getItem:()=>saved},CCYaml);
assert.equal(localized('ru-RU').locale,'ru');
assert.equal(localized('fr').locale,'en');
assert.equal(localized('en','ru').locale,'ru');
const english=localized('ru','en');
assert.equal(english.serviceText('Загружаю и проверяю ядро (512 КиБ)'),'Downloading and verifying the core (512 KiB)');
assert.equal(english.serviceText('Проверяю профиль'),'Checking profile');
assert.equal(english.serviceText('User list: Проверяю профиль'),'User list: Проверяю профиль');
assert.throws(()=>english.subscription('https://%'),/HTTPS/);
assert.throws(()=>localized('en','ru').subscription('no'),/подписку/);
const customNames='proxy-groups: [{name: Москва, type: select, proxies: [DIRECT]}]\nrules: ["MATCH,Москва"]\n';
assert.equal(english.profileModel(customNames).fallback,'Москва');

// Build profiles only from bounded, typed fields returned by our VPS installer.
{
    const source=fs.readFileSync('luci-app-concord-clash/rootfs/www/luci-static/resources/view/concord-clash/server.js','utf8');
    const {serverNodes,serverProfile}=Function(source.split('window.CCServer')[0].split('(() => {')[1]+
        ';return {serverNodes,serverProfile}')();
    const id='00000000-0000-4000-8000-000000000001';
    const access={ports:[35000,12000,6123,27321,3987,19000,39111,30000,31900],
        uuid:id,vmid:id,public:'x'.repeat(43),short:'a'.repeat(16),path:'b'.repeat(24),
        fingerprint:'c'.repeat(64),extra:'invalid server YAML'};
    for (const kind of ['hysteria2','anytls','ss','tuic','mieru','trojan','snell']) access[kind]='e'.repeat(48);
    const nodes=(bundle,options)=>serverNodes(bundle,'192.0.2.1','192-0-2-1.sslip.io',{...access,...options});
    for (const [bundle,count] of [['popular',3],['extended',6],['full',9]]) {
        const ports=access.ports.slice(0,count);
        const result=nodes(bundle,{ports});
        assert.deepEqual(result.map(n=>n.port),ports);
        assert.equal(result[1].ports,'12000-12031');
        assert.equal(result[1]['hop-interval'],'10-20');
        assert.equal(result[1].sni,'192-0-2-1.sslip.io');
        assert.equal(result[1].fingerprint,access.fingerprint);
        assert.equal(result[0].network,'xhttp');
        assert.equal(result[0]['reality-opts']['public-key'],access.public);
        assert.equal(result.filter(n=>n.ports).length,1);
        assert.doesNotMatch(serverProfile(result,result[1].name),/invalid server YAML/);
        assert.throws(()=>serverProfile(result,'unknown'));
    }
    for (const ports of [[1,2345,3456],[9000,65510,7800],[4321,7890,7902],[6000,7000,6000],
        ['1111',2222,3333],[1234],null]) assert.throws(()=>nodes('popular',{ports}));
    assert.throws(()=>nodes('full',{fingerprint:'invalid'}));
}

(async function lostDeploymentResponses() {
    const source=fs.readFileSync('luci-app-concord-clash/rootfs/www/luci-static/resources/view/concord-clash/server.js','utf8');
    const deploy=Function('setTimeout',source.split('window.CCServer')[0].split('(() => {')[1]+
        ';return deployServer')(fn=>fn());
    let launches=0, reads=0;
    const action=async(name,token)=>{
        assert.equal(name,'server-deploy');
        assert.equal(token,'session');
        launches++;
        throw Error('XHR request timed out');
    };
    const call=async(name,token)=>{
        assert.equal(name,'server-result');
        assert.equal(token,'session');
        reads++;
        if(reads===1) return 'busy';
        if(reads===2) throw Error('XHR request timed out');
        return '{"received":true}';
    };
    assert.deepEqual(await deploy(action,call,'session'),{received:true});
    assert.equal(launches,1);
    assert.equal(reads,3);
    await assert.rejects(deploy(async()=>{throw Error('CC_AUTH');},async()=>{throw Error('CC_EXPIRED');},'expired'),/CC_AUTH/);
})().catch(err=>{console.error(err);process.exitCode=1;});
