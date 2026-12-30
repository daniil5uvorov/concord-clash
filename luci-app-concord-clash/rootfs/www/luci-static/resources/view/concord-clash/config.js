'use strict';
'require view';
'require fs';
'require rpc';
'require ui';

const base = '/opt/concord-clash/';
const helper = '/usr/libexec/concord-clash';
const architectures = {aarch64: 'ARM64 / ARMv8', x86_64: 'x86-64', armv7: 'ARMv7', i686: 'x86 / i686'};
const categories = {
    popular: ['Popular', 'VLESS · REALITY · XHTTP, Hysteria 2, AnyTLS, Naive и WireGuard / AmneziaWG.'],
    extended: ['Extended', 'Всё из Popular плюс Shadowsocks, TUIC, OpenVPN, Mieru и MASQUE.'],
    full: ['Full', 'Всё из Extended плюс VMess, Trojan, HTTP, SOCKS5, SSH, SSR, Hysteria, Gost Relay, Snell и ShadowQUIC.']
};

function coreChoice(text, arch, category, freeKiB, override) {
    const sizes = {};
    for (const row of text.trim().split('\n')) {
        const [target, , packing, size, , url] = row.split(' ');
        if (target !== arch || !['raw','upx'].includes(packing) || !url ||
            !url.endsWith('/concord-' + arch + '-' + category + '-' + packing)) continue;
        const bytes = Number(size);
        if (Number.isSafeInteger(bytes) && bytes > 0) sizes[packing] = bytes;
    }
    if (!sizes.raw && !sizes.upx) return null;
    // Keep the installed core for rollback until the new one starts.
    const required = bytes => Math.ceil(bytes / 1024) + 1024;
    const canSwitch = !!(sizes.raw && sizes.upx);
    const automatic = sizes.raw && (!sizes.upx || required(sizes.raw) <= freeKiB) ? 'raw' : 'upx';
    const packing = canSwitch && override ? override : automatic;
    const bytes = sizes[packing];
    return {packing, bytes, canSwitch, missing: Math.max(0, required(bytes) - freeKiB)};
}

function dashboard(host, secret) {
    return 'http://' + host + ':9090/ui/#/setup?' + new URLSearchParams({
        hostname: host, port: '9090', secret: secret, http: '1'
    });
}

function subscription(url) {
    if (!/^https:\/\/[^\s]+$/i.test(url) || !new URL(url).hostname)
        throw new Error('Вставьте HTTPS-ссылку на подписку Clash.');
    return [
        '# Concord Clash subscription', 'mode: rule', 'log-level: info', 'ipv6: false',
        'sniffer:', '  enable: true', '  sniff:', '    TLS:', '      ports: [443, 8443]',
        '    HTTP:', '      ports: [80, 8080]', 'proxy-providers:', '  subscription:',
        '    type: http', '    proxy: DIRECT', '    url: ' + JSON.stringify(url),
        '    path: ./providers/subscription.yaml', '    interval: 3600',
        'proxy-groups:', '  - name: Proxy', '    type: select', '    use: [subscription]',
        'rules:', '  - MATCH,Proxy', ''
    ].join('\n');
}

// The form and Ace share a draft. Keep unrelated YAML nodes and comments intact.
const quicRule = 'AND,((NETWORK,UDP),(DST-PORT,443)),REJECT';
function listLines(kind, text) {
    const lines = new Set();
    for (let [i,line] of text.split(/\r?\n/).entries()) {
        line = line.trim();
        if (!line || line.startsWith('#')) continue;
        const invalid = () => { throw new Error('Проверьте строку ' + (i+1) + ' в списке.'); };
        if (kind === 'ipcidr') {
            if (!/^\d{1,3}(\.\d{1,3}){3}(\/\d{1,2})?$/.test(line)) invalid();
            const [ip,bits='32'] = line.split('/');
            if (Number(bits)>32 || ip.split('.').some(n=> Number(n)>255 || String(Number(n))!==n)) invalid();
            lines.add(ip + '/' + Number(bits));
        } else {
            const prefix = line.startsWith('=') ? '' : line.startsWith('*.') ? '*.' : '+.';
            const host = line.replace(/^(?:=|[+*]\.)/,'').replace(/\.$/,'');
            if (!/^[\p{L}\p{M}\p{N}._-]+$/u.test(host)) invalid();
            let ascii;
            try { ascii = new URL('https://'+host).hostname; } catch (_) { invalid(); }
            if (ascii.length>253 || /^\d+(\.\d+){3}$/.test(ascii) ||
                ascii.split('.').some(s=>!s || s.length>63 || s.startsWith('-') || s.endsWith('-'))) invalid();
            lines.add(prefix + ascii);
        }
    }
    if (!lines.size) throw new Error('Добавьте хотя бы одну запись в список.');
    return [...lines];
}

function parseProfile(source) {
    const doc = CCYaml.parseDocument(source, {prettyErrors:false});
    if (doc.errors.length || !CCYaml.isMap(doc.contents))
        throw new Error('Проверьте синтаксис в редакторе YAML.');
    return doc;
}

const listName = /^(?!__proto__$|constructor$|prototype$|fakeip-whitelist-ipcidr$)[\p{L}\p{N}_-]{1,60}$/u;
function readLists(text) {
    const files=new Map();
    for (const part of text.split(/^@@list /m).slice(1)) {
        const pos=part.indexOf('\n');
        if (pos<0) throw new Error('Не удалось прочитать список');
        files.set(part.slice(0,pos),part.slice(pos+1).trimEnd());
    }
    return files;
}
function packLists(text,files) {
    let output='@@concord-lists-v1\n';
    for (const [file,body] of files) {
        if (!/^[^/\r\n]+\.txt$/.test(file) || /^@@(list |profile$)/m.test(body)) throw new Error('Проверьте файл списка.');
        output+='@@list '+file+'\n'+body.trimEnd()+'\n';
    }
    return output+'@@profile\n'+text.trim()+'\n';
}
function profileModel(source,files=new Map(),lan='127.0.0.1',transport='lan') {
    const raw = source.replace(/^# cc-(?:interface|disabled|autostart|only|sync|cache|exclude|dns|hwid): .*\n/gm,'');
    const doc = parseProfile(raw);
    const data = doc.toJS({maxAliasCount:100});
    const rules = data.rules || [];
    if (!Array.isArray(rules) || rules.some(v=>typeof v!=='string')) throw new Error('В YAML нужен список rules.');
    const providers = data['rule-providers'] || {};
    const targets = [...new Set([...(data['proxy-groups']||[]).map(g=>g.name),'DIRECT','REJECT',
        ...(data.proxies||[]).map(p=>p.name)])].filter(n=>typeof n==='string' && !/[,\r\n]/.test(n));
    const links = new Map(), disabled = new Map(JSON.parse(source.match(/^# cc-disabled: (.*)$/m)?.[1] || '[]'));
    const lists = [];
    let fallbackIndex=-1;
    rules.forEach((rule,index)=>{
        const parts = rule.split(',').map(p=>p.trim());
        if (parts[0]==='MATCH' && parts.length===2) fallbackIndex=index;
        if (parts[0]!=='RULE-SET') return;
        const key=parts[1];
        if (links.has(key) || !parts[2] || parts.length>4 || (parts[3] && parts[3]!=='no-resolve')) links.set(key,null);
        else links.set(key,{index,target:parts[2],suffix:parts[3]});
    });
    for (const [key,p] of Object.entries(providers)) {
        const link=links.get(key);
        const kind=p.behavior;
        const filename=p.type==='file' && p.format==='text' && /^\.\/lst\/([^/]+\.txt)$/.exec(p.path)?.[1];
        const inline=p.type==='inline' && Array.isArray(p.payload);
        const editable=!!(inline || filename) && ['domain','ipcidr'].includes(kind);
        const migrate=editable && inline && key.startsWith('cc-') && listName.test(key) && link!==null;
        const managed=migrate || (editable && filename===key+'.txt' && listName.test(key));
        const values=filename?(files.get(filename)||'').split(/\r?\n/):p.payload||[];
        const text=editable ? values.map(String).map(s=>kind==='domain' && s && !/^[+*.#]/.test(s) ? '='+s : s).join('\n') : '';
        const target=link?.target || disabled.get(key) || targets[0];
        lists.push({key,kind,name:key,managed,editable,filename,migrate,source:p.type,
            text,original:text,enabled:!!link,target,index:link?.index ?? -1,locked:link===null});
        if (!targets.includes(target)) targets.push(target);
    }
    lists.sort((a,b)=>(a.index<0?Infinity:a.index)-(b.index<0?Infinity:b.index));
    const originalLists=lists.map(l=>({...l}));
    const managedSub=/^# Concord Clash subscription$/m.test(raw) && data['proxy-providers']?.subscription;
    const settings={
        boot:!/^# cc-autostart: off$/m.test(source), level:data['log-level']||'info', sniff:!!data.sniffer?.enable, interval:managedSub?.interval||3600,
        iface:source.match(/^# cc-interface: (.*)$/m)?.[1] || '',quic:rules.includes(quicRule),
        delay:!!data['unified-delay'], concurrent:!!data['tcp-concurrent']
    };
    const fake=data.dns?.enable && data.dns['enhanced-mode']==='fake-ip';
    const metaLine=key=>source.split('\n').find(l=>l.startsWith('# cc-'+key+': '))?.split(': ').slice(1).join(': ')||'';
    const hdr=Object.values(data['proxy-providers']||{}).find(p=>p.header?.['x-hwid'])?.header;
    Object.assign(settings,{
        transport, mtu:data.tun?.mtu||1500, exclude:metaLine('exclude'),persist:metaLine('cache')==='disk',
        fake:!!fake, range:data.dns?.['fake-ip-range']||'198.18.0.1/16',
        dnsMode:data.dns?.['fake-ip-filter-mode']||'blacklist',
        dnsFilter:(data.dns?.['fake-ip-filter']||['+.lan','+.local','localhost','+.in-addr.arpa']).join('\n'),
        resolvers:(data.dns?.nameserver||['127.0.0.1:53']).join('\n'),
        only:!!metaLine('only'), extra:(files.get('fakeip-whitelist-ipcidr.txt')||''),
        auto:metaLine('sync')!=='off',hwid:metaLine('hwid')==='on',
        agent:hdr?.['User-Agent']?.[0]||'Concord Clash', os:hdr?.['x-device-os']?.[0]||'OpenWrt'
    });
    const initial={...settings};
    const m={lists,targets,settings,files,providers:Object.values(data['proxy-providers']||{}).some(p=>p.type==='http'),migrate:lists.some(l=>l.migrate),url:managedSub?.url || '',mode:data.mode||'rule',
        fallback:fallbackIndex<0 ? '' : rules[fallbackIndex].split(',')[1].trim(),serialize};
    return m;

    function serialize() {
        const out=parseProfile(raw);
        const nextFiles=new Map(files);
        if (!out.has('rules')) out.set('rules',out.createNode([]));
        const seq=out.get('rules');
        if (!CCYaml.isSeq(seq)) throw new Error('Для редактирования раскройте ссылку rules в YAML.');
        const priority=[], removed=new Set(), off=[], used=new Set();
        for (const {key,managed,filename} of originalLists) {
            if (managed && !lists.some(l=>l.key===key)) {
                if (filename) nextFiles.delete(filename);
                if (links.get(key)===null) throw new Error('Список участвует в нескольких правилах.');
                out.deleteIn(['rule-providers',key]);
                if (links.has(key)) removed.add(links.get(key).index);
            }
        }
        for (const l of lists) {
            if (l.locked) continue;
            const own=!l.key || l.managed;
            const key=own ? l.name.trim() : l.key;
            if (own && (!listName.test(l.name.trim()) || used.has(key) ||
                (key!==l.key && Object.hasOwn(providers,key)))) throw new Error('Имя списка должно быть уникальным. Используйте буквы, цифры, дефис или подчёркивание.');
            used.add(key);
            if (!targets.includes(l.target)) throw new Error('Выберите маршрут для списка.');
            if (own && l.key && key!==l.key && out.hasIn(['rule-providers',l.key])) out.deleteIn(['rule-providers',l.key]);
            if (own || l.filename) {
                const file=own?key+'.txt':l.filename;
                if (file!==l.filename && files.has(file)) throw new Error('Файл '+file+' уже существует.');
                if (l.filename && l.filename!==file) nextFiles.delete(l.filename);
                if (l.migrate || !l.key || l.text!==l.original || file!==l.filename) {
                    const body=l.migrate && l.text===l.original ? providers[l.key].payload.join('\n') :
                        l.filename && l.text===l.original ? files.get(l.filename) : listLines(l.kind,l.text).join('\n');
                    nextFiles.set(file,body);
                }
                if (l.migrate || !l.key || file!==l.filename) {
                    out.setIn(['rule-providers',key],out.createNode({behavior:l.kind,type:'file',format:'text',path:'./lst/'+file}));
                }
            } else if (l.text!==l.original) {
                out.setIn(['rule-providers',key,'payload'],out.createNode(listLines(l.kind,l.text)));
            }
            const suffix=(!own && l.index>=0) ? links.get(key)?.suffix : (l.kind==='ipcidr'?'no-resolve':'');
            const rule=['RULE-SET',key,l.target,...(suffix?[suffix]:[])].join(',');
            if (!l.enabled) off.push([key,l.target]);
            if (l.index>=0 && (!l.enabled || own)) removed.add(l.index);
            if (!l.enabled) continue;
            if (own || l.index<0) priority.push(rule);
            else if (links.get(key).target!==l.target) seq.set(l.index,rule);
        }
        if (!m.fallback && fallbackIndex>=0) removed.add(fallbackIndex);
        if (m.fallback) {
            const rule='MATCH,'+m.fallback;
            if (fallbackIndex<0) seq.add(rule);
            else if (rules[fallbackIndex]!==rule) seq.set(fallbackIndex,rule);
        }
        if (rules.includes(quicRule)) removed.add(rules.indexOf(quicRule));
        if (settings.quic) priority.unshift(quicRule);
        seq.items=[...priority.map(r=>out.createNode(r)),...seq.items.filter((_,i)=>!removed.has(i))];
        if (settings.level!==initial.level) out.set('log-level',settings.level);
        if (settings.sniff!==initial.sniff) out.setIn(['sniffer','enable'],settings.sniff);
        if (settings.delay!==initial.delay) out.set('unified-delay',settings.delay);
        if (settings.concurrent!==initial.concurrent) out.set('tcp-concurrent',settings.concurrent);
        if (m.mode!==(data.mode||'rule')) out.set('mode',m.mode);
        if (managedSub) {
            if (m.url!==managedSub.url) {
                subscription(m.url);
                out.setIn(['proxy-providers','subscription','url'],m.url);
            }
            if (settings.interval!==initial.interval) {
                if (!Number.isInteger(settings.interval) || settings.interval<60 || settings.interval>604800)
                    throw new Error('Интервал обновления — от 60 до 604800 секунд.');
                out.setIn(['proxy-providers','subscription','interval'],settings.interval);
            }
        }
        const s=settings;
        const lines=t=>t.split(/\r?\n/).map(v=>v.trim()).filter(v=>v && !v.startsWith('#'));
        const flags=[];
        function flag(name,value) {
            if (value) flags.push('# cc-'+name+': '+value+'\n');
        }
        if (s.transport!==initial.transport || s.mtu!==initial.mtu) {
            if (['mixed','tun'].includes(s.transport)) {
                if (!Number.isInteger(s.mtu) || s.mtu<1280 || s.mtu>9000) throw new Error('MTU должен быть от 1280 до 9000.');
                out.set('tun',out.createNode({...data.tun,enable:true,device:'cc-tun',mtu:s.mtu,
                    'auto-route':false,'auto-redirect':false,'auto-detect-interface':false}));
            } else if (data.tun?.enable) out.setIn(['tun','enable'],false);
        }
        if (s.fake && s.transport==='local') throw new Error('Для Fake-IP выберите перехват LAN или выключите Fake-IP.');
        if (s.fake) {
            if (!/^198\.(18|19)\.\d{1,3}\.\d{1,3}\/(1[5-9]|2[0-8])$/.test(s.range)) throw new Error('Выберите диапазон внутри 198.18.0.0/15 с префиксом от /15 до /28.');
            listLines('ipcidr',s.range);
            const filter=lines(s.dnsFilter);
            const ns=lines(s.resolvers);
            if (!ns.length) throw new Error('Укажите DNS-сервер.');
            if (!initial.fake || ['range','dnsMode','dnsFilter','resolvers'].some(k=>s[k]!==initial[k]) || !/^# cc-dns: fake$/m.test(source)) {
                out.set('dns',out.createNode({...data.dns,enable:true,ipv6:false,listen:lan+':7874',
                    'enhanced-mode':'fake-ip','fake-ip-range':s.range,'fake-ip-filter-mode':s.dnsMode,
                    'fake-ip-filter':filter,nameserver:ns,
                    'proxy-server-nameserver':data.dns?.['proxy-server-nameserver']||['127.0.0.1:53']}));
            }
            flag('dns','fake');
            if (s.only) {
                const ranges=new Set([s.range]);
                if (s.extra.trim()) for (const value of listLines('ipcidr',s.extra)) ranges.add(value);
                if (s.auto) {
                    for (const l of lists.filter(l=>l.kind==='ipcidr' && l.enabled && l.target!=='DIRECT' && (l.editable || !l.key))) {
                        for (const v of listLines('ipcidr',l.text)) ranges.add(v);
                    }
                }
                flag('only',[...ranges].join(','));
            }
            if (s.extra!==initial.extra) nextFiles.set('fakeip-whitelist-ipcidr.txt',s.extra.trim()?listLines('ipcidr',s.extra).join('\n'):'');
        } else if (initial.fake) {
            out.setIn(['dns','enable'],false);
            out.setIn(['dns','enhanced-mode'],'redir-host');
        }
        if (!s.auto) flag('sync','off');
        if (s.persist) flag('cache','disk');
        if (s.hwid) flag('hwid','on');
        if (s.hwid!==initial.hwid || s.os!==initial.os || s.agent!==initial.agent) {
            for (const [key,p] of Object.entries(data['proxy-providers']||{})) {
                if (p.type!=='http') continue;
                if (s.hwid && !initial.hwid && Object.keys(p.header||{}).some(k=>['x-hwid','x-device-os','x-ver-os','x-device-model','user-agent'].includes(k.toLowerCase())))
                    throw new Error('Провайдер уже содержит собственные заголовки устройства. Проверьте раздел header в YAML.');
                const path=['proxy-providers',key,'header'];
                const fields={'x-hwid':m.device?.id,'x-device-os':s.os,'x-ver-os':m.device?.version,
                    'x-device-model':m.device?.model,'User-Agent':s.agent};
                for (const [name,val] of Object.entries(fields)) {
                    if (s.hwid) {
                        if (!val || /[\r\n]/.test(val)) throw new Error('Проверьте параметры HWID.');
                        out.setIn([...path,name],out.createNode([val]));
                    } else if (initial.hwid) out.deleteIn([...path,name]);
                }
            }
        }
        if (!s.boot) flag('autostart','off');
        const devs=(s.exclude||s.iface).split(',').filter(Boolean);
        if (devs.some(v=>!(/^[a-zA-Z0-9_.-]{1,15}$/.test(v) || (s.exclude && v==='@wan'))))
            throw new Error('Некорректный интерфейс.');
        flag(s.exclude?'exclude':'interface',devs.join(','));
        flag('disabled',off.length?JSON.stringify(off):'');
        const meta=flags.join('');
        m.files=nextFiles;
        return meta + out.toString({lineWidth:0});
    }
}

async function call(...args) {
    const res = await fs.exec(helper, args);
    if (res.code !== 0) throw new Error(res.stderr || res.stdout || 'Команда не выполнена');
    return (res.stdout || '').trim();
}

const read = file => L.resolveDefault(fs.read(base + file), '');
async function readProfile() {
    try { return await fs.read(base+'profile.yaml'); }
    catch (_) { return readPages('profile-page'); }
}
async function readPages(action) {
    const decoder=new TextDecoder();
    let data='';
    for (let page=0;;page++) {
        const hex=await call(action,String(page));
        if (!hex) break;
        if (hex.length%2 || /[^0-9a-f]/i.test(hex)) throw new Error('Ошибка чтения профиля.');
        const bytes=Uint8Array.from(hex.match(/../g),h=>parseInt(h,16));
        data+=decoder.decode(bytes,{stream:true});
        if (bytes.length<16384) break;
    }
    return data+decoder.decode();
}

async function writeProfile(text) {
    // Stay below the rpcd message limit for imported domain lists.
    if (text.length<=16000) return fs.write(base+'profile.tmp',text,384);
    const write=rpc.declare({object:'file',method:'write',params:['path','data','mode','append'],reject:true});
    for (let i=0,end;i<text.length;i=end) {
        end=Math.min(text.length,i+16000);
        if (/[\uD800-\uDBFF]/.test(text[end-1])) end--;
        await write(base+'profile.tmp',text.slice(i,end),384,i>0);
    }
}
const mib = n => (n / 1048576).toFixed(1) + ' МиБ';
let editor = null;
function loadScript(src) {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
    });
}

async function initializeAceEditor(content) {
    if (!window.ace) await loadScript('/luci-static/resources/view/concord-clash/ace/ace.js');
    ace.config.set('basePath', '/luci-static/resources/view/concord-clash/ace/');
    editor = ace.edit("editor");
    editor.setTheme("ace/theme/tomorrow_night_bright");
    editor.session.setMode("ace/mode/yaml");
    editor.setValue(content);
    editor.clearSelection();
    editor.setOptions({
        fontSize: "12px",
        showPrintMargin: false,
        wrap: true
    });
}

return view.extend({
    handleSave: null,
    handleSaveApply: null,
    handleReset: null,
    load: () => Promise.all([call('status'), read('build'), read('mode'), readProfile(), read('catalog')]),
    render([raw, build, mode, profile, catalog]) {
        const info = JSON.parse(raw);
        const supported = Object.hasOwn(architectures, info.arch);
        const root = E('div', {class:'cc'});
        const main = E('div', {class:'cc-panel'});
        const feedback = E('div', {role:'status',class:'cc-status'});
        const notify = (text, error) => {
            feedback.textContent = text;
            feedback.classList.toggle('cc-error', !!error);
        };
        function button(label, fn, primary) {
            const b = E('button', {type:'button', class:'btn cbi-button ' + (primary ? 'cbi-button-action' : 'cbi-button-neutral')}, label);
            b.onclick = async () => {
                b.disabled = true;
                try { await fn(); }
                catch (e) { notify(e.message, true); }
                finally { b.disabled = false; }
            };
            return b;
        }
        const para = text => E('p', {}, document.createTextNode(text));
        const row = (...nodes) => E('div', {class:'cc-row'}, nodes);
        function show(title, ...nodes) {
            notify('');
            main.replaceChildren(E('h3', {}, title), ...nodes);
        }
        async function action(...args) {
            notify('Выполняю…');
            root.inert = true;
            try {
                if (args.length) await call('launch', ...args);
                let retries=0;
                for (;;) {
                    await new Promise(done => setTimeout(done, 1200));
                    let reply;
                    try { reply=await call('progress'); retries=0; }
                    catch (e) {
                        if (++retries>3) throw e;
                        notify('Восстанавливаю связь с LuCI…'); continue;
                    }
                    const [code,...lines]=reply.split('\n');
                    const detail = lines.join('\n');
                    if (code === 'busy') { notify(detail); continue; }
                    if (code !== '0') throw new Error(detail || 'Не удалось выполнить операцию. Проверьте журнал.');
                    if (['apply','reload'].includes(args[0]) && detail && detail !== '{"warnings":[]}') {
                        ui.showModal('Профиль применён', [E('pre', {style:'white-space:pre-wrap'}, document.createTextNode(detail)),
                            button('Продолжить', () => location.reload(), true)]);
                    } else location.reload();
                    return;
                }
            } finally { root.inert = false; }
        }
        const summary = E('div', {class:'cc-head'}, [
            E('div', {}, [E('h2', {}, 'Concord Clash'), para(info.firmware + '  ·  Свободно ' + mib(info.free * 1024))]),
            E('span', {class:info.running ? 'cc-on' : 'cc-off'}, info.running ? '●  Работает' : info.installed ? 'Остановлен' : 'Ядро не установлено')
        ]);
        const [active, installedFormat] = info.installed ? build.trim().split(' ') : [];
        const formatName = packing => packing === 'raw' ? 'Без UPX' : 'UPX';
        const installedLabel = ['raw','upx'].includes(installedFormat) ? ' · ' + formatName(installedFormat) : '';
        const kernel = info.installed ? [para('Concord · ' + (categories[active]?.[0] || 'Установлено') + installedLabel + ' · ' + mib(info.size)),
            ...(categories[active] ? [para(categories[active][1])] : [])] : [];

        function chooseCore() {
            let choice = categories[active] ? active : 'popular';
            let override = null;
            const cards = [];
            const detail = E('p', {role:'status', style:'white-space:pre-line'});
            const upx = E('input', {type:'checkbox', name:'cc-upx'});
            const automatic = button('Автовыбор', () => { override = null; select(choice); });
            const install = button('Установить ядро', () => { if (!dirty || window.confirm('Установка сбросит несохранённые изменения. Продолжить?')) return action('install', choice, override || 'auto'); }, true);
            upx.onchange = () => { override = upx.checked ? 'upx' : 'raw'; select(choice); };
            function select(id) {
                choice = id;
                let file;
                for (const [key, radio, label, size] of cards) {
                    radio.checked = key === id;
                    label.classList.toggle('cc-selected', radio.checked);
                    const candidate = coreChoice(catalog, info.arch, key, info.free, override);
                    size.textContent = candidate ? mib(candidate.bytes) : 'Недоступно';
                    if (radio.checked) file = candidate;
                }
                upx.checked = file?.packing === 'upx';
                upx.disabled = !file?.canSwitch;
                automatic.style.display = file?.canSwitch && override ? '' : 'none';
                install.disabled = !file || file.missing > 0;
                install.textContent = 'Установить ' + categories[id][0];
                if (!file) {
                    detail.textContent = 'Для этой прошивки нет сборки в каталоге.';
                    return;
                }
                const message = [architectures[info.arch] + ' · ' + formatName(file.packing) + ' · ' + mib(file.bytes)];
                if (!file.canSwitch) message.push('Для этой архитектуры доступен только один формат.');
                else if (!override && upx.checked) message.push('UPX выбран автоматически. Для несжатого ядра мало места.');
                if (file.missing) {
                    const shortfall = file.missing < 1024 ? file.missing + ' КиБ' : (Math.ceil(file.missing * 10 / 1024) / 10) + ' МиБ';
                    message.push('Не хватает ' + shortfall + ' с учётом запаса 1 МиБ.');
                } else message.push('При проверке места учитывается запас 1 МиБ.');
                detail.textContent = message.join('\n');
            }
            const list = E('div', {class:'cc-choices'}, Object.entries(categories).map(([id, [title, description]]) => {
                const radio = E('input', {type:'radio', name:'cc-category', value:id});
                radio.onchange = () => select(id);
                const size = E('span');
                const card = E('label', {class:'cc-choice'}, [
                    radio, E('strong',{}, title), size, E('span',{class:'cc-desc'}, description)
                ]);
                cards.push([id,radio,card,size]);
                return card;
            }));
            select(choice);
            show(info.installed ? 'Сменить ядро' : 'Выберите ядро',
                para('MetaCubeXD уже установлена. Выберите набор, который поддерживает все узлы вашей подписки.'),
                list, row(E('label', {class:'cc-upx'}, [upx, ' Использовать сжатое ядро (UPX)']), automatic),
                detail, row(...(info.installed ? [button('Назад', ()=>navigate('home'))] : []), install));
        }
        let listsOnly=true, files=null, originalFiles='';
        async function ensureFiles() {
            if (files) return;
            originalFiles=await readPages('lists-page');
            files=readLists(originalFiles);
        }
        function acceptModel(m) {
            const result=m.serialize();
            files=m.files;
            coverage=m.settings.transport;
            return result;
        }
        let draft=profile, coverage=mode.trim() || 'local', tab='home', dirty=false;
        const textNode=s=>document.createTextNode(String(s));
        const field=(title,input)=>E('label',{class:'cc-field'},[E('strong',{},textNode(title)),input]);
        const select=(options,current,change)=>{
            const el=E('select',{class:'cbi-input-select'});
            for (const pair of options) {
                const [value,name]=Array.isArray(pair)?pair:[pair,pair];
                el.appendChild(E('option',{value},textNode(name)));
            }
            el.value=current;
            el.onchange=()=>change(el.value);
            return el;
        };
        const toggle=(name,value,change)=>{
            const el=E('input',{type:'checkbox'});
            el.checked=value;
            el.onchange=()=>change(el.checked);
            return E('label',{class:'cc-upx'},[el,textNode(name)]);
        };
        const destination=t=>t==='DIRECT'?'Напрямую · DIRECT':t==='REJECT'?'Заблокировать · REJECT':t;
        let flush=()=>{};
        const nav=E('nav',{class:'cc-nav','aria-label':'Разделы Concord Clash'});
        const pending=E('span',{class:'cc-pending'});
        function changed() {
            if (tab!=='lists') listsOnly=false;
            dirty=true;
            pending.textContent='Есть несохранённые изменения';
        }
        function routeSelect(model,value,fn) {
            return select([...new Set([...model.targets,value])].filter(Boolean).map(t=>[t,destination(t)]),value,fn);
        }
        function networkSignature(text) {
            if (!text || !window.CCYaml) return text;
            const map=parseProfile(text).toJS({maxAliasCount:100});
            return JSON.stringify([map.tun,map.dns,map['log-level'],map['proxy-providers'],
                text.split('\n').filter(l=>/^# cc-(interface|only|cache|autostart|exclude|dns):/.test(l))]);
        }
        async function applyDraft(forceReload=false) {
            flush();
            if (!draft.trim()) throw new Error('Профиль пуст.');
            if (!window.CCYaml) await loadScript('/luci-static/resources/view/concord-clash/yaml.js');
            if (tab==='yaml') {
                const config=parseProfile(draft).toJS({maxAliasCount:100});
                if (config.tun?.enable && coverage==='local') throw new Error('Включите LAN перед импортом профиля с TUN.');
                if (config.tun?.enable && coverage==='lan') coverage='tun';
                if (config.tun?.enable && (config.tun.device!=='cc-tun' || config.tun['auto-route']!==false || config.tun['auto-redirect']))
                    throw new Error('Для TUN укажите device: cc-tun, auto-route: false и auto-redirect: false.');
                if (!config.tun?.enable && ['mixed','tun'].includes(coverage)) coverage='lan';
            }
            const oldNetwork=networkSignature(profile);
            const sameNetwork=oldNetwork===networkSignature(draft) && coverage===mode.trim();
            const hot=info.running && sameNetwork && (forceReload || (dirty && listsOnly));
            if (forceReload && !hot) throw new Error('Для смены сети, журналирования или подписки нажмите «Сохранить и применить».');
            if (['mixed','tun'].includes(coverage) && !info.tun) throw new Error('Установите kmod-tun в настройках.');

            if (!hot && coverage!=='local' && !window.confirm('Применить изменения к устройствам LAN? При перезапуске возможен краткий перерыв.')) return;
            const current=await readProfile();
            if (current!==profile) throw new Error('Профиль был изменён в другой вкладке. Скопируйте свои изменения перед обновлением страницы.');
            await ensureFiles();
            if (originalFiles!==await readPages('lists-page')) throw new Error('Файлы списков изменились. Обновите страницу.');
            await writeProfile(packLists(draft,files));
            await action(hot?'reload':'apply',coverage);
        }
        function footer() {
            return row(button('Сохранить и применить',applyDraft,true),
                ...(tab==='yaml' && info.running?[button('Применить без перезапуска',()=>applyDraft(true))]:[]),
                button('Отменить изменения',()=>{
                    if (!dirty || window.confirm('Отменить все изменения в профиле?')) location.reload();
                }),pending);
        }
        function coverageFields() {
            const local=E('input',{type:'radio',name:'coverage'}),lan=E('input',{type:'radio',name:'coverage'});
            local.checked=coverage!=='lan'; lan.checked=!local.checked;
            local.onchange=()=>{coverage='local';changed();};
            lan.onchange=()=>{coverage='lan';changed();};
            return [E('strong',{},'Как направлять трафик'),
                E('label',{},[local,' Только на роутере · HTTP/SOCKS5 на 127.0.0.1:7890']),
                E('label',{},[lan,' Устройства LAN · прозрачный прокси IPv4']),
                para('Локальные адреса, DNS и IPv6 остаются вне перехвата LAN.')];
        }
        async function modelForDraft() {
            if (!window.CCYaml) await loadScript('/luci-static/resources/view/concord-clash/yaml.js');
            await ensureFiles();
            return profileModel(draft,files,info.lan,coverage);
        }
        function drawLists(m) {
            const box=E('div',{class:'cc-lists'});
            const filters=E('input',{type:'search',placeholder:'Поиск по названию или домену','aria-label':'Найти список'});
            let opened=null;
            const refresh=()=>{
                box.replaceChildren();
                const query=filters.value.trim().toLowerCase();
                const movable=m.lists.filter(l=>l.managed);
                for (const l of m.lists) {
                    if (query && opened!==l && !(l.name+' '+l.text).toLowerCase().includes(query)) continue;
                    const count=l.text.split('\n').filter(s=>s.trim()).length;
                    const item=E('div',{class:'cc-list'});
                    const head=E('div',{class:'cc-list-head'});
                    head.append(E('div',{},[E('strong',{},textNode(l.name||'Новый список')),
                        para((l.kind==='domain'?'Домены':l.kind==='ipcidr'?'IP-сети':l.kind)+' · '+(l.editable?count+' записей':l.source))]));
                    if (l.locked) head.append(para('Несколько правил · измените в YAML'));
                    else {
                        head.append(routeSelect(m,l.target,v=>{l.target=v;changed();}),
                            toggle('Активен',l.enabled,v=>{l.enabled=v;changed();}));
                        if (l.editable) head.append(button(opened===l?'Свернуть':'Изменить',()=>{
                            opened=opened===l?null:l;refresh();
                        }));
                    }
                    item.append(head);
                    if (opened===l) {
                        if (l.managed) {
                            const name=E('input',{type:'text',placeholder:'Например, work',maxlength:'60'});
                            name.value=l.name;
                            name.oninput=()=>{l.name=name.value;changed();};
                            item.append(field('Название списка',name),para('./lst/'+(l.name||'имя')+'.txt'));
                        }
                        const area=E('textarea',{rows:'8',spellcheck:'false',placeholder:l.kind==='domain'?'example.org\n=one.example.org':'192.0.2.0/24\n203.0.113.8'});
                        area.value=l.text;
                        area.oninput=()=>{l.text=area.value;changed();};
                        item.append(field(l.kind==='domain'?'Домены · по одному в строке':'IPv4 или подсеть CIDR · по одному в строке',area),
                            para(l.kind==='domain'?'example.org и +.example.org включают поддомены. =example.org совпадает только с этим именем.':'Одиночные адреса сохраняются как /32.'));
                        const file=E('input',{type:'file',accept:'.txt,text/plain'});
                        file.onchange=async()=>{
                            const f=file.files[0]; if (!f) return;
                            try {
                                const extra=await f.text();
                                listLines(l.kind,extra);
                                area.value=[area.value.trim(),extra.trim()].filter(Boolean).join('\n');
                                area.oninput(); notify('Записи добавлены в черновик.');
                            } catch(e) {notify(e.message,true);}
                        };
                        item.append(field('Добавить записи из TXT',file));
                        const controls=row(button('Готово',()=>{m.serialize();opened=null;refresh();notify('Список в черновике. Нажмите «Сохранить и применить».');},true));
                        if (l.managed) {
                            const index=movable.indexOf(l);
                            const move=delta=>{
                                const i=m.lists.indexOf(l), j=m.lists.indexOf(movable[index+delta]);
                                [m.lists[i],m.lists[j]]=[m.lists[j],m.lists[i]];
                                changed();refresh();
                            };
                            if (index>0) controls.append(button('Выше',()=>move(-1)));
                            if (index<movable.length-1) controls.append(button('Ниже',()=>move(1)));
                            controls.append(button('Удалить',()=>{
                                if (l.text && !window.confirm('Удалить список и его правило?')) return;
                                m.lists.splice(m.lists.indexOf(l),1);opened=null;changed();refresh();
                            }));
                        }
                        item.append(controls);
                    }
                    box.append(item);
                }
                if (!box.childNodes.length) box.append(para(query?'Списки не найдены.':'Пока нет списков. Добавьте домены или IP-сети и выберите маршрут.'));
            };
            const add=kind=>{
                if (opened) m.serialize();
                filters.value='';
                opened={kind,name:'',text:'',target:m.targets[0],editable:true,enabled:true,managed:true};
                m.lists.unshift(opened);changed();refresh();
                box.querySelector('input[type=text]').focus();
            };
            filters.oninput=refresh;
            show('Списки и маршруты',para('Списки хранятся в ./lst/*.txt. Срабатывает первое совпадение. Новые списки стоят перед правилами профиля. Отключённые списки остаются в YAML.'),
                ...(m.mode==='rule'?[]:[para('Переключите режим на «По правилам» в настройках, чтобы списки работали.')]),
                row(button('+ Домены',()=>add('domain'),true),button('+ IP-сети',()=>add('ipcidr')),filters),
                box,field('Остальной трафик · MATCH',select([['','Без завершающего правила'],...[...new Set([...m.targets,m.fallback])].filter(Boolean).map(t=>[t,destination(t)])],m.fallback,v=>{m.fallback=v;changed();})),
                footer());
            refresh();
        }
        async function settings(m) {
            const s=m.settings;
            const update=k=>v=>{s[k]=v;changed();};
            function input(key,type='text') {
                const el=E('input',{type});
                el.value=s[key];
                el.oninput=()=>update(key)(type==='number'?Number(el.value):el.value);
                return el;
            }
            function multi(key,rows=4) {
                const el=E('textarea',{rows,spellcheck:'false'});
                el.value=s[key];
                el.oninput=()=>update(key)(el.value);
                return el;
            }
            function switchField(...args) {
                const label=toggle(...args);
                label.querySelector('input').classList.add('cc-switch');
                return label;
            }
            const grid=(...nodes)=>E('div',{class:'cc-grid'},nodes);
            const group=(title,...nodes)=>E('section',{class:'cc-group'},[E('h4',{},title),...nodes]);
            const devices=(await call('interfaces')).split('\n').filter(d=>d && d!=='cc-tun');
            const deviceBox=E('div',{class:'cc-devices'});
            const deviceHint=para('');
            const net=E('div',{class:'cc-stack'});
            const dns=E('div',{class:'cc-stack'});
            const transport=select([['local','Только на роутере'],['lan','LAN · TPROXY'],['tun','LAN · TUN'],
                ['mixed','LAN · TCP через TPROXY, UDP через TUN']],s.transport,v=>{
                s.transport=v;
                if (v==='local') s.fake=false;
                changed();drawNet();drawDns();
            });
            function drawDevices() {
                const exclude=!!s.exclude;
                const current=new Set((s.exclude||s.iface).split(',').filter(Boolean));
                const change=(name,on)=>{
                    if (on) current.add(name); else current.delete(name);
                    if (exclude && !current.size) current.add('@wan');
                    update(exclude?'exclude':'iface')([...current].join(','));
                    drawDevices();
                };
                deviceBox.replaceChildren(
                    E('strong',{},exclude?'Исключённые интерфейсы':'Интерфейсы LAN'),
                    row(...(exclude?[toggle('Авто WAN',current.has('@wan'),v=>change('@wan',v))]:[]),
                        ...devices.map(d=>toggle(d,current.has(d),v=>change(d,v)))));
                deviceHint.textContent=exclude?'Исключите все внешние интерфейсы. Автоматический режим требует WAN.':
                    (s.iface?'Трафик перехватывается только на отмеченных интерфейсах.':'Если ничего не выбрано, Concord определит интерфейс LAN автоматически.');
            }
            function drawNet() {
                net.replaceChildren();
                if (s.transport==='local') {net.append(para('HTTP/SOCKS5 · 127.0.0.1:7890. Перехват LAN отключён.'));return;}
                if (s.transport!=='lan') {
                    net.append(field('MTU · стек Concord',input('mtu','number')));
                    if (!info.tun) net.append(para('Нужен модуль kmod-tun из репозитория прошивки. После установки откройте настройки снова.'),
                        button('Установить kmod-tun',()=>{if (window.confirm('Установить модуль OpenWrt? Черновик настроек будет сброшен.')) return action('install-tun');}));
                }
                net.append(E('div',{class:'cc-interfaces'},[grid(field('Входные интерфейсы',select([['include','Только выбранные'],['exclude','Все, кроме выбранных']],
                    s.exclude?'exclude':'include',v=>{s.iface='';s.exclude=v==='exclude'?'@wan':'';changed();drawDevices();})),deviceBox),deviceHint]));
                drawDevices();
            }
            function drawDns() {
                dns.replaceChildren();
                if (s.transport==='local') return;
                dns.append(switchField('Включить Fake-IP для LAN',s.fake,v=>{update('fake')(v);drawDns();}));
                if (!s.fake) return;
                dns.append(para('Перехват DNS по TCP/UDP 53 для выбранных интерфейсов. Настройки dnsmasq сохраняются. Частный DNS браузера может обходить перехват.'),
                    grid(field('Диапазон Fake-IP',input('range')),field('Фильтр Fake-IP',select([['blacklist','Реальные IP для списка'],['whitelist','Fake-IP только для списка'],['rule','По правилам']],s.dnsMode,v=>{
                        if (v==='rule' && s.dnsMode!=='rule') s.dnsFilter=linesForRules(s.dnsFilter);
                        else if (s.dnsMode==='rule' && v!=='rule') s.dnsFilter=s.dnsFilter.split('\n').filter(r=>r.startsWith('DOMAIN-SUFFIX,')).map(r=>'+.'+r.split(',')[1]).join('\n');
                        update('dnsMode')(v);drawDns();
                    }))),
                    field(s.dnsMode==='rule'?'Правила DNS · например MATCH,fake-ip':'Домены фильтра · по одному в строке',multi('dnsFilter')),
                    field('DNS-серверы · по одному в строке',multi('resolvers',2)),
                    switchField('Перехватывать только диапазон Fake-IP и указанные IP-сети',s.only,v=>{update('only')(v);drawDns();}));
                if (s.only) dns.append(para('Остальные реальные IP обходят Concord. Удалённые MRS не входят в автосбор.'),
                    switchField('Добавлять активные локальные IP-списки с маршрутом кроме DIRECT',s.auto,update('auto')),
                    field('Дополнительные сети · fakeip-whitelist-ipcidr.txt',multi('extra')));
            }
            function linesForRules(text) {
                const action=s.dnsMode==='whitelist'?'fake-ip':'real-ip';
                return [...text.split('\n').filter(Boolean).map(d=>'DOMAIN-SUFFIX,'+d.replace(/^\+\./,'')+','+action),
                    'MATCH,'+(action==='real-ip'?'fake-ip':'real-ip')].join('\n');
            }
            drawNet();drawDns();
            const logLevel=select(['error','warning','info','debug'],s.level==='silent'?'info':s.level,update('level'));
            logLevel.disabled=s.level==='silent';
            const logging=group('Журнал',
                E('div',{class:'cc-log-options'},[
                    switchField('Записывать трафик',s.level!=='silent',v=>{logLevel.disabled=!v;update('level')(v?logLevel.value:'silent');}),
                    field('Уровень журнала',logLevel)]),
                para('Ошибки службы доступны в logread даже при выключенной записи трафика.'));
            const service=group('Служба и соединения',
                switchField('Запускать при загрузке роутера',s.boot,update('boot')),
                switchField('Определять домены по TLS и HTTP',s.sniff,update('sniff')),
                switchField('Блокировать QUIC (UDP/443) в режиме «По правилам»',s.quic,update('quic')),
                switchField('Параллельное подключение TCP',s.concurrent,update('concurrent')),
                switchField('Единый замер задержки',s.delay,update('delay')));
            const providers=group('Подписки и правила',
                switchField('Хранить кэш подписок и правил на флеш-памяти',s.persist,update('persist')));
            if (m.url) providers.append(field('Обновление подписки · секунды',input('interval','number')));
            if (m.providers) {
                const options=E('div',{class:'cc-stack'});
                function showHeaders() {
                    options.replaceChildren();
                    if (s.hwid) options.append(grid(field('User-Agent',input('agent')),field('ОС устройства',input('os'))));
                }
                m.device=JSON.parse(await call('identity'));
                providers.append(switchField('Отправлять HWID в HTTP-подписках',s.hwid,v=>{update('hwid')(v);showHeaders();}),
                    para('При включении каждому HTTP-провайдеру передаются идентификатор устройства, модель и версия ОС.'),options);
                showHeaders();
            }
            show('Настройки',E('div',{class:'cc-settings'},[
                grid(field('Перехват трафика',transport),field('Режим маршрутизации',select([['rule','По правилам'],['global','Глобальный'],['direct','Напрямую']],m.mode,v=>{m.mode=v;changed();}))),
                net,dns,logging,service,providers
            ]),footer());
        }
        async function journal() {
            const pre=E('pre',{class:'cc-log',role:'log'});
            const filter=E('input',{type:'search',placeholder:'Домен, узел или адрес','aria-label':'Поиск по журналу'});
            const state=E('span');
            let records=[], live=true, level='';
            const draw=()=>{
                const stick=pre.scrollHeight-pre.scrollTop-pre.clientHeight<45;
                const visible=records.filter(r=>(!level||level===r.level)&&r.line.toLowerCase().includes(filter.value.toLowerCase()));
                pre.textContent=visible.map(r=>r.line).join('\n') || (records.length?'Нет совпадений.':
                    'Нет записей. Для просмотра соединений выберите info в настройках и откройте сайт через Concord.');
                if (stick) pre.scrollTop=pre.scrollHeight;
                state.textContent=visible.length+' из '+records.length;
            };
            const refresh=async()=>{
                const data=await call('logs');
                records=data.split('\n').filter(Boolean).map(line=>{
                    const match=line.match(/^(\d\d:\d\d:\d\d) (\{.*\})$/);
                    if (match) {
                        try {
                            const r=JSON.parse(match[2]);
                            return {level:r.type,line:match[1]+'  '+r.type.toUpperCase()+'  '+r.payload};
                        } catch (_) {}
                    }
                    return {level:'service',line};
                });
                draw();
            };
            filter.oninput=draw;
            show('Журнал',row(filter,select([['','Все уровни'],'debug','info','warning','error',['service','Служба']],'',v=>{level=v;draw();})),
                row(toggle('Обновлять каждые 2 с',true,v=>{live=v;}),state,button('Обновить',refresh),
                    button('Очистить трафик',async()=>{await call('clearlogs');await refresh();})),pre,
                para(/^log-level: silent$/m.test(profile)?'Сбор трафика отключён в настройках. Здесь могут оставаться старые записи и сообщения службы.':'Показаны последние события из памяти роутера. Уровень записи задаётся в настройках.'));
            const tick=async()=>{
                if (!pre.isConnected) return;
                if (live) {
                    try {await refresh();} catch (e) {state.textContent=e.message;}
                }
                if (pre.isConnected) setTimeout(tick,2000);
            };
            await tick();
        }
        async function navigate(id) {
            flush();
            const m=['lists','settings','subscription'].includes(id) && draft ? await modelForDraft() : null;
            if (!m && ['lists','settings'].includes(id)) throw new Error('Вставьте YAML или отмените изменения.');
            if (id==='subscription' && profile && m && !m.url && !window.confirm('Это собственный YAML. Создание подписки заменит текущий профиль. Продолжить?')) return;
            if (editor) { editor.destroy(); editor=null; }
            tab=id;
            for (const el of nav.children) el.classList.toggle('cc-current',el.dataset.page===id);
            flush=()=>{};
            const original=draft;
            if (id==='home') return home();
            if (id==='kernel') return chooseCore();
            if (id==='logs') return journal();
            if (id==='yaml') {
                const yaml=E('div',{id:'editor',style:'height:52vh;min-height:290px;width:100%'});
                show('Редактор YAML',para('Списки находятся в rule-providers, маршруты — в rules. Порты и контроллер добавляются при запуске.'),yaml,
                    ...(!profile?coverageFields():[]),profile?footer():row(button('Подписка',()=>navigate('subscription')),button('Проверить и запустить',applyDraft,true)));
                await initializeAceEditor(draft||'mode: rule\nlog-level: info\nrules:\n  - MATCH,DIRECT\n');
                editor.session.on('change',changed);
                flush=()=>{ draft=editor.getValue(); };
            } else if (id==='subscription') {
                const link=E('input',{type:'password',autocomplete:'off',placeholder:'https://…'});
                const dataUrl=m?.url||'';
                link.value=dataUrl;
                link.oninput=changed;
                show('Подписка',para(m?.url?'При смене ссылки сохраняются списки и настройки.':'Вставьте HTTPS-ссылку на подписку Clash. Узлы появятся в группе Proxy.'),
                    field('Адрес подписки',link),...(!profile?coverageFields():[]),
                    profile?footer():row(button('Редактор YAML',()=>navigate('yaml')),button('Проверить и запустить',applyDraft,true)));
                flush=()=>{
                    if (!link.value && !profile) {draft='';return;}
                    if (m?.url) {m.url=link.value.trim();draft=m.url===dataUrl && !m.migrate ? original : acceptModel(m);}
                    else if (link.value.trim()) draft=subscription(link.value.trim());
                    else throw new Error('Вставьте ссылку на подписку.');
                };
            } else if (m) {
                if (id==='lists') drawLists(m);
                if (m.migrate) { changed();notify('При сохранении локальные списки cc-* перейдут в ./lst/*.txt. Маршруты сохранятся.'); }
                if (id==='settings') await settings(m);
                const snapshot=JSON.stringify(m);
                flush=()=>{
                    draft=m.migrate || JSON.stringify(m)!==snapshot ? acceptModel(m) : original;
                };
            }
        }
        async function versions() {
            notify('Сверяю версии с GitHub…');
            const [installed,latest,pinned]=JSON.parse(await call('versions'));
            notify('LuCI '+installed+' · GitHub '+latest+' · каталог ядра '+pinned+
                (installed!==latest?'\nОбновите приложение через подписанный источник в менеджере пакетов.':''));
        }
        const configure=()=>navigate('subscription');
        async function panel() {
            const secret = (await read('secret')).trim();
            if (!secret) throw new Error('Нет доступа к ключу панели.');
            window.open(dashboard(info.lan,secret), '_blank','noopener,noreferrer');
        }
        function home() {
            if (editor) { editor.destroy(); editor = null; }
            if (!supported) return show('Неподдерживаемая архитектура',para('Нет ядра для этой прошивки или процессора. Проверьте архитектуру выше.'));
            if (!info.installed) return chooseCore();
            if (!profile) {
                show('Первая настройка', ...kernel, para('Ядро и MetaCubeXD установлены. Добавьте подписку или профиль YAML.'),
                    row(button('Настроить профиль',configure,true), button('Сменить ядро',chooseCore)));
            } else {
                show(({lan:'Устройства LAN · TPROXY',tun:'Устройства LAN · TUN',mixed:'Устройства LAN · TCP TPROXY + UDP TUN'})[mode.trim()] || 'Локальный прокси', ...kernel,
                    para('Автозапуск · '+(info.boot?'включён':'выключен')+(/^# cc-dns: fake$/m.test(profile)?' · Fake-IP':'')),
                    row(...(info.running ? [button('Открыть MetaCubeXD ↗',panel,true),button('Остановить',()=>action('stop'))] :
                        [button('Запустить',()=>action('start'),true)]), button('Списки и маршруты',()=>navigate('lists')),button('Проверить обновления',versions)),
                    para('Панель доступна по HTTP в доверенной LAN на порту 9090.'));
            }
        }
        if (profile && info.installed) {
            for (const [id,label] of Object.entries({home:'Обзор',lists:'Списки',settings:'Настройки',subscription:'Подписка',yaml:'YAML',kernel:'Ядро',logs:'Журнал'})) {
                const b=button(label,()=>navigate(id));
                b.dataset.page=id;
                b.className='cc-tab'+(id==='home'?' cc-current':'');
                nav.append(b);
            }
        }
        root.append(E('style',{},[
            '.cc-nav{display:flex;flex-wrap:wrap;gap:0 12px;margin:0 0 16px;border-bottom:1px solid #8795a450}.cc-nav:empty{display:none}.cc .cc-tab{background:none;color:inherit;box-shadow:none;border:0;border-bottom:3px solid transparent;cursor:pointer;font:inherit;padding:10px 6px;border-radius:0}.cc .cc-tab:hover,.cc .cc-current{border-bottom-color:#287ddd!important;color:#287ddd;font-weight:600}',
            '.cc-list,.cc-field,.cc-lists{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}.cc-list{padding:16px 0;border-top:1px solid #8795a450}.cc-list-head{display:grid;align-items:center;gap:12px;grid-template-columns:minmax(0,1fr) minmax(140px,1fr) auto auto}.cc-list-head p{opacity:.75;font-size:.92em}.cc .cc-field{cursor:default;margin:0}.cc-list-head strong{overflow-wrap:anywhere}',
            '.cc .cc-field input,.cc .cc-field textarea,.cc .cc-panel select{width:100%;min-width:0;max-width:100%;box-sizing:border-box}.cc textarea{font:14px/1.6 monospace;padding:10px;resize:vertical}.cc .cc-pending{font-size:.92em}.cc .cc-upx{margin:0}.cc .cc-log{max-height:55vh;font:13px/1.5 monospace;padding:12px;background:#101b28;color:#e3eefc}.cc .cc-row input{min-width:0;max-width:100%}@media(max-width:720px){.cc-list-head{grid-template-columns:minmax(0,1fr) auto}.cc-list-head select{grid-row:2;grid-column:1/-1}.cc-nav{gap:0 5px}.cc .cc-tab{padding:10px 4px}}',

            `
            .cc-settings,.cc-stack,.cc-group,.cc-devices,.cc-interfaces {
                display:grid; grid-template-columns:minmax(0,1fr); gap:14px
            }
            .cc-stack:empty {display:none}
            .cc-settings {container-type:inline-size}
            .cc-settings .cc-field,.cc-devices,.cc-interfaces {gap:6px}
            .cc-settings .cc-grid,.cc-log-options {
                display:grid; grid-template-columns:repeat(auto-fit,minmax(min(245px,100%),1fr));
                align-items:end; gap:12px 20px
            }
            .cc-log-options {align-items:center}
            .cc-log-options .cc-field {grid-template-columns:auto minmax(0,1fr); align-items:center; gap:12px}
            .cc-settings .cc-group {gap:8px; margin:4px 0 0; padding:16px 0 0; border-top:1px solid #8795a450}
            .cc-settings .cc-group h4 {margin:0 0 4px; line-height:1.35; font-size:1.16em; font-weight:600}
            .cc .cc-settings p {font-size:.94em; line-height:1.45; opacity:.78; overflow-wrap:anywhere}
            .cc-settings .cc-field strong,.cc-devices strong {line-height:1.4; font-weight:600}
            .cc .cc-settings select,.cc .cc-settings .cc-field input {min-height:34px; margin:0}
            .cc-settings .cc-devices .cc-row {min-height:34px; gap:6px 18px}
            .cc-settings .cc-upx {
                min-height:28px; line-height:1.4; gap:10px; display:flex;
                align-items:center; min-width:0; white-space:normal
            }
            .cc .cc-settings .cc-upx input {margin:0; flex:none}
            .cc .cc-settings input:focus-visible {outline:2px solid #287ddd; outline-offset:3px}
            @media (forced-colors:none) {
                .cc .cc-settings input.cc-switch {
                    appearance:none; -webkit-appearance:none; display:inline-block; cursor:pointer;
                    width:32px; height:18px; border:0; border-radius:12px; padding:0; box-shadow:none;
                    background:radial-gradient(circle at 9px 50%,white 6px,transparent 7px) #788593
                }
                .cc .cc-settings input.cc-switch:checked {
                    background:radial-gradient(circle at 23px 50%,white 6px,transparent 7px) #2375cc
                }
                /* Bootstrap paints its own checkbox and tick on these pseudo-elements. */
                .cc .cc-settings input.cc-switch::before,.cc .cc-settings input.cc-switch::after {content:none}
            }
            @container (max-width:510px) {
                .cc-settings .cc-upx {min-height:36px}
                .cc-settings .cc-field strong {white-space:normal}
                .cc-settings .cc-devices .cc-row {gap:4px 16px}
                .cc-settings .cc-log-options {gap:6px}
            }
            @media (max-width:480px) {
                .cc .cc-nav {gap:0}
                .cc .cc-nav .cc-tab {flex:1 0 24%; padding:11px 2px; min-width:max-content}
            }
            `,
            '.cc{max-width:900px;margin:12px auto}.cc-head,.cc-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.cc-head{justify-content:space-between;margin-bottom:16px}',
            '.cc-panel{border:1px solid #8795a452;border-radius:12px;padding:clamp(14px,3vw,26px);display:grid;gap:16px;grid-template-columns:minmax(0,1fr)}',
            '.cc h2,.cc h3,.cc p{margin:0}.cc p{line-height:1.55}.cc-on,.cc-off{padding:7px 12px;border-radius:18px;background:#8194aa20}.cc-on{background:#13976e20;color:#10956c}',
            '.cc-row .btn{max-width:100%;height:auto;white-space:normal;overflow-wrap:anywhere}.cc label{overflow-wrap:anywhere}.cc-choices{display:grid;gap:10px}.cc .cc-choice{display:grid;align-items:center;grid-template-columns:auto 1fr auto;gap:6px 12px;padding:15px;margin:0;border:1px solid #8795a470;border-radius:10px;text-align:left}.cc .cc-choice input{margin:0}.cc .cc-choice strong{font-size:1.12em}.cc .cc-desc{grid-column:2/4;line-height:1.55}.cc .cc-selected{background:#3187dc10;border-color:#3187dc;box-shadow:inset 0 0 0 1px #3187dc}.cc-upx{display:flex;align-items:center;gap:8px}.cc-upx input,.cc-choice input{accent-color:#287dd3}',
            '.cc input[type=password]{width:100%;max-width:none;box-sizing:border-box}.cc-status,.cc pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:300px;overflow:auto;margin:12px 0}.cc-error{color:#d34b3c}.cc label{cursor:pointer}'
        ].join('')),summary,nav,main,feedback);
        if (!profile) root.append(row(button('Журнал',()=>navigate('logs')),button('Обновить статус',()=>location.reload())));
        if (info.busy) {
            show('Операция выполняется', para('Можно вернуться позже. Страница обновится после завершения.'));
            action().catch(e => { home(); notify(e.message, true); });
        } else home();
        return root;
    }
});
