const assert = require('node:assert/strict');
const fs = require('node:fs');
const js = fs.readFileSync('luci-app-concord-clash/rootfs/www/luci-static/resources/view/concord-clash/app.js','utf8');
const { dashboard, subscription } = Function(js.split('export default function createApp')[0] + '\nreturn {dashboard, subscription}')();
const link = new URL(dashboard('192.168.1.1','secretABC'));
assert.equal(link.pathname, '/ui/');
assert.equal(link.search, '');
assert.ok(link.hash.includes('secret=secretABC'));
assert.throws(() => subscription('http://insecure.local'));
assert.throws(() => subscription('https://x.net\nexternal-ui: /'));
assert.ok(subscription('https://x.net/a?x=1&b=2').includes('https://x.net/a?x=1&b=2'));
assert.match(subscription('https://x.net/proxies'),/^    proxy: DIRECT$/m);
const {coreChoice}=Function(js.split('export default function createApp')[0]+'\nreturn {coreChoice}')();
const list = fs.readFileSync('luci-app-concord-clash/rootfs/opt/concord-clash/catalog','utf8');
{
    const flash=3500, tmp={reclaim:12500,ram:35000};
    assert.equal(coreChoice(list,'x86_64','popular',flash,null,tmp).staged,true);
    assert.equal(coreChoice(list,'x86_64','popular',flash,null,tmp).packing,'upx');
    assert.equal(coreChoice(list,'x86_64','popular',flash,null,tmp).missing,0);
    assert(coreChoice(list,'x86_64','popular',flash,null,{...tmp,ram:5000}).missing>0);
    assert(coreChoice(list,'x86_64','full',flash,'raw',tmp).missing>0);
}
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
const {profileModel, listLines} = Function('CCYaml',js.split('export default function createApp')[0]+';return {profileModel,listLines}')(CCYaml);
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
const reordered=CCYaml.parse(saved);
reordered.rules.unshift('DOMAIN,exception.org,DIRECT');
const edited=profileModel(CCYaml.stringify(reordered),m.files);
edited.settings.level='debug';
assert.deepEqual(CCYaml.parse(edited.serialize()).rules,reordered.rules);
edited.lists[0].target='REJECT';
assert.deepEqual(CCYaml.parse(edited.serialize()).rules,
    reordered.rules.map(r=>r==='RULE-SET,home,DIRECT'?'RULE-SET,home,REJECT':r));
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

const langModule=Function('globalThis','localStorage','CCYaml',js.split('export default function createApp')[0]+';return {locale,serviceText,subscription,profileModel}');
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
    const {serverNodes}=Function(source.split('window.CCServer')[0].split('(() => {')[1]+
        ';return {serverNodes}')();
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
        assert.doesNotMatch(JSON.stringify(result),/invalid server YAML/);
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

{
    const code=fs.readFileSync('luci-app-concord-clash/rootfs/www/luci-static/resources/view/concord-clash/routes.js','utf8');
    const api={};
    Function('window','CCYaml',code)(api,CCYaml);
    const routes=api.CCRoutes;
    (async()=>{
        // Concord lists inline nodes in /proxies, outside /providers/proxies.
        const yaml=CCYaml.stringify({'proxy-providers':{
            East:{type:'inline',override:{'additional-prefix':'Lab '},payload:[
                {name:'A',server:'192.0.2.1',type:'vless',password:'hidden'},
                {name:'B',server:'192.0.2.2',type:'vless'},
                {name:'Dropped',server:'192.0.2.3',type:'ssh'}]},
            West:{type:'inline',payload:[{name:'Backup',server:'192.0.2.1',type:'vless'}]},
            'cc-hop-1':{type:'inline',payload:[{name:'Copy',server:'192.0.2.4'}]}}
        });
        let reads=0;
        const actual=await api.CCProviderHosts(yaml,{default:{proxies:[]}},()=>assert.fail(),async()=>{
            reads++;
            return {'Lab A':{type:'Vless','provider-name':'East'},'Lab B':{type:'Vless','provider-name':'East'},
                Backup:{type:'Vless','provider-name':'West'},Copy:{type:'Vless','provider-name':'cc-hop-1'}};
        });
        const current=routes(yaml,undefined,actual);
        assert.deepEqual(current.entries,['East · Lab A','East · Lab B','West · Backup']);
        assert.deepEqual(current.exits('East · Lab A'),['East · Lab B']);
        assert.equal(reads,1);
        assert(!JSON.stringify(actual).includes('hidden'));
        const built=current.bridge('West · Backup','East · Lab B');
        const parsed=CCYaml.parse(built.text);
        assert.equal(parsed['proxy-providers']['cc-hop-2'].override['dialer-proxy'],'cc-via-1');
        assert.equal(parsed['proxy-providers']['cc-hop-2'].type,'inline');
        assert.equal((built.text.match(/password: hidden/g)||[]).length,1);
        assert.equal(parsed['proxy-providers']['cc-hop-2'].payload,parsed['proxy-providers'].East.payload);
        const changed=CCYaml.parse(built.text.replace('192.0.2.2','192.0.2.9'));
        assert.equal(changed['proxy-providers']['cc-hop-2'].payload[1].server,'192.0.2.9');
        const reopened=routes(built.text,undefined,actual);
        assert(reopened.active.has(built.target));
        assert(!reopened.exits(built.target).length);
        assert(!CCYaml.parse(reopened.removeBridge(built.target).text)['proxy-providers']['cc-hop-2']);
    })().catch(err=>{console.error(err);process.exitCode=1;});
    (async()=>{
        const source=CCYaml.stringify({'proxy-providers':{
            one:{type:'http',path:'./providers/cc-one.yaml',override:{'additional-prefix':'Main '}},
            two:{type:'inline',payload:[{name:'Backup',server:'192-0-2-1.sslip.io'}]},
            broken:{type:'file',path:'../../etc/passwd'},
            'cc-hop-1':{type:'file',path:'./providers/cc-one.yaml'}
        }});
        const feeds={one:{proxies:[{name:'Main A'},{name:'Main B'},{name:'Main C'}]},
            two:{proxies:[{name:'Backup'}]},broken:{proxies:[{name:'C'}]},'cc-hop-1':{proxies:[{name:'D'}]}};
        const paths=[];
        await api.CCProviderHosts(source,feeds,async path=>{
            paths.push(path);
            return 'proxies:\n  - {name: B, server: Example.ORG., password: secret}\n  - name: A\n    server: 192.0.2.1\n';
        });
        assert.deepEqual(paths,['providers/cc-one.yaml']);
        assert.deepEqual(feeds.one.proxies.map(n=>n.server),['192.0.2.1','example.org',undefined]);
        assert.equal(feeds.two.proxies[0].server,'192-0-2-1.sslip.io');
        assert(!JSON.stringify(feeds).includes('secret'));
        assert.deepEqual(routes(source,undefined,feeds).exits('one · Main A'),['one · Main B','two · Backup']);
    })().catch(err=>{console.error(err);process.exitCode=1;});
    const node=(host,type)=>({name:'VPS-'+type,server:host,port:3456,type,password:'testing'});
    const de=[node('192.0.2.1','anytls'),node('192.0.2.1','hysteria2')];
    const ru=[node('192.0.2.2','anytls')];
    const germany=routes('').add('Germany',de,0);
    const both=routes(germany.text).add('Москва',ru,0);
    const inventory=routes(both.text);
    assert.equal(inventory.servers.length,2);
    assert.equal(inventory.direct.length,3);
    const bridge=inventory.bridge(both.target,germany.target);
    const content=CCYaml.parse(bridge.text);
    const chain=content.proxies.find(p=>p.name===bridge.target);
    assert.equal(chain['dialer-proxy'],both.target);
    assert.equal(chain.server,de[0].server);
    assert.equal(content.proxies[0]['dialer-proxy'],undefined);
    assert.deepEqual(content['proxy-groups'][0].proxies,[germany.target,'Germany · hysteria2',both.target,bridge.target]);
    assert.deepEqual(content.rules,['MATCH,Proxy']);
    assert.throws(()=>routes(bridge.text).bridge(both.target,germany.target));
    assert.throws(()=>routes(bridge.text).bridge(bridge.target,germany.target));
    assert.throws(()=>routes(both.text).bridge(germany.target,'Germany · hysteria2'));
    assert.throws(()=>routes(both.text).add('Germany',ru,0));
    assert.throws(()=>routes(both.text).add('other',de,0));
    assert.throws(()=>routes(bridge.text).removeServer('Москва'));
    const three=routes(bridge.text).add('Finland',[node('192.0.2.3','anytls')],0);
    const all=[both.target,germany.target,three.target];
    let mesh=three.text;
    for (const a of all) for (const b of all) {
        if (a===b || (a===both.target && b===germany.target)) continue;
        mesh=routes(mesh).bridge(a,b).text;
    }
    assert.equal(routes(mesh).bridges.length,6);
    assert.deepEqual(routes(mesh).exits(bridge.target),[three.target]);
    const long=routes(mesh).bridge(bridge.target,three.target);
    const path=CCYaml.parse(long.text).proxies;
    assert.equal(path.find(n=>n.name===long.target)['dialer-proxy'],bridge.target);
    assert.equal(path.find(n=>n.name===three.target)['dialer-proxy'],undefined);
    assert.deepEqual(routes(long.text).exits(long.target),[]);
    assert.throws(()=>routes(long.text).bridge(long.target,both.target));
    assert.throws(()=>routes(long.text).removeBridge(bridge.target));
    assert.throws(()=>routes(long.text).removeServer('Finland'));
    assert.equal(routes(routes(long.text).removeBridge(long.target).text).bridges.length,6);
    assert.equal(routes(profileModel(long.text).serialize()).bridges.length,7);
    const changed=routes(long.text).add('Finland',[{...node('192.0.2.3','anytls'),port:8888}],0);
    assert.equal(CCYaml.parse(changed.text).proxies.find(n=>n.name===long.target).port,8888);
    const cyclic=long.text.replace(JSON.stringify({entry:bridge.target,exit:three.target,name:long.target}),
        JSON.stringify({entry:long.target,exit:three.target,name:long.target})).replace('dialer-proxy: '+bridge.target,'dialer-proxy: '+long.target);
    assert.throws(()=>routes(cyclic));
    const direct=routes(bridge.text).removeBridge(bridge.target);
    assert.equal(routes(direct.text).removeServer('Москва').text.includes('192.0.2.2'),false);
    const renewed=routes(bridge.text).add('Germany',de.map(n=>({...n,port:n.port+1})),0);
    const fresh=CCYaml.parse(renewed.text).proxies;
    assert.equal(fresh.length,4);
    assert.equal(fresh[3].port,de[0].port+1);
    assert.equal(fresh[3]['dialer-proxy'],both.target);
    assert.equal(routes(bridge.text).use(bridge.target).target,bridge.target);
    const withRule=bridge.text.replace('MATCH,Proxy','MATCH,'+bridge.target);
    assert.throws(()=>routes(withRule).removeBridge(bridge.target));
    const sub=routes('# cc-autostart: off\n'+original).add('DE',de,1);
    const form=profileModel(sub.text);
    assert.equal(form.url,'https://x.net/proxies?token=ABC');
    assert.equal(form.settings.boot,false);
    assert.deepEqual(CCYaml.parse(sub.text)['proxy-groups'][0],CCYaml.parse(original)['proxy-groups'][0]);
    assert.equal(form.fallback,'Proxy');
    const chosen=routes(sub.text).use(sub.target);
    assert(routes(chosen.text).choices.includes('Proxy'));
    assert(form.targets.includes(sub.target));
    assert.equal(routes(form.serialize()).servers[0].label,'DE');
    const legacy='# Concord Clash server\n'+CCYaml.stringify({proxies:de,'proxy-groups':[{name:'Proxy',type:'select',proxies:de.map(n=>n.name)}],rules:['MATCH,Proxy']});
    const migrated=routes(legacy).add('Москва',ru,0);
    assert.equal(routes(migrated.text).servers.length,2);
    assert.equal(CCYaml.parse(migrated.text).proxies[0].name,'VPS-anytls');
    // Provider names are scoped, escaped and selected exactly, even after a refresh.
    const live={subscription:{proxies:[{name:'Entry [A].*',type:'Socks5',server:'192.0.2.3'},{name:'Exit, B/🇩🇪',type:'Socks5',server:'192.0.2.4'}]},
        second:{proxies:[{name:'Entry [A].*',type:'Socks5',server:'192.0.2.5'}]}};
    const subProfile=subscription('https://x.net/proxies?token=ABC');
    const connected=routes(subProfile).add('Germany',de,0);
    const withSub=(text,feeds=live)=>routes(text,undefined,feeds);
    const mixed=withSub(connected.text);
    assert.equal(mixed.members.length,2);
    const [entry,exit]=mixed.members.map(n=>n.name);
    const same={subscription:{proxies:[{name:'VLESS xHTTP h2',server:'EXAMPLE.org.',port:123},
        {name:'Hysteria2',server:'example.org',port:987}]}};
    const single=withSub(subProfile,same);
    assert.deepEqual(single.entries,[]);
    const [vl,hy]=single.members.map(n=>n.name);
    assert.throws(()=>single.bridge(vl,hy));
    const twoHosts=withSub(connected.text,same);
    assert(!twoHosts.exits(vl).includes(hy));
    assert(twoHosts.exits(vl).includes(connected.target));
    const via=twoHosts.bridge(vl,connected.target);
    assert(!withSub(via.text,same).exits(via.target).includes(hy));
    const alias={subscription:{proxies:[{name:'first',server:de[0].server},{name:'unknown'}]}};
    assert.deepEqual(withSub(connected.text,alias).entries,[]);
    assert(!withSub(connected.text,alias).exits(connected.target).length);
    const v6=withSub(subProfile,{subscription:{proxies:[
        {name:'x',server:'[2001:DB8::1]:443'},{name:'y',server:'2001:db8:0:0::1'}]}});
    assert.deepEqual(v6.entries,[]);
    const compare=(a,b)=>withSub(subProfile,{subscription:{proxies:[
        {name:'A',server:a,port:123},{name:'B',server:b,port:321}]}}).entries.length;
    assert.equal(compare('192.0.2.1:123','192.0.2.1:321'),0);
    assert.equal(compare('Example.org.:123','EXAMPLE.ORG'),0);
    assert.equal(compare('192.0.2.1','192-0-2-1.sslip.io:321'),2);
    assert.equal(compare('192-0-2-1.sslip.io','192.0.2.1.sslip.io'),2);
    assert.equal(compare('2001:db8::1','2001:db8::2'),2);
    assert.equal(compare('127.1','127.0.0.1'),2);
    const intoVps=mixed.bridge(entry,connected.target);
    const fromVps=withSub(intoVps.text).bridge(connected.target,exit);
    const between=withSub(fromVps.text).bridge(entry,exit);
    const conf=CCYaml.parse(between.text);
    const find=name=>conf['proxy-groups'].find(g=>g.name===name);
    const dial=find(conf.proxies.find(p=>p.name===intoVps.target)['dialer-proxy']);
    assert.equal(dial['empty-fallback'],'REJECT');
    assert.deepEqual(dial.use,['subscription']);
    assert.equal(new RegExp(dial.filter).test('Entry [A].*'),true);
    assert.equal(new RegExp(dial.filter).test('Entry Axx'),false);
    assert.equal(find(between.target)['empty-fallback'],'REJECT');
    const mirror=conf['proxy-providers'][find(between.target).use[0]];
    assert.equal(mirror.type,'file');
    assert.equal(mirror.path,conf['proxy-providers'].subscription.path);
    assert.equal(mirror.override['dialer-proxy'],find(conf.proxies.find(p=>p.name===intoVps.target)['dialer-proxy']).name);
    assert.equal(between.text.split('token=ABC').length,2);
    assert(!between.target.includes(','));
    assert(profileModel(between.text).targets.includes(between.target));
    assert.equal(withSub(between.text).use(between.target).target,between.target);
    assert.throws(()=>withSub(between.text).bridge(between.target,entry));
    assert.throws(()=>withSub(between.text,{}).bridge(entry,connected.target));
    const more={...live,subscription:{proxies:[...live.subscription.proxies,{name:'Another',server:'192.0.2.6'}]}};
    const extended=withSub(between.text,more);
    const parallel=extended.bridge(entry,extended.members[2].name);
    const split=CCYaml.parse(parallel.text);
    assert.deepEqual(split['proxy-groups'].find(g=>g.name===parallel.target).use,find(between.target).use);
    const cleaned=withSub(parallel.text,more).removeBridge(between.target);
    assert.equal(withSub(cleaned.text,more).bridges.length,3);
    assert(CCYaml.parse(cleaned.text)['proxy-providers'][find(between.target).use[0]]);
    const gone=withSub(between.text,{}).removeBridge(between.target);
    assert(!CCYaml.parse(gone.text)['proxy-providers'][find(between.target).use[0]]);
    const clean=withSub(withSub(gone.text).removeBridge(intoVps.target).text).removeBridge(fromVps.target);
    assert.equal(CCYaml.parse(clean.text)['proxy-groups'].length,2);
    assert.equal(withSub(clean.text).bridges.length,0);
    const second=routes(connected.text).attach('second','https://x.net/b');
    const scoped=withSub(second.text);
    assert.equal(scoped.members.length,3);
    const linked=scoped.bridge(entry,scoped.members[2].name);
    assert.equal(withSub(linked.text).bridges.length,1);
    const merged=withSub(linked.text,{...live,second:live.subscription});
    assert(merged.conflicts.has(linked.target));
    assert(!merged.entries.includes(linked.target));
    assert.throws(()=>merged.use(linked.target));
    assert(!merged.removeBridge(linked.target).text.includes(linked.target));
    assert(!merged.exits(entry).includes(scoped.members[2].name));
    const recovered=withSub(between.text,{...live,subscription:{proxies:live.subscription.proxies.map(n=>({...n,server:'192.0.2.3'}))}});
    assert(recovered.conflicts.has(between.target));
    assert(!recovered.exits(between.target).length);
    assert.throws(()=>scoped.attach('second','https://x.net/c'));
    assert.throws(()=>scoped.attach('unsafe','http://x.net/'));
    assert.equal(profileModel(second.text).url,'https://x.net/proxies?token=ABC');
    const addToVps=routes(germany.text).attach('subscription','https://x.net/b');
    assert.equal(profileModel(addToVps.text).url,'https://x.net/b');
    assert.equal(routes(addToVps.text).servers.length,1);
    assert.equal(CCYaml.parse(addToVps.text).rules[0],'MATCH,Proxy');
}
