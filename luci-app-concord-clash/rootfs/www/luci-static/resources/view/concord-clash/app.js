// The language preference belongs to this browser, never to the router profile.
const languageKey='concord-clash.language';
function language() {
    let saved;
    try { saved=localStorage.getItem(languageKey); } catch (_) {}
    if (['en','ru'].includes(saved)) return saved;
    const hint=globalThis.document?.documentElement?.lang || globalThis.navigator?.language || 'en';
    return /^ru(?:[-_]|$)/i.test(hint) ? 'ru' : 'en';
}
let locale=language();
const tr=(english,russian)=>locale==='ru' ? russian : english;

const base = '/opt/concord-clash/';
const helper = '/usr/libexec/concord-clash';
const architectures = {aarch64: 'ARM64 / ARMv8', x86_64: 'x86-64', armv7: 'ARMv7', i686: 'x86 / i686'};
const bundles = () => ({
    popular: ['Popular', tr('VLESS · REALITY · XHTTP, Hysteria 2, AnyTLS, Naive and WireGuard / AmneziaWG.','VLESS · REALITY · XHTTP, Hysteria 2, AnyTLS, Naive и WireGuard / AmneziaWG.')],
    extended: ['Extended', tr('Popular plus Shadowsocks, TUIC, OpenVPN, Mieru and MASQUE.','Всё из Popular плюс Shadowsocks, TUIC, OpenVPN, Mieru и MASQUE.')],
    full: ['Full', tr('Extended plus VMess, Trojan, HTTP, SOCKS5, SSH, SSR, Hysteria, Gost Relay, Snell and ShadowQUIC.','Всё из Extended плюс VMess, Trojan, HTTP, SOCKS5, SSH, SSR, Hysteria, Gost Relay, Snell и ShadowQUIC.')]
});

function coreChoice(text, arch, category, freeKiB, override, budget={}) {
    const sizes = {};
    for (const row of text.trim().split('\n')) {
        const [target, , packing, size, , url] = row.split(' ');
        if (target !== arch || !['raw','upx'].includes(packing) || !url ||
            !url.endsWith('/concord-' + arch + '-' + category + '-' + packing)) continue;
        const bytes = Number(size);
        if (Number.isSafeInteger(bytes) && bytes > 0) sizes[packing] = bytes;
    }
    if (!sizes.raw && !sizes.upx) return null;
    // The verified backup and download must fit before replacing the core.
    const required = bytes => Math.ceil(bytes / 1024) + 1024;
    const reclaim=budget.reclaim||0;
    const canStage=bytes=>reclaim>0 && required(bytes)<=freeKiB+reclaim &&
        (budget.ram||0)>=reclaim+Math.ceil(bytes/1024)+4096;
    const canSwitch = !!(sizes.raw && sizes.upx);
    const automatic = sizes.raw && (!sizes.upx || required(sizes.raw) <= freeKiB || canStage(sizes.raw)) ? 'raw' : 'upx';
    const packing = canSwitch && override ? override : automatic;
    const bytes = sizes[packing];
    const staged=required(bytes)>freeKiB && canStage(bytes);
    return {packing, bytes, canSwitch, staged, missing: staged?0:Math.max(0, required(bytes) - freeKiB)};
}

function dashboard(host, secret) {
    return 'http://' + host + ':9090/ui/#/setup?' + new URLSearchParams({
        hostname: host, port: '9090', secret: secret, http: '1'
    });
}

function subscription(url) {
    let host;
    try { host=new URL(url).hostname; } catch (_) {}
    if (!/^https:\/\/[^\s]+$/i.test(url) || !host)
        throw new Error(tr('Enter an HTTPS link to a Clash subscription.','Вставьте HTTPS-ссылку на подписку Clash.'));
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
        const invalid = () => { throw new Error(tr('Check line ','Проверьте строку ') + (i+1) + tr(' in the list.',' в списке.')); };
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
    if (!lines.size) throw new Error(tr('Add at least one entry.','Добавьте хотя бы одну запись в список.'));
    return [...lines];
}

function parseProfile(source) {
    const doc = CCYaml.parseDocument(source, {prettyErrors:false});
    if (doc.errors.length || !CCYaml.isMap(doc.contents))
        throw new Error(tr('Check the syntax in the YAML editor.','Проверьте синтаксис в редакторе YAML.'));
    return doc;
}

const listName = /^(?!__proto__$|constructor$|prototype$|fakeip-whitelist-ipcidr$)[\p{L}\p{N}_-]{1,60}$/u;
function readLists(text) {
    const files=new Map();
    for (const part of text.split(/^@@list /m).slice(1)) {
        const pos=part.indexOf('\n');
        if (pos<0) throw new Error(tr('Could not read the list','Не удалось прочитать список'));
        files.set(part.slice(0,pos),part.slice(pos+1).trimEnd());
    }
    return files;
}
function packLists(text,files) {
    let output='@@concord-lists-v1\n';
    for (const [file,body] of files) {
        if (!/^[^/\r\n]+\.txt$/.test(file) || /^@@(list |profile$)/m.test(body)) throw new Error(tr('Check the list file.','Проверьте файл списка.'));
        output+='@@list '+file+'\n'+body.trimEnd()+'\n';
    }
    return output+'@@profile\n'+text.trim()+'\n';
}
function profileModel(source,files=new Map(),lan='127.0.0.1',transport='lan') {
    const raw = source.replace(/^# cc-(?:interface|disabled|autostart|only|sync|cache|exclude|dns|hwid): .*\n/gm,'');
    const doc = parseProfile(raw);
    const data = doc.toJS({maxAliasCount:100});
    const rules = data.rules || [];
    if (!Array.isArray(rules) || rules.some(v=>typeof v!=='string')) throw new Error(tr('The YAML profile needs a rules array.','В YAML нужен список rules.'));
    const providers = data['rule-providers'] || {};
    const targets = [...new Set([...(data['proxy-groups']||[]).filter(g=>!g.hidden||!/^cc-via-/.test(g.name)).map(g=>g.name),'DIRECT','REJECT',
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
        if (!CCYaml.isSeq(seq)) throw new Error(tr('Expand the rules alias in YAML before editing.','Для редактирования раскройте ссылку rules в YAML.'));
        // Preserve manual exceptions unless the user changes list priority or membership.
        const keepOrder=lists.length===originalLists.length && lists.every((l,i)=>
            l.key===originalLists[i].key && l.enabled===originalLists[i].enabled);
        const priority=[], removed=new Set(), off=[], used=new Set();
        for (const {key,managed,filename} of originalLists) {
            if (managed && !lists.some(l=>l.key===key)) {
                if (filename) nextFiles.delete(filename);
                if (links.get(key)===null) throw new Error(tr('Multiple rules use this list.','Список участвует в нескольких правилах.'));
                out.deleteIn(['rule-providers',key]);
                if (links.has(key)) removed.add(links.get(key).index);
            }
        }
        for (const l of lists) {
            if (l.locked) continue;
            const own=!l.key || l.managed;
            const key=own ? l.name.trim() : l.key;
            if (own && (!listName.test(l.name.trim()) || used.has(key) ||
                (key!==l.key && Object.hasOwn(providers,key)))) throw new Error(tr('Use a unique name with letters, digits, hyphens or underscores.','Имя списка должно быть уникальным. Используйте буквы, цифры, дефис или подчёркивание.'));
            used.add(key);
            if (!targets.includes(l.target)) throw new Error(tr('Choose a route for the list.','Выберите маршрут для списка.'));
            if (own && l.key && key!==l.key && out.hasIn(['rule-providers',l.key])) out.deleteIn(['rule-providers',l.key]);
            if (own || l.filename) {
                const file=own?key+'.txt':l.filename;
                if (file!==l.filename && files.has(file)) throw new Error(tr('File ','Файл ')+file+tr(' already exists.',' уже существует.'));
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
            const suffix=((!own || keepOrder) && l.index>=0) ? links.get(l.key)?.suffix : (l.kind==='ipcidr'?'no-resolve':'');
            const rule=['RULE-SET',key,l.target,...(suffix?[suffix]:[])].join(',');
            if (!l.enabled) off.push([key,l.target]);
            if (l.index>=0 && (!l.enabled || (own && !keepOrder))) removed.add(l.index);
            if (!l.enabled) continue;
            if ((own && !keepOrder) || l.index<0) priority.push(rule);
            else if (key!==l.key || links.get(key).target!==l.target) seq.set(l.index,rule);
        }
        if (!m.fallback && fallbackIndex>=0) removed.add(fallbackIndex);
        if (m.fallback) {
            const rule='MATCH,'+m.fallback;
            if (fallbackIndex<0) seq.add(rule);
            else if (rules[fallbackIndex]!==rule) seq.set(fallbackIndex,rule);
        }
        if (!keepOrder || settings.quic!==initial.quic) {
            if (initial.quic) removed.add(rules.indexOf(quicRule));
            if (settings.quic) priority.unshift(quicRule);
        }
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
                    throw new Error(tr('Set the refresh interval between 60 and 604800 seconds.','Интервал обновления — от 60 до 604800 секунд.'));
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
                if (!Number.isInteger(s.mtu) || s.mtu<1280 || s.mtu>9000) throw new Error(tr('MTU must be between 1280 and 9000.','MTU должен быть от 1280 до 9000.'));
                out.set('tun',out.createNode({...data.tun,enable:true,device:'cc-tun',mtu:s.mtu,
                    'auto-route':false,'auto-redirect':false,'auto-detect-interface':false}));
            } else if (data.tun?.enable) out.setIn(['tun','enable'],false);
        }
        if (s.fake && s.transport==='local') throw new Error(tr('Enable LAN capture or turn off Fake-IP.','Для Fake-IP выберите перехват LAN или выключите Fake-IP.'));
        if (s.fake) {
            if (!/^198\.(18|19)\.\d{1,3}\.\d{1,3}\/(1[5-9]|2[0-8])$/.test(s.range)) throw new Error(tr('Choose a range inside 198.18.0.0/15 with a prefix between /15 and /28.','Выберите диапазон внутри 198.18.0.0/15 с префиксом от /15 до /28.'));
            listLines('ipcidr',s.range);
            const filter=lines(s.dnsFilter);
            const ns=lines(s.resolvers);
            if (!ns.length) throw new Error(tr('Enter a DNS server.','Укажите DNS-сервер.'));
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
                    throw new Error(tr('The provider already sets device headers. Check header in YAML.','Провайдер уже содержит собственные заголовки устройства. Проверьте раздел header в YAML.'));
                const path=['proxy-providers',key,'header'];
                const fields={'x-hwid':m.device?.id,'x-device-os':s.os,'x-ver-os':m.device?.version,
                    'x-device-model':m.device?.model,'User-Agent':s.agent};
                for (const [name,val] of Object.entries(fields)) {
                    if (s.hwid) {
                        if (!val || /[\r\n]/.test(val)) throw new Error(tr('Check the HWID settings.','Проверьте параметры HWID.'));
                        out.setIn([...path,name],out.createNode([val]));
                    } else if (initial.hwid) out.deleteIn([...path,name]);
                }
            }
        }
        if (!s.boot) flag('autostart','off');
        const devs=(s.exclude||s.iface).split(',').filter(Boolean);
        if (devs.some(v=>!(/^[a-zA-Z0-9_.-]{1,15}$/.test(v) || (s.exclude && v==='@wan'))))
            throw new Error(tr('Invalid interface.','Некорректный интерфейс.'));
        flag(s.exclude?'exclude':'interface',devs.join(','));
        flag('disabled',off.length?JSON.stringify(off):'');
        const meta=flags.join('');
        m.files=nextFiles;
        return meta + out.toString({lineWidth:0});
    }
}

// Keep raw profiles, list entries and connection payloads out of translation.
const serviceMessages=new Map([
    ['Ожидаю узлы подписки. Проверьте адрес и протоколы.','Waiting for subscription servers. Check the URL and supported protocols.'],
    ['Проверьте интерфейсы, правила и таблицы маршрутизации','Check the interfaces, rules and routing tables'],
    ['Не удалось остановить Concord','Could not stop Concord'],
    ['Некорректный файл списка','Invalid list file'],
    ['Повреждён пакет списков','Damaged list archive'],
    ['Профиль пуст','The profile is empty'],
    ['Неверный режим','Invalid mode'],
    ['Требуются профиль и ядро','Both a profile and a core are required'],
    ['Удалите параметры контроллера, портов и allow-lan. Их задаёт мастер.','Remove the controller, ports and allow-lan from your profile. The wizard sets them.'],
    ['Установите kmod-tun в настройках','Install kmod-tun in Settings'],
    ['В профиле отсутствует раздел tun','The profile has no tun section'],
    ['Fake-IP требует перехвата LAN','Fake-IP requires LAN capture'],
    ['Проверяю профиль','Checking profile'],
    ['Состояние службы изменилось. Обновите страницу.','The service state changed. Reload the page.'],
    ['Применяю правила без остановки ядра','Applying rules without restarting the core'],
    ['Concord не подтвердил обновление правил. Проверьте журнал.','Concord did not confirm the rule update. Check the log.'],
    ['Запускаю Concord','Starting Concord'],
    ['Запуск не удался. Проверьте журнал и занятость портов.','Startup failed. Check the log and look for port conflicts.'],
    ['Архитектура не поддерживается','Unsupported architecture'],
    ['Неизвестный набор протоколов','Unknown protocol bundle'],
    ['Неизвестный формат ядра','Unknown core format'],
    ['Неверная ссылка в каталоге','Invalid catalog URL'],
    ['Неверный каталог','Invalid catalog'],
    ['Неверный размер ядра','Invalid core size'],
    ['В этом выпуске нет подходящего ядра','No compatible core in this release'],
    ['Не удалось получить ядро из GitHub Releases','Could not download the core from GitHub Releases'],
    ['Ошибка SHA-256','SHA-256 verification failed'],
    ['Не удалось сохранить предыдущее ядро','Could not back up the previous core'],
    ['Ошибка замены ядра','Could not replace the core'],
    ['Новое ядро не запустилось. Возвращено прежнее.','The new core failed to start. Restored the previous core.'],
    ['Устанавливаю модуль kmod-tun из системного репозитория OpenWrt','Installing kmod-tun from the OpenWrt system feed'],
    ['Модуль TUN недоступен для этой прошивки','The TUN module is unavailable for this firmware'],
    ['Настройте профиль','Set up a profile'],
    ['Ошибка запуска','Startup failed'],
    ['Нет активной операции. Обновите статус.','No active operation. Refresh the status.'],
    ['Операция уже выполняется','Another operation is in progress'],
    ['Подготовка','Preparing'],
    ['LAN IPv4 недоступен','No LAN IPv4 address available']
]);
const updateMessages=new Map([
    ['Checking the signed update feed','Проверяю подписанный источник обновлений…'],
    ['Downloading the signed application package','Загружаю подписанный пакет приложения…'],
    ['Updating the LuCI application','Обновляю приложение LuCI…'],
    ['Cannot identify the installed package.','Не удалось определить версию приложения.'],
    ['Invalid update metadata.','Некорректные данные обновления.'],
    ['The feed is older than this installation. Try again later.','В источнике более старая версия. Повторите проверку позже.'],
    ['Choose a managed bundle in Core first.','Сначала выберите набор протоколов во вкладке «Ядро».'],
    ['No matching core in the signed catalog.','В подписанном каталоге нет подходящего ядра.'],
    ['Could not download the update. Check internet access and try again.','Ошибка загрузки. Проверьте подключение к интернету и повторите попытку.'],
    ['The update signature is invalid. No updates were installed.','Подпись не прошла проверку. Обновления не установлены.'],
    ['A previous core backup needs attention.','Найдена резервная копия ядра после прерванного обновления.'],
    ['Not enough temporary memory. The installed core was kept.','Недостаточно временной памяти. Установленное ядро сохранено.'],
    ['Could not replace the core. Restoring the previous version.','Не удалось заменить ядро. Возвращаем прежнюю версию.'],
    ['Stop Concord before replacing an unrecognized core.','Остановите Concord перед заменой неизвестной сборки ядра.'],
    ['Rollback download failed. Reinstall the previous bundle from Core.','Не удалось скачать прежнюю сборку. Переустановите её на вкладке «Ядро».'],
    ['Cannot preserve the installed core.','Не удалось сохранить установленное ядро.'],
    ['The APK signature is invalid.','Подпись APK не прошла проверку.'],
    ['IPK checksum mismatch.','Контрольная сумма IPK не совпадает.'],
    ['The package manager did not install the requested version.','Менеджер пакетов не установил нужную версию.'],
    ['The app was updated. The core update failed.','Приложение обновлено. Ядро обновить не удалось.']
]);
function serviceText(text) {
    if (locale==='ru') return text.split('\n').map(line=>updateMessages.get(line)||line).join('\n');
    return text.split('\n').map(line=>serviceMessages.get(line) || line
        .replace(/^Повтор параметра (cc-\S+)$/, 'Duplicate parameter $1')
        .replace(/^Мало места\. Для установки нужно (\d+) КиБ\.$/, 'Not enough space. Installation requires $1 KiB.')
        .replace(/^Загружаю и проверяю ядро \((\d+) КиБ\)$/, 'Downloading and verifying the core ($1 KiB)')
        .replace(/^GitHub недоступен\. Установлено (.*)$/, 'GitHub unavailable. Installed version $1')
        .replace(/^Архитектура ELF не совпадает с прошивкой (.*)$/, 'ELF architecture does not match firmware $1')
    ).join('\n');
}

export default function createApp(L,E,fs,rpc,ui,refresh) {
async function call(...args) {
    const res = await fs.exec(helper, args);
    if (res.code !== 0) throw new Error(serviceText(res.stderr || res.stdout || tr('The command failed','Команда не выполнена')));
    return (res.stdout || '').trim();
}

const read = file => L.resolveDefault(fs.read(base + file), '');
async function readProfile() {
    try { return await fs.read(base+'profile.yaml'); }
    catch (_) { return readPages('profile-page'); }
}
async function readPages(action,...args) {
    const decoder=new TextDecoder();
    let data='';
    for (let page=0;;page++) {
        const hex=await call(action,String(page),...args);
        if (!hex) break;
        if (hex.length%2 || /[^0-9a-f]/i.test(hex)) throw new Error(tr('Could not read the profile.','Ошибка чтения профиля.'));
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
const mib = n => (n / 1048576).toFixed(1) + tr(' MiB',' МиБ');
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

return {
    load: () => Promise.all([call('status'), read('build'), read('mode'), readProfile(), call('catalog')]),
    render([raw, build, mode, profile, catalog],updated) {
        const info = JSON.parse(raw);
        const supported = Object.hasOwn(architectures, info.arch);
        const root = E('div', {class:'cc'});
        const more=(title,...nodes)=>E('details',{class:'cc-more'},[E('summary',{},title),...nodes]);
        const help=(...items)=>more(tr('What do these options do?','Как работают эти параметры?'),
            ...items.map(([name,detail])=>E('p',{},[E('strong',{},name+' '),document.createTextNode(detail)])));
        const main = E('div', {class:'cc-panel'});
        const feedback = E('div', {role:'status',class:'cc-status'});
        const notify = (text, error) => {
            feedback.textContent = text;
            if (error || root.inert) feedback.scrollIntoView({block:'nearest'});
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
            main.dataset.tab=tab;
            main.replaceChildren(E('h3', {}, title), ...nodes);
        }
        async function action(...args) {
            notify(tr('Working…','Выполняю…'));
            root.inert = true;
            try {
                // A missing launch response is ambiguous. Poll only our job and
                // never replay an operation that might already be running.
                let launchError;
                const job=args.length?Array.from(crypto.getRandomValues(new Uint8Array(16)),
                    byte=>byte.toString(16).padStart(2,'0')).join(''):'';
                if (job) {
                    try { await call('launch','--job',job,...args); }
                    catch (e) { launchError=e; }
                }
                let retries=0;
                for (;;) {
                    await new Promise(done => setTimeout(done, 1200));
                    let reply;
                    try { reply=job?await call('progress',job):await call('progress'); retries=0; }
                    catch (e) {
                        if (++retries>3) throw e;
                        notify(tr('Reconnecting to LuCI…','Восстанавливаю связь с LuCI…')); continue;
                    }
                    const [code,...lines]=reply.split('\n');
                    if (code==='stale') throw launchError||new Error(tr('Another operation started. Refresh LuCI.',
                        'Началась другая операция. Обновите LuCI.'));
                    const detail = serviceText(lines.join('\n'));
                    if (code === 'busy') {
                        const stage={
                            'server-tools':tr('Installing SSH tools…','Установка компонентов SSH…'),
                            'server-prepare':tr('Checking the SSH host key…','Проверка ключа SSH…'),
                            'server-deploy':tr('Checking the VPS, downloading and starting Concord…','Проверка VPS, загрузка и запуск Concord…'),
                            'server-apply':tr('Checking HTTPS through the selected route…','Проверка HTTPS по выбранному маршруту…')
                        };
                        notify(stage[args[0]]||detail); continue;
                    }
                    if (code !== '0') throw new Error(detail || tr('The operation failed. Check the log.','Не удалось выполнить операцию. Проверьте журнал.'));
                    // A tab opened mid-upgrade resumes polling without the original arguments.
                    if (!args.length && /^\{"app":(true|false),"core":(true|false)\}$/.test(detail)) {
                        const reply=JSON.parse(detail);
                        if (reply.app||reply.core) return await showUpdate(reply);
                    }
                    if (args[0]==='dashboard') { notify(''); return; }
                    if (args[0]?.startsWith('update-') || ['server-prepare','server-tools','server-deploy'].includes(args[0])) {
                        notify('');
                        return JSON.parse(detail);
                    }
                    if (['apply','reload'].includes(args[0]) && detail && detail !== '{"warnings":[]}') {
                        ui.showModal(tr('Profile applied','Профиль применён'), [E('pre', {style:'white-space:pre-wrap'}, document.createTextNode(detail)),
                            button(tr('Continue','Продолжить'), () => location.reload(), true)]);
                    } else {
                        if (args[0]==='server-apply'||args[0]==='server-remove') {
                            try { sessionStorage.setItem('concord-clash.servers','1'); } catch (_) {}
                        }
                        location.reload();
                    }
                    return;
                }
            } finally { root.inert = false; }
        }
        const summary = E('div', {class:'cc-head'});
        const languagePicker=E('select',{class:'cc-language','aria-label':'Language / Язык'},[
            E('option',{value:'en'},'English'),E('option',{value:'ru'},'Русский')
        ]);
        languagePicker.value=locale;
        const setupTools=E('div',{class:'cc-row cc-tools'});
        const setupUpdates=E('div',{class:'cc-setup-updates'});
        function header() {
            root.lang=locale;
            summary.replaceChildren(
                E('div',{},[E('h2',{},'Concord Clash'),para(info.firmware+tr(' · Free space ',' · Свободно ')+mib(info.free*1024))]),
                E('span',{class:info.running?'cc-on':'cc-off'}, info.running ? tr('● Running','● Работает') :
                    info.installed ? (profile?tr('Stopped','Остановлен'):tr('Core ready','Ядро установлено')) : tr('No core installed','Ядро не установлено')),
                languagePicker);
            nav.replaceChildren();
            nav.setAttribute('aria-label',tr('Concord Clash sections','Разделы Concord Clash'));
            if (profile && info.installed) {
                const labels={home:tr('Overview','Обзор'),servers:tr('Servers','Серверы'),lists:tr('Lists','Списки'),settings:tr('Settings','Настройки'),
                    subscription:tr('Subscription','Подписка'),yaml:'YAML',kernel:tr('Core','Ядро'),logs:tr('Log','Журнал')};
                for (const [id,label] of Object.entries(labels)) {
                    const b=button(label,()=>navigate(id));
                    b.dataset.page=id;
                    b.className='cc-tab'+(id===tab?' cc-current':'');
                    b.setAttribute('aria-current',id===tab?'page':'false');
                    nav.append(b);
                }
            } else if (!profile) {
                setupUpdates.replaceChildren(more(tr('App and core updates','Обновление приложения и ядра'),updates()));
                setupTools.replaceChildren(button(tr('Log','Журнал'),()=>navigate('logs')),
                    button(tr('Refresh status','Обновить статус'),()=>{
                        if (!dirty || window.confirm(tr('Discard the setup draft?','Отменить изменения в мастере?'))) location.reload();
                    }));
            }
            if (dirty) pending.textContent=tr('Unsaved changes','Есть несохранённые изменения');
        }
        languagePicker.onchange=async()=>{
            const previous=locale;
            locale=languagePicker.value;
            languagePicker.disabled=true;
            try {
                if (tab==='server') {
                    if (!window.confirm(tr('Restart VPS setup in the new language? The current form will close.',
                        'Начать настройку VPS заново на другом языке? Текущая форма закроется.'))) {
                        locale=languagePicker.value=previous;
                        return;
                    }
                    await openServer();
                } else if (tab==='subscription') {
                    // Translation must never submit a link or prompt to replace a custom profile.
                    await navigate(tab,main.querySelector('input[type=password]').value);
                } else await navigate(tab);
                header();
                try { localStorage.setItem(languageKey,locale); } catch (_) {}
            } catch (e) {
                locale=languagePicker.value=previous;
                notify(e.message,true);
            } finally { languagePicker.disabled=false; }
        };
        const [active, installedFormat] = info.installed ? build.trim().split(' ') : [];
        const formatName = packing => packing === 'raw' ? tr('Uncompressed','Без UPX') : 'UPX';
        let choice=Object.hasOwn(bundles(),active)?active:'popular', override=null;
        function chooseCore() {
            const categories=bundles();
            const cards = [];
            const detail = E('p', {role:'status', style:'white-space:pre-line'});
            const upx = E('input', {type:'checkbox', name:'cc-upx'});
            const automatic = button(tr('Use automatic selection','Автовыбор'), () => { override = null; select(choice); });
            const install = button(tr('Install core','Установить ядро'), () => { if (!dirty || window.confirm(tr('Installation will discard unsaved changes. Continue?','Установка сбросит несохранённые изменения. Продолжить?'))) return action('install', choice, override || 'auto'); }, true);
            upx.onchange = () => { override = upx.checked ? 'upx' : 'raw'; select(choice); };
            function select(id) {
                choice = id;
                let file;
                for (const [key, radio, label, size] of cards) {
                    radio.checked = key === id;
                    label.classList.toggle('cc-selected', radio.checked);
                    const candidate = coreChoice(catalog, info.arch, key, info.free, override, info);
                    size.textContent = candidate ? mib(candidate.bytes) : tr('Unavailable','Недоступно');
                    if (radio.checked) file = candidate;
                }
                upx.checked = file?.packing === 'upx';
                upx.disabled = !file?.canSwitch;
                automatic.style.display = file?.canSwitch && override ? '' : 'none';
                install.disabled = !file || file.missing > 0;
                install.textContent = tr('Install ','Установить ') + categories[id][0];
                if (!file) {
                    detail.textContent = tr('No build is available for this firmware.','Для этой прошивки нет сборки в каталоге.');
                    return;
                }
                const message = [architectures[info.arch] + ' · ' + formatName(file.packing) + ' · ' + mib(file.bytes)];
                if (!file.canSwitch) message.push(tr('This architecture supports only one format.','Для этой архитектуры доступен только один формат.'));
                else if (!override && upx.checked) message.push(tr('UPX selected automatically because space is limited.','UPX выбран автоматически. Для несжатого ядра мало места.'));
                if (file.staged) message.push(tr('Keep the power and internet connected. On low-memory routers, recovery may need to download the previous core again.',
                    'Не отключайте питание и интернет. При нехватке ОЗУ для отката может понадобиться повторное скачивание прежнего ядра.'));
                if (file.missing) {
                    const shortfall = file.missing < 1024 ? file.missing + tr(' KiB',' КиБ') : (Math.ceil(file.missing * 10 / 1024) / 10) + tr(' MiB',' МиБ');
                    message.push(tr('You need another ','Не хватает ') + shortfall + tr(' including the 1 MiB reserve.',' с учётом запаса 1 МиБ.'));
                } else message.push(tr('The size check leaves 1 MiB free.','При проверке места учитывается запас 1 МиБ.'));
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
            const compression=more(tr('Storage and UPX','Память и сжатие UPX'),
                para(tr('Automatic selection uses the uncompressed core when it fits. UPX saves flash space. The core is unpacked in memory at startup.',
                    'Если места хватает, мастер выберет обычное ядро. UPX экономит место на флеш-памяти и распаковывает ядро в память при запуске.')),
                row(E('label',{class:'cc-upx'},[upx,tr('Use UPX compression','Использовать сжатие UPX')]),automatic));
            compression.open=!!override;
            show(info.installed ? tr('Change core','Сменить ядро') : tr('1 of 2 · Choose a core','1 из 2 · Выберите ядро'),
                para(tr('Choose a bundle that covers your subscription. The wizard has already detected your processor.',
                    'Выберите набор с протоколами вашей подписки. Мастер уже определил процессор роутера.')),
                list,compression,detail,row(install,...(info.installed?[button(tr('Back','Назад'),()=>navigate('home'))]:[])));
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
        const destination=t=>t==='DIRECT'?tr('Bypass · DIRECT','Напрямую · DIRECT'):t==='REJECT'?tr('Block · REJECT','Заблокировать · REJECT'):t;
        let flush=()=>{};
        const nav=E('nav',{class:'cc-nav','aria-label':tr('Concord Clash sections','Разделы Concord Clash')});
        const pending=E('span',{class:'cc-pending'});
        function changed() {
            if (tab!=='lists') listsOnly=false;
            dirty=true;
            pending.textContent=tr('Unsaved changes','Есть несохранённые изменения');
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
            if (tab==='subscription' && !main.querySelector('input[type=password]').value.trim()) throw new Error(tr('Paste an HTTPS subscription URL.','Вставьте HTTPS-ссылку на подписку.'));
            if (!draft.trim()) throw new Error(tr('The profile is empty.','Профиль пуст.'));
            if (!window.CCYaml) await loadScript('/luci-static/resources/view/concord-clash/yaml.js');
            if (tab==='yaml') {
                const config=parseProfile(draft).toJS({maxAliasCount:100});
                if (config.tun?.enable && coverage==='local') throw new Error(tr('Enable LAN capture before importing a TUN profile.','Включите LAN перед импортом профиля с TUN.'));
                if (config.tun?.enable && coverage==='lan') coverage='tun';
                if (config.tun?.enable && (config.tun.device!=='cc-tun' || config.tun['auto-route']!==false || config.tun['auto-redirect']))
                    throw new Error(tr('For TUN, set device: cc-tun, auto-route: false and auto-redirect: false.','Для TUN укажите device: cc-tun, auto-route: false и auto-redirect: false.'));
                if (!config.tun?.enable && ['mixed','tun'].includes(coverage)) coverage='lan';
            }
            const oldNetwork=networkSignature(profile);
            const sameNetwork=oldNetwork===networkSignature(draft) && coverage===mode.trim();
            const hot=info.running && sameNetwork && (forceReload || (dirty && listsOnly));
            if (forceReload && !hot) throw new Error(tr('Use “Save and apply” to change network settings, logging or your subscription.','Для смены сети, журналирования или подписки нажмите «Сохранить и применить».'));
            if (['mixed','tun'].includes(coverage) && !info.tun) throw new Error(tr('Install kmod-tun in Settings.','Установите kmod-tun в настройках.'));

            if (!hot && coverage!=='local' && !window.confirm(tr('Apply to LAN devices? Restarting may briefly interrupt their connections.','Применить изменения к устройствам LAN? При перезапуске возможен краткий перерыв.'))) return;
            const current=await readProfile();
            if (current!==profile) throw new Error(tr('The profile changed in another tab. Copy your edits before reloading.','Профиль был изменён в другой вкладке. Скопируйте свои изменения перед обновлением страницы.'));
            await ensureFiles();
            if (originalFiles!==await readPages('lists-page')) throw new Error(tr('List files changed. Reload the page.','Файлы списков изменились. Обновите страницу.'));
            await writeProfile(packLists(draft,files));
            await action(hot?'reload':'apply',coverage);
        }
        function footer() {
            return row(button(tr('Save and apply','Сохранить и применить'),applyDraft,true),
                ...(tab==='yaml' && info.running?[button(tr('Apply without restart','Применить без перезапуска'),()=>applyDraft(true))]:[]),
                button(tr('Discard changes','Отменить изменения'),()=>{
                    if (!dirty || window.confirm(tr('Discard all profile changes?','Отменить все изменения в профиле?'))) location.reload();
                }),pending);
        }
        function coverageFields() {
            const local=E('input',{type:'radio',name:'coverage'}),lan=E('input',{type:'radio',name:'coverage'});
            local.checked=coverage!=='lan'; lan.checked=!local.checked;
            local.onchange=()=>{coverage='local';changed();};
            lan.onchange=()=>{coverage='lan';changed();};
            const option=(input,title,description)=>E('label',{class:'cc-coverage'},[
                input,E('strong',{},title),E('span',{},description)
            ]);
            return [E('strong',{},tr('Which devices should use Concord?','Какие устройства подключить?')),
                E('div',{class:'cc-choices'},[
                    option(local,tr('Router only','Только роутер'),
                        tr('Local apps can use HTTP/SOCKS5 at 127.0.0.1:7890. Phones and computers keep their current connection.',
                            'Для программ на роутере доступен HTTP/SOCKS5 на 127.0.0.1:7890. Телефоны и компьютеры продолжат работать как раньше.')),
                    option(lan,tr('Wi-Fi and wired devices','Устройства Wi-Fi и LAN'),
                        tr('Route IPv4 traffic from connected devices automatically. Local addresses, DNS and IPv6 bypass Concord by default.',
                            'Роутер автоматически направит IPv4-трафик подключённых устройств через Concord. Локальные адреса, DNS и IPv6 по умолчанию идут напрямую.'))
                ])];
        }
        async function modelForDraft() {
            if (!window.CCYaml) await loadScript('/luci-static/resources/view/concord-clash/yaml.js');
            await ensureFiles();
            return profileModel(draft,files,info.lan,coverage);
        }
        function drawLists(m) {
            const box=E('div',{class:'cc-lists'});
            const filters=E('input',{type:'search',placeholder:tr('Find a list or domain','Поиск по названию или домену'),'aria-label':tr('Find a list','Найти список')});
            let opened=null;
            const refresh=()=>{
                box.replaceChildren();
                const query=filters.value.trim().toLowerCase();
                const movable=m.lists.filter(l=>l.managed);
                for (const l of m.lists) {
                    if (query && opened!==l && !(l.name+' '+l.text).toLowerCase().includes(query)) continue;

                    const item=E('div',{class:'cc-list'});
                    const head=E('div',{class:'cc-list-head'});
                    const title=E('strong'),meta=para(''),path=E('span',{class:'cc-path'});
                    const summary=()=>{
                        title.textContent=l.name||tr('New list','Новый список');
                        path.textContent='./lst/'+(l.name||tr('name','имя'))+'.txt';
                        const kind=l.kind==='domain'?tr('Domains','Домены'):l.kind==='ipcidr'?tr('IP networks','IP-сети'):l.kind;
                        meta.textContent=kind+' · '+(l.editable?tr('Entries: ','Записей: ')+l.text.split('\n').filter(v=>v.trim()&&!v.trim().startsWith('#')).length:l.source);
                    };
                    summary();
                    head.append(E('div',{},[title,meta]));
                    if (l.locked) head.append(E('p',{class:'cc-locked'},tr('Multiple rules · edit in YAML','Несколько правил · измените в YAML')));
                    else {
                        head.append(routeSelect(m,l.target,v=>{l.target=v;changed();}),
                            toggle(tr('Enabled','Активен'),l.enabled,v=>{l.enabled=v;changed();}));
                        if (l.editable) head.append(button(opened===l?tr('Collapse','Свернуть'):tr('Edit','Изменить'),()=>{
                            opened=opened===l?null:l;refresh();
                        }));
                    }
                    item.append(head);
                    if (opened===l) {
                        if (l.managed) {
                            const name=E('input',{type:'text',placeholder:tr('For example, work','Например, work'),maxlength:'60'});
                            name.value=l.name;
                            name.oninput=()=>{l.name=name.value;summary();changed();};
                            item.append(field(tr('List name','Название списка'),name),path);
                        }
                        const area=E('textarea',{rows:'8',spellcheck:'false',placeholder:l.kind==='domain'?'example.org\n=one.example.org':'192.0.2.0/24\n203.0.113.8'});
                        area.value=l.text;
                        area.oninput=()=>{l.text=area.value;summary();changed();};
                        item.append(field(l.kind==='domain'?tr('Domains · one per line','Домены · по одному в строке'):tr('IPv4 addresses or CIDR networks · one per line','IPv4 или подсеть CIDR · по одному в строке'),area),
                            para(l.kind==='domain'?tr('example.org and +.example.org include subdomains. Use =example.org for an exact match.','example.org и +.example.org включают поддомены. =example.org совпадает только с этим именем.'):tr('Individual addresses are saved as /32.','Одиночные адреса сохраняются как /32.')));
                        const file=E('input',{type:'file',accept:'.txt,text/plain'});
                        file.onchange=async()=>{
                            const f=file.files[0]; if (!f) return;
                            try {
                                const extra=await f.text();
                                listLines(l.kind,extra);
                                area.value=[area.value.trim(),extra.trim()].filter(Boolean).join('\n');
                                area.oninput(); notify(tr('Entries added to the draft.','Записи добавлены в черновик.'));
                            } catch(e) {notify(e.message,true);}
                        };
                        item.append(field(tr('Import entries from TXT','Добавить записи из TXT'),file));
                        const controls=row(button(tr('Done','Готово'),()=>{m.serialize();opened=null;refresh();notify(tr('List added to the draft. Click “Save and apply”.','Список в черновике. Нажмите «Сохранить и применить».'));},true));
                        if (l.managed) {
                            const index=movable.indexOf(l);
                            const move=delta=>{
                                const i=m.lists.indexOf(l), j=m.lists.indexOf(movable[index+delta]);
                                [m.lists[i],m.lists[j]]=[m.lists[j],m.lists[i]];
                                changed();refresh();
                            };
                            if (index>0) controls.append(button(tr('Move up','Выше'),()=>move(-1)));
                            if (index<movable.length-1) controls.append(button(tr('Move down','Ниже'),()=>move(1)));
                            controls.append(button(tr('Delete','Удалить'),()=>{
                                if (l.text && !window.confirm(tr('Delete this list and its rule?','Удалить список и его правило?'))) return;
                                m.lists.splice(m.lists.indexOf(l),1);opened=null;changed();refresh();
                            }));
                        }
                        item.append(controls);
                    }
                    box.append(item);
                }
                if (!box.childNodes.length) box.append(para(query?tr('No matching lists.','Списки не найдены.'):tr('No lists yet. Add domains or IP networks and choose where their traffic goes.','Пока нет списков. Добавьте домены или IP-сети и выберите маршрут.')));
            };
            const add=kind=>{
                if (opened) m.serialize();
                filters.value='';
                opened={kind,name:'',text:'',target:m.targets[0],editable:true,enabled:true,managed:true};
                m.lists.unshift(opened);changed();refresh();
                box.querySelector('input[type=text]').focus();
            };
            filters.oninput=refresh;
            show(tr('Lists and routes','Списки и маршруты'),para(tr('Concord checks lists from top to bottom. The first match wins. New lists come before profile rules. Disabled lists stay in YAML.','Списки хранятся в ./lst/*.txt. Срабатывает первое совпадение. Новые списки стоят перед правилами профиля. Отключённые списки остаются в YAML.')),
                more(tr('How to choose a route','Как выбрать маршрут'),
                    para(tr('Select a group to use its active server, DIRECT to bypass the proxy or REJECT to block the matching sites. MATCH applies to traffic left over after all rules.',
                        'Выберите группу для выхода через её активный сервер, DIRECT для прямого подключения или REJECT для блокировки. MATCH задаёт маршрут, когда ни одно правило не подошло.')),
                    para(tr('Example: add example.org to a domain list and select DIRECT to open it and its subdomains without a proxy. Save and apply when done.',
                        'Например, добавьте example.org в список доменов и выберите DIRECT. Сайт и его поддомены откроются напрямую после сохранения и применения.'))),
                ...(m.mode==='rule'?[]:[para(tr('Choose Rules in Settings to use lists.','Переключите режим на «По правилам» в настройках, чтобы списки работали.'))]),
                row(button(tr('+ Domains','+ Домены'),()=>add('domain'),true),button(tr('+ IP networks','+ IP-сети'),()=>add('ipcidr')),filters),
                box,field(tr('Other traffic · MATCH','Остальной трафик · MATCH'),select([['',tr('No final rule','Без завершающего правила')],...[...new Set([...m.targets,m.fallback])].filter(Boolean).map(t=>[t,destination(t)])],m.fallback,v=>{m.fallback=v;changed();})),
                footer());
            refresh();
        }
        async function settings(m,version) {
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
            const transport=select([['local',tr('Router only','Только на роутере')],['lan','LAN · TPROXY'],['tun','LAN · TUN'],
                ['mixed',tr('LAN · TCP via TPROXY, UDP via TUN','LAN · TCP через TPROXY, UDP через TUN')]],s.transport,v=>{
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
                    E('strong',{},exclude?tr('Excluded interfaces','Исключённые интерфейсы'):tr('LAN interfaces','Интерфейсы LAN')),
                    row(...(exclude?[toggle(tr('Detect WAN','Авто WAN'),current.has('@wan'),v=>change('@wan',v))]:[]),
                        ...devices.map(d=>toggle(d,current.has(d),v=>change(d,v)))));
                deviceHint.textContent=exclude?tr('Exclude all external interfaces. Automatic selection requires a WAN interface.','Исключите все внешние интерфейсы. Автоматический режим требует WAN.'):
                    (s.iface?tr('Only selected interfaces are captured.','Трафик перехватывается только на отмеченных интерфейсах.'):tr('Leave all unchecked to detect the LAN interface automatically.','Если ничего не выбрано, Concord определит интерфейс LAN автоматически.'));
            }
            function drawNet() {
                net.replaceChildren();
                if (s.transport==='local') {net.append(para(tr('HTTP/SOCKS5 · 127.0.0.1:7890. LAN devices are unaffected.','HTTP/SOCKS5 · 127.0.0.1:7890. Перехват LAN отключён.')));return;}
                if (s.transport!=='lan') {
                    net.append(field(tr('MTU · Concord network stack','MTU · стек Concord'),input('mtu','number')));
                    if (!info.tun) net.append(para(tr('Install kmod-tun from your firmware feed. Reopen Settings after installation.','Нужен модуль kmod-tun из репозитория прошивки. После установки откройте настройки снова.')),
                        button(tr('Install kmod-tun','Установить kmod-tun'),()=>{if (window.confirm(tr('Install the OpenWrt module? Unsaved edits will be lost.','Установить модуль OpenWrt? Черновик настроек будет сброшен.'))) return action('install-tun');}));
                }
                net.append(E('div',{class:'cc-interfaces'},[grid(field(tr('Incoming interfaces','Входные интерфейсы'),select([['include',tr('Only selected','Только выбранные')],['exclude',tr('All except selected','Все, кроме выбранных')]],
                    s.exclude?'exclude':'include',v=>{s.iface='';s.exclude=v==='exclude'?'@wan':'';changed();drawDevices();})),deviceBox),deviceHint]));
                drawDevices();
            }
            function drawDns() {
                dns.replaceChildren();
                if (s.transport==='local') return;
                dns.append(switchField(tr('Enable Fake-IP for LAN','Включить Fake-IP для LAN'),s.fake,v=>{update('fake')(v);drawDns();}));
                if (!s.fake) return;
                dns.append(para(tr('Captures DNS over TCP/UDP port 53 on the selected interfaces. Keeps dnsmasq settings. Private DNS can bypass capture.','Перехват DNS по TCP/UDP 53 для выбранных интерфейсов. Настройки dnsmasq сохраняются. Частный DNS браузера может обходить перехват.')),
                    grid(field(tr('Fake-IP range','Диапазон Fake-IP'),input('range')),field(tr('Fake-IP filter','Фильтр Fake-IP'),select([['blacklist',tr('Real addresses for listed domains','Реальные IP для списка')],['whitelist',tr('Fake-IP only for listed domains','Fake-IP только для списка')],['rule',tr('Rules','По правилам')]],s.dnsMode,v=>{
                        if (v==='rule' && s.dnsMode!=='rule') s.dnsFilter=linesForRules(s.dnsFilter);
                        else if (s.dnsMode==='rule' && v!=='rule') s.dnsFilter=s.dnsFilter.split('\n').filter(r=>r.startsWith('DOMAIN-SUFFIX,')).map(r=>'+.'+r.split(',')[1]).join('\n');
                        update('dnsMode')(v);drawDns();
                    }))),
                    field(s.dnsMode==='rule'?tr('DNS rules · e.g. MATCH,fake-ip','Правила DNS · например MATCH,fake-ip'):tr('Filter domains · one per line','Домены фильтра · по одному в строке'),multi('dnsFilter')),
                    field(tr('DNS servers · one per line','DNS-серверы · по одному в строке'),multi('resolvers',2)),
                    switchField(tr('Capture only the Fake-IP range and specified IP networks','Перехватывать только диапазон Fake-IP и указанные IP-сети'),s.only,v=>{update('only')(v);drawDns();}));
                if (s.only) dns.append(para(tr('Other real addresses bypass Concord. Remote MRS files are excluded from automatic collection.','Остальные реальные IP обходят Concord. Удалённые MRS не входят в автосбор.')),
                    switchField(tr('Include active local IP lists routed anywhere except DIRECT','Добавлять активные локальные IP-списки с маршрутом кроме DIRECT'),s.auto,update('auto')),
                    field(tr('Extra networks · fakeip-whitelist-ipcidr.txt','Дополнительные сети · fakeip-whitelist-ipcidr.txt'),multi('extra')));
                dns.append(help(
                    [tr('Range.','Диапазон.'),tr('Keep the default pool of temporary IPs unless it overlaps with a local network.',
                        'Оставьте исходный диапазон временных адресов, если он не пересекается с локальными сетями.')],
                    [tr('Filter.','Фильтр.'),tr('Use real addresses for local names or select only the domains that need Fake-IP. Rules mode checks DNS rules in order.',
                        'Для локальных имён оставьте реальные адреса или перечислите только домены, которым нужен Fake-IP. В режиме «По правилам» важен порядок правил DNS.')],
                    ['DNS.',tr('The default resolver is your router. Enter one upstream resolver per line to replace it.',
                        'По умолчанию запросы обрабатывает DNS роутера. Для замены укажите по одному серверу в строке.')],
                    [tr('Restricted capture.','Ограниченный перехват.'),tr('This bypasses all other IPs. Add individual addresses or networks such as 192.0.2.0/24 for services without a domain.',
                        'Остальные IP пойдут напрямую. Для сервисов без домена добавьте адреса или подсети, например 192.0.2.0/24.')]));
            }
            function linesForRules(text) {
                const action=s.dnsMode==='whitelist'?'fake-ip':'real-ip';
                return [...text.split('\n').filter(Boolean).map(d=>'DOMAIN-SUFFIX,'+d.replace(/^\+\./,'')+','+action),
                    'MATCH,'+(action==='real-ip'?'fake-ip':'real-ip')].join('\n');
            }
            drawNet();drawDns();
            const logLevel=select(['error','warning','info','debug'],s.level==='silent'?'info':s.level,update('level'));
            logLevel.disabled=s.level==='silent';
            const logging=group(tr('Log','Журнал'),
                E('div',{class:'cc-log-options'},[
                    switchField(tr('Record traffic','Записывать трафик'),s.level!=='silent',v=>{logLevel.disabled=!v;update('level')(v?logLevel.value:'silent');}),
                    field(tr('Log level','Уровень журнала'),logLevel)]),
                para(tr('Service errors remain available in logread when recording is off.','Ошибки службы доступны в logread даже при выключенной записи трафика.')));
            logging.append(help(
                [tr('Recording.','Запись.'),tr('Turn this off to stop collecting new connections. The Log tab can also clear older traffic entries.',
                    'Выключите запись, чтобы прекратить сбор новых соединений. Старые записи можно очистить во вкладке «Журнал».')],
                [tr('Level.','Уровень.'),tr('error shows failures. warning adds warnings. info also shows connections and routes. Use debug briefly for detailed diagnostics.',
                    'error показывает ошибки, warning добавляет предупреждения, info — соединения и маршруты. Включайте debug ненадолго для подробной диагностики.')]));
            const service=group(tr('Service and connections','Служба и соединения'),
                switchField(tr('Start when the router boots','Запускать при загрузке роутера'),s.boot,update('boot')),
                switchField(tr('Detect domains from TLS and HTTP','Определять домены по TLS и HTTP'),s.sniff,update('sniff')),
                switchField(tr('Block QUIC (UDP/443) in Rules mode','Блокировать QUIC (UDP/443) в режиме «По правилам»'),s.quic,update('quic')),
                switchField(tr('Connect to TCP addresses in parallel','Параллельное подключение TCP'),s.concurrent,update('concurrent')),
                switchField(tr('Unified latency measurement','Единый замер задержки'),s.delay,update('delay')));
            service.append(help(
                [tr('Start on boot.','Автозапуск.'),tr('Start Concord with the saved profile after a reboot.',
                    'После перезагрузки роутер запустит Concord с сохранённым профилем.')],
                ['TLS / HTTP.',tr('Read host names from the connection to match domain rules when only an IP is available.',
                    'Если известен только IP, Concord попробует получить имя сайта из соединения для проверки доменных правил.')],
                ['QUIC.',tr('Block UDP port 443 so compatible browsers retry over TCP. Some apps may stop working.',
                    'Блокирует UDP на порту 443, чтобы браузер повторил запрос по TCP. Некоторые приложения могут перестать работать.')],
                ['TCP.',tr('Try several resolved addresses in parallel and use the first successful connection.',
                    'Concord проверит несколько адресов одновременно и выберет первое успешное соединение.')],
                [tr('Unified latency.','Единый замер.'),tr('Use a consistent delay measurement to compare servers using different protocols.',
                    'Помогает сравнить задержку серверов с разными протоколами по общей методике.')]));
            const providers=group(tr('Subscriptions and rules','Подписки и правила'),
                switchField(tr('Store subscription and rule caches on flash','Хранить кэш подписок и правил на флеш-памяти'),s.persist,update('persist')));
            if (m.url) providers.append(field(tr('Subscription refresh interval in seconds','Обновление подписки · секунды'),input('interval','number')));
            if (m.providers) {
                const options=E('div',{class:'cc-stack'});
                function showHeaders() {
                    options.replaceChildren();
                    if (s.hwid) options.append(grid(field('User-Agent',input('agent')),field(tr('Device OS','ОС устройства'),input('os'))));
                }
                m.device=JSON.parse(await call('identity'));
                providers.append(switchField(tr('Send HWID to HTTP subscription providers','Отправлять HWID в HTTP-подписках'),s.hwid,v=>{update('hwid')(v);showHeaders();}),
                    para(tr('When enabled, each HTTP provider receives the device ID, model and OS version.','При включении каждому HTTP-провайдеру передаются идентификатор устройства, модель и версия ОС.')),options);
                showHeaders();
            }
            providers.append(help(
                [tr('Cache.','Кэш.'),tr('RAM avoids flash writes. Flash storage keeps cached downloads across reboots.',
                    'Кэш в оперативной памяти не расходует ресурс флеш-памяти. Кэш на флеш-памяти сохраняется при перезагрузке.')],
                ...(m.url?[[tr('Refresh.','Обновление.'),tr('3600 seconds is one hour. Follow the interval suggested by your provider.',
                    '3600 секунд — один час. Используйте интервал, рекомендованный провайдером.')]]:[]),
                ...(m.providers?[['HWID.',tr('Enable only if a trusted provider requires identification. User-Agent identifies the client and Device OS names its operating system.',
                    'Включайте только по требованию доверенного провайдера. User-Agent обозначает клиент, а поле ОС — операционную систему устройства.')]]:[])));
            if (version!==pageVersion) return;
            show(tr('Settings','Настройки'),E('div',{class:'cc-settings'},[
                grid(field(tr('Traffic capture','Перехват трафика'),transport),field(tr('Routing mode','Режим маршрутизации'),select([['rule',tr('Rules','По правилам')],['global',tr('Global','Глобальный')],['direct',tr('Direct','Напрямую')]],m.mode,v=>{m.mode=v;changed();}))),
                help(
                    [tr('Traffic capture.','Перехват трафика.'),tr(
                        'Router only exposes a local proxy. For phones and computers start with LAN · TPROXY. TUN uses a virtual network device. Mixed mode sends only UDP through TUN.',
                        'Локальный прокси работает на самом роутере. Для телефонов и компьютеров начните с LAN · TPROXY. TUN создаёт виртуальный интерфейс. В смешанном режиме через TUN идёт только UDP.')],
                    [tr('Routing.','Маршрутизация.'),tr(
                        'Rules uses your lists and profile rules. Global sends traffic to the selected global route. Direct bypasses the proxy.',
                        'В режиме «По правилам» действуют списки и правила профиля. В глобальном режиме для всего трафика используется выбранный маршрут. «Напрямую» отключает проксирование.')],
                    [tr('Interfaces.','Интерфейсы.'),tr(
                        'Choose the networks to capture, or exclude specific networks. Leave the default for a single home LAN. Never include your internet-facing WAN.',
                        'Укажите нужные сети или исключите отдельные интерфейсы. Для одной домашней сети оставьте автовыбор. Не включайте внешний интерфейс WAN.')],
                    ['MTU.',tr('The largest packet size for TUN. Keep the default unless your network requires a smaller value.',
                        'Максимальный размер пакета в TUN. Оставьте исходное значение, если сеть не требует меньшего размера.')],
                    ['Fake-IP.',tr('Returns temporary addresses so Concord can match requests to domains. Turn it on if domain rules miss sites that use a shared IP.',
                        'Выдаёт временные адреса, чтобы Concord мог определить домен запроса. Полезно, если несколько сайтов используют общий IP и правила по доменам не срабатывают.')]),
                net,dns,logging,service,providers
            ]),footer());
        }
        async function journal() {
            const pre=E('pre',{class:'cc-log',role:'log'},tr('Loading events…','Загружаю события…'));
            const filter=E('input',{type:'search',placeholder:tr('Domain, server or address','Домен, узел или адрес'),'aria-label':tr('Search log','Поиск по журналу')});
            const state=E('span');
            let records=[], live=true, level='';
            const draw=()=>{
                const stick=pre.scrollHeight-pre.scrollTop-pre.clientHeight<45;
                const visible=records.filter(r=>(!level||level===r.level)&&r.line.toLowerCase().includes(filter.value.toLowerCase()));
                pre.textContent=visible.map(r=>r.line).join('\n') || (records.length?tr('No matching entries.','Нет совпадений.'):
                    tr('No entries yet. Select info in Settings and open a site through Concord to see connections.','Нет записей. Для просмотра соединений выберите info в настройках и откройте сайт через Concord.'));
                if (stick) pre.scrollTop=pre.scrollHeight;
                state.textContent=visible.length+tr(' of ',' из ')+records.length;
            };
            const refresh=async()=>{
                const data=await call('logs');
                // LuCI access logs also contain the app URL. They are unrelated to proxy traffic.
                records=data.split('\n').filter(line=>line && !line.includes('luci: accepted login on /admin/services/concord-clash ')).map(line=>{
                    const match=line.match(/^(\d\d:\d\d:\d\d) (\{.*\})$/);
                    if (match) {
                        try {
                            const r=JSON.parse(match[2]);
                            return {level:r.type,line:match[1]+'  '+r.type.toUpperCase()+'  '+r.payload};
                        } catch (_) {}
                    }
                    return {level:'service',line:serviceText(line)};
                });
                draw();
            };
            filter.oninput=draw;
            show(tr('Log','Журнал'),...(!profile?[button(tr('Back to setup','Вернуться к настройке'),()=>navigate('home'))]:[]),E('div',{class:'cc-filters'},[filter,select([['',tr('All levels','Все уровни')],'debug','info','warning','error',['service',tr('Service','Служба')]],'',v=>{level=v;draw();})]),
                E('div',{class:'cc-row cc-log-actions'},[toggle(tr('Refresh every 2 seconds','Обновлять каждые 2 с'),true,v=>{live=v;}),state,button(tr('Refresh','Обновить'),refresh),
                    button(tr('Clear traffic log','Очистить журнал трафика'),async()=>{await call('clearlogs');await refresh();})]),pre,
                para(/^log-level: silent$/m.test(profile)?tr('Traffic recording is off in Settings. Earlier entries and service messages may still appear.','Сбор трафика отключён в настройках. Здесь могут оставаться старые записи и сообщения службы.'):tr('Recent events are kept in router memory. Choose the recording level in Settings.','Показаны последние события из памяти роутера. Уровень записи задаётся в настройках.')));
            const tick=async()=>{
                if (!pre.isConnected) return;
                if (live) {
                    try {await refresh();} catch (e) {state.textContent=e.message;}
                }
                if (pre.isConnected) setTimeout(tick,2000);
            };
            await tick();
        }
        let pageVersion=0;
        async function serverRoutes(withMembers=false){
            if (dirty) throw new Error(tr('Save or discard your draft first.','Сначала сохраните или отмените изменения.'));
            if (!window.CCYaml) await loadScript('/luci-static/resources/view/concord-clash/yaml.js');
            if (!window.CCRoutes) await loadScript('/luci-static/resources/view/concord-clash/routes.js?v=5');
            let live={};
            if (withMembers&&info.running&&profile.includes('proxy-providers')) {
                try {
                    live=JSON.parse(await readPages('providers-page')).providers||{};
                } catch (_) { /* Inline providers have a separate inventory. */ }
                await window.CCProviderHosts(profile,live,path=>readPages('provider-cache-page',path),
                    async()=>JSON.parse(await readPages('proxies-page')).proxies);
            }
            return window.CCRoutes(profile,tr,live);
        }
        async function applyRoute({text,target,provider},scope=mode.trim(),token='-') {
            if (await readProfile()!==profile) throw new Error(tr('Profile changed. Reload the page.','Профиль изменился. Обновите страницу.'));
            if (!profile && scope!=='local' && !window.confirm(tr('Apply to Wi-Fi and wired devices?','Применить для Wi-Fi и LAN?'))) return;
            await writeProfile(text);
            if (!target&&!provider) return action('server-remove',scope);
            const encoded=Array.from(new TextEncoder().encode(provider||target),b=>'%'+b.toString(16).padStart(2,'0').toUpperCase()).join('');
            try { await action('server-apply',scope,active,token,encoded,provider?'provider':'route'); }
            catch(e) {
                if (provider&&e.message.startsWith('CC_VERIFY')) throw new Error(tr('No nodes loaded. Check the URL and bundle. The previous profile was restored.',
                    'Узлы не загрузились. Проверьте ссылку и набор протоколов. Предыдущий профиль восстановлен.'));
                if (e.message.startsWith('CC_VERIFY')) throw new Error(tr('The new route failed its HTTPS test. The previous profile was restored. Check the ports and both protocols.',
                    'Новый маршрут не прошёл проверку HTTPS. Предыдущий профиль восстановлен. Проверьте порты и протоколы.'));
                throw e;
            }
        }
        async function openServer() {
            const version=++pageVersion;
            const routes=await serverRoutes();
            if (!window.CCServer) await loadScript('/luci-static/resources/view/concord-clash/server.js?v=3');
            if (version!==pageVersion) return;
            const from=tab==='server'?(profile?'servers':'subscription'):tab;
            tab='server';
            flush=()=>{};
            await window.CCServer({E,tr,call,action,show:(...args)=>{if(version===pageVersion) show(...args);},field,row,para,more,select,toggle,button,active,profile,mode,apply:applyRoute,routes,
                reopen:openServer,writeSecret:text=>fs.write('/tmp/concord-clash/server-input',text,384),
                back:()=>navigate(from)});
        }
        const serverButton=()=>button(tr('Set up your VPS','Настроить свой VPS'),openServer);
        async function navigate(id, pendingLink) {
            if (pendingLink===undefined) flush();
            const version=++pageVersion;
            const routes=id==='servers'?await serverRoutes(true):null;
            const m=['lists','settings','subscription'].includes(id) && draft ? await modelForDraft() : null;
            if (version!==pageVersion) return;
            if (!m && ['lists','settings'].includes(id)) throw new Error(tr('Paste a YAML profile or discard your changes.','Вставьте YAML или отмените изменения.'));
            if (editor) { editor.destroy(); editor=null; }
            tab=id;
            for (const el of nav.children) {
                el.classList.toggle('cc-current',el.dataset.page===id);
                el.setAttribute('aria-current',el.dataset.page===id?'page':'false');
            }
            flush=()=>{};
            const original=draft;
            if (id==='servers') return window.CCServerList({E,tr,show,field,row,para,more,select,button,routes,openServer,refresh:()=>navigate('servers'),reloadRoutes:()=>serverRoutes(true),apply:applyRoute});
            if (id==='home') return home();
            if (id==='kernel') return chooseCore();
            if (id==='logs') return journal();
            if (id==='yaml') {
                const yaml=E('div',{id:'editor'});
                const fromYaml=()=>{
                    if (dirty && !window.confirm(tr('Leave the editor and return to the subscription link? Changes made here will be discarded.',
                        'Вернуться к ссылке подписки и отменить правки в редакторе?'))) return;
                    flush=()=>{};
                    draft=original;
                    return navigate('subscription');
                };
                show(tr('YAML editor','Редактор YAML'),para(tr('Find lists under rule-providers and routes under rules. Concord adds the ports and controller at startup.','Списки находятся в rule-providers, маршруты — в rules. Порты и контроллер добавляются при запуске.')),
                    more(tr('Before editing YAML','Перед правкой YAML'),
                        para(tr('Use the Subscription tab if you only have a link. This editor shows the whole profile, including private URLs. Do not share screenshots of it.',
                            'Если у вас только ссылка, откройте «Подписку». Здесь виден весь профиль, включая секретные ссылки. Не публикуйте снимки этого экрана.')),
                        para(tr('Remove external-controller, external-ui, secret, allow-lan, mixed-port and tproxy-port before importing. Save and apply validates the draft and restarts the service. Compatible rule edits can reload without a restart.',
                            'Перед импортом удалите external-controller, external-ui, secret, allow-lan, mixed-port и tproxy-port. Сохранение проверит черновик и перезапустит службу. Совместимые правки правил можно применить без перезапуска.'))),
                    yaml,
                    ...(!profile?coverageFields():[]),profile?footer():row(button(tr('Subscription','Подписка'),fromYaml),button(tr('Check and start','Проверить и запустить'),applyDraft,true)));
                if (!window.ace) await loadScript('/luci-static/resources/view/concord-clash/ace/ace.js');
                if (version!==pageVersion) return;
                await initializeAceEditor(draft||'mode: rule\nlog-level: info\nrules:\n  - MATCH,DIRECT\n');
                editor.session.on('change',changed);
                flush=()=>{ draft=editor.getValue(); };
            } else if (id==='subscription') {
                const link=E('input',{type:'password',autocomplete:'off',autocapitalize:'none',spellcheck:'false',inputmode:'url',placeholder:'https://…'});
                const dataUrl=m?.url||'';
                const custom=profile && !dataUrl;
                if (custom&&!window.CCRoutes) await loadScript('/luci-static/resources/view/concord-clash/routes.js?v=5');
                if (version!==pageVersion) return;
                link.value=pendingLink??dataUrl;
                link.oninput=changed;
                show(profile?tr('Subscription','Подписка'):tr('2 of 2 · Connect a subscription','2 из 2 · Подключите подписку'),
                    ...(!profile?[para('Concord · '+(bundles()[active]?.[0]||tr('Installed','Установлено'))+' · '+mib(info.size))]:[]),
                    para(m?.url?tr('Changing this link keeps your lists and settings.','При смене ссылки сохраняются списки и настройки.'):tr('Paste an HTTPS link to a Clash subscription. Its servers will appear in the Proxy group.','Вставьте HTTPS-ссылку на подписку Clash. Узлы появятся в группе Proxy.')),
                    ...(custom?[para(tr('Adding a subscription keeps your servers and rules. Choose its group in Lists or use individual nodes in Servers.',
                        'Серверы и правила сохранятся. Выберите группу подписки в «Списках» или отдельные узлы в «Серверах».'))]:[]),
                    field(tr('Subscription URL','Адрес подписки'),link),
                    ...(!profile?coverageFields():[
                        more(tr('Where do I find this link?','Где взять ссылку?'),
                            para(tr('Copy the Clash subscription URL from your provider. Keep it private. After saving, open MetaCubeXD from Overview to choose a server in the Proxy group.',
                                'Скопируйте у провайдера ссылку на подписку для Clash. Не передавайте её другим людям. После сохранения откройте MetaCubeXD из обзора и выберите сервер в группе Proxy.')))]),
                    profile ? footer() : row(button(tr('Check and start','Проверить и запустить'),applyDraft,true),
                        button(tr('YAML editor','Редактор YAML'),()=>navigate('yaml')),
                        button(tr('Change core','Сменить ядро'),()=>navigate('kernel'))),
                    row(serverButton()));
                flush=()=>{
                    if (!link.value.trim() && !dataUrl) {draft=original;return;}
                    if (dataUrl) {m.url=link.value.trim();draft=m.url===dataUrl && !m.migrate ? original : acceptModel(m);}
                    else if (link.value.trim()) {
                        const url=link.value.trim();
                        subscription(url);
                        draft=custom?window.CCRoutes(original,tr).attach('subscription',url).text:subscription(url);
                    }
                    else throw new Error(tr('Enter a subscription URL.','Вставьте ссылку на подписку.'));
                };
            } else if (m) {
                if (id==='lists') drawLists(m);
                if (m.migrate) { changed();notify(tr('Saving moves local cc-* lists to ./lst/*.txt and preserves their routes.','При сохранении локальные списки cc-* перейдут в ./lst/*.txt. Маршруты сохранятся.')); }
                if (id==='settings') await settings(m,version);
                if (version!==pageVersion) return;
                const snapshot=JSON.stringify(m);
                flush=()=>{
                    draft=m.migrate || JSON.stringify(m)!==snapshot ? acceptModel(m) : original;
                };
            }
        }
        // A check is explicit. Opening LuCI never contacts a release server.
        let installedVersions, checkedVersions;
        async function showUpdate(reply) {
            const result=reply.app&&reply.core?'all':reply.app?'app':'core';
            // Retry only read-only rendering. Never repeat the installation.
            async function reopen() {
                root.inert=true;
                notify(tr('Update installed. Opening Concord Clash…','Обновление установлено. Открываю Concord Clash…'));
                try { await refresh(root,result); }
                catch (_) {
                    notify(tr('Update installed. LuCI is still unavailable. ',
                        'Обновление установлено. LuCI пока недоступен. '),true);
                    feedback.append(button(tr('Reopen','Открыть снова'),reopen,true));
                } finally { root.inert=false; }
            }
            await reopen();
        }
        function updates() {
            const box=E('section',{class:'cc-updates','aria-label':tr('Updates','Обновления')});
            const current=E('div',{class:'cc-update-list'});
            const check=button(tr('Check for updates','Проверить обновления'),()=>start('check'));
            const both=button(tr('Update all','Обновить всё'),()=>start('all'),true);
            const buttons={app:button(tr('Update app','Обновить приложение'),()=>start('app')),
                core:button(tr('Update core','Обновить ядро'),()=>start('core'))};
            const report=E('p',{role:'status'});
            function draw([app,core,latest,latestCore,needsCore]) {
                const item=(id,title,installed,next,available)=>{
                    const name=E('strong',{},title);
                    const version=E('span',{},textNode(installed+(available?' → '+next:'')));
                    buttons[id].disabled=!!latest&&!available;
                    return E('div',{class:'cc-update-item'},[E('div',{},[name,version]),buttons[id]]);
                };
                const needsApp=latest && latest!==app;
                current.replaceChildren(item('app',tr('LuCI app','Приложение LuCI'),app,latest,needsApp));
                if (info.installed) current.append(item('core',tr('Concord core','Ядро Concord'),
                    core||tr('Version unknown','Версия не определена'),latestCore,needsCore));
                both.disabled=!!latest&&!needsApp&&!needsCore;
                if (latest) report.textContent=both.disabled?tr('Everything is up to date.','Установлены актуальные версии.'):
                    tr('Updates available. Choose an item or update both.','Есть обновления. Выберите компонент или обновите всё.');
            }
            async function start(which) {
                if (dirty && which!=='check')
                    throw new Error(tr('Save or discard your draft before updating.','Сохраните или отмените изменения перед обновлением.'));
                const reply=await action('update-'+which);
                if (which==='check') {
                    checkedVersions=reply;
                    draw(reply);
                    notify('');
                } else if (!reply.app&&!reply.core) {
                    notify('');
                    report.textContent=tr('No update needed for this selection.','Для выбранных компонентов обновлений нет.');
                } else {
                    await showUpdate(reply);
                }
            }
            const controls=row(check,...(info.installed?[both]:[]));
            box.append(E('h4',{},tr('Updates','Обновления')),current,controls,report,
                para(tr('Updates use the signed feed. Your profile, bundle and compression setting are kept. Keep the router powered on. On small routers the service may pause and rollback may need internet access.',
                    'Обновления из подписанного источника сохраняют профиль, набор протоколов и сжатие. Не выключайте питание. На маломощных роутерах возможна пауза в работе службы. Для отката может понадобиться интернет.')));
            if (!installedVersions) installedVersions=call('local-versions').then(JSON.parse);
            installedVersions.then(values=>draw(checkedVersions||values)).catch(e=>{
                installedVersions=null;
                report.textContent=e.message;
            });
            return box;
        }
        async function panel() {
            // Open synchronously so mobile browsers keep the user's click while
            // a small router extracts the bundled dashboard in the background.
            const popup=window.open('about:blank','_blank');
            if (!popup) throw new Error(tr('Allow pop-ups for LuCI to open MetaCubeXD.','Разрешите всплывающие окна для LuCI, чтобы открыть MetaCubeXD.'));
            popup.opener=null;
            popup.document.body.textContent=tr('Opening MetaCubeXD…','Открываю MetaCubeXD…');
            try {
                const secret = (await read('secret')).trim();
                if (!secret) throw new Error(tr('Cannot read the dashboard key.','Нет доступа к ключу панели.'));
                await action('dashboard');
                if (!popup.closed) popup.location.replace(dashboard(info.lan,secret));
            } catch (e) {
                popup.close();
                throw e;
            }
        }
        function home() {
            if (editor) { editor.destroy(); editor = null; }
            if (!supported) return show(tr('Unsupported architecture','Неподдерживаемая архитектура'),para(tr('No core is available for this firmware or processor. Check the architecture shown above.','Нет ядра для этой прошивки или процессора. Проверьте архитектуру выше.')));
            if (!info.installed) return chooseCore();
            if (!profile) return navigate('subscription');
            const local=mode.trim()==='local';
            const current=bundles()[active];
            const label=({lan:tr('LAN devices · TPROXY','Устройства LAN · TPROXY'),tun:tr('LAN devices · TUN','Устройства LAN · TUN'),
                mixed:tr('LAN devices · TCP TPROXY + UDP TUN','Устройства LAN · TCP TPROXY + UDP TUN')})[mode.trim()] || tr('Local proxy','Локальный прокси');
            const actions=info.running ? [button(tr('Open MetaCubeXD ↗','Открыть MetaCubeXD ↗'),panel,true),
                button(tr('Stop','Остановить'),()=>action('stop'))] : [button(tr('Start','Запустить'),()=>action('start'),true)];
            const fact=(name,value)=>E('div',{},[E('dt',{},name),E('dd',{},value)]);
            show(label,
                para(!info.running?tr('Start Concord to use your saved profile and open the server dashboard.',
                    'Запустите Concord, чтобы подключить сохранённый профиль и открыть панель выбора сервера.'):local?tr('Only programs on the router can use 127.0.0.1:7890. Select LAN in Settings to connect Wi-Fi devices.',
                    'Прокси 127.0.0.1:7890 доступен программам на роутере. Чтобы подключить устройства Wi-Fi, выберите LAN в настройках.'):
                    tr('Choose a server in MetaCubeXD. Use Lists to send selected sites directly, through a proxy or to block them.',
                        'Выберите сервер в MetaCubeXD. В списках можно направить отдельные сайты через прокси, открыть напрямую или заблокировать.')),
                row(...actions,button(tr('Lists and routes','Списки и маршруты'),()=>navigate('lists')),serverButton(),button(tr('Servers and bridges','Серверы и мосты'),()=>navigate('servers'))),
                E('dl',{class:'cc-facts'},[
                    fact(tr('Core','Ядро'),(current?.[0]||'Concord')+' · '+formatName(installedFormat)+' · '+mib(info.size)),
                    fact(tr('Start on boot','Автозапуск'),info.boot?tr('On','Включён'):tr('Off','Выключен')),
                    fact('Fake-IP',/^# cc-dns: fake$/m.test(profile)?tr('On','Включён'):tr('Off','Выключен'))
                ]),
                para(tr('The dashboard uses HTTP port 9090. Only open it on a trusted LAN.','Панель работает по HTTP на порту 9090. Открывайте её только в доверенной сети.')),updates());
            const currentPage=pageVersion;
            call('server-status').then(reply=>{
                if (currentPage!==pageVersion || !JSON.parse(reply).backup) return;
                main.append(row(button(tr('Restore previous profile','Вернуть предыдущий профиль'),()=>{
                    if (dirty) throw new Error(tr('Save or discard your draft first.','Сначала сохраните или отмените изменения.'));
                    if (window.confirm(tr('Restore the profile from before the last server or route change?', 'Вернуть профиль до последнего изменения сервера или маршрута?'))) return action('server-restore');
                })));
            }).catch(()=>{});
        }
        header();
        root.append(E('style',{},`
            .cc-nav{display:flex;flex-wrap:wrap;gap:0 12px;margin:0 0 16px;border-bottom:1px solid #8795a450}
            .cc-nav:empty{display:none}
            .cc .cc-tab{background:none;color:inherit;box-shadow:none;border:0;border-bottom:3px solid transparent;cursor:pointer;font:inherit;padding:10px 6px;border-radius:0}
            .cc .cc-tab:hover,.cc .cc-current{border-bottom-color:#287ddd!important;color:#287ddd;font-weight:600}
            .cc-list,.cc-field,.cc-lists{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
            .cc-list{padding:16px 0;border-top:1px solid #8795a450}
            .cc-list-head{display:grid;align-items:center;gap:12px;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr) auto auto}
            .cc-list-head p{opacity:.75;font-size:.92em}
            .cc .cc-field{cursor:default;margin:0}
            .cc-list-head strong{overflow-wrap:anywhere}
            .cc .cc-field input,.cc .cc-field textarea,.cc .cc-panel select{width:100%;min-width:0;max-width:100%;box-sizing:border-box}
            .cc textarea{font:14px/1.6 monospace;padding:10px;resize:vertical}
            .cc .cc-pending{font-size:.92em}
            .cc .cc-upx{margin:0}
            .cc .cc-log{max-height:55vh;font:13px/1.5 monospace;padding:12px;background:#101b28;color:#e3eefc}
            .cc .cc-row input{min-width:0;max-width:100%}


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
            .cc{max-width:900px;margin:12px auto}
            .cc-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
            .cc-head{align-items:center;margin-bottom:16px}
            .cc-panel{border:1px solid #8795a452;border-radius:12px;padding:clamp(14px,3vw,26px);display:grid;gap:16px;grid-template-columns:minmax(0,1fr)}
            .cc h2,.cc h3,.cc p{margin:0}
            .cc p{line-height:1.55}
            .cc-on,.cc-off{padding:7px 12px;border-radius:18px;background:#8194aa20}
            .cc-on{background:#13976e20;color:#10956c}
            .cc-row .btn{max-width:100%;height:auto;white-space:normal;overflow-wrap:anywhere}
            .cc label{overflow-wrap:anywhere}
            .cc-choices{display:grid;gap:10px}
            .cc .cc-choice{display:grid;align-items:center;grid-template-columns:auto 1fr auto;gap:6px 12px;padding:15px;margin:0;border:1px solid #8795a470;border-radius:10px;text-align:left}
            .cc .cc-choice input{margin:0}
            .cc .cc-choice strong{font-size:1.12em}
            .cc .cc-desc{grid-column:2/4;line-height:1.55}
            .cc .cc-selected{background:#3187dc10;border-color:#3187dc;box-shadow:inset 0 0 0 1px #3187dc}
            .cc-upx{display:flex;align-items:center;gap:8px}
            .cc-upx input,.cc-choice input{accent-color:#287dd3}
            .cc input[type=password]{width:100%;max-width:none;box-sizing:border-box}
            .cc-status,.cc pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:300px;overflow:auto;margin:12px 0}
            .cc-error{color:#d34b3c}
            .cc label{cursor:pointer}
            .cc {container:concord / inline-size; line-height:1.45}
            .cc .cc-head {display:grid; grid-template-columns:minmax(0,1fr) auto auto; gap:8px 14px}
            .cc .cc-head h2 {font-size:1.75em; line-height:1.3}
            .cc .cc-head p,.cc .cc-panel p,.cc .cc-choice .cc-desc,.cc .cc-coverage span {
                font-size:1em; opacity:.83; line-height:1.5; overflow-wrap:anywhere
            }
            .cc .cc-language {width:auto; min-width:0; max-width:100%; min-height:34px; margin:0}
            .cc .cc-tab {font-weight:600; transition:none; min-height:40px}
            .cc .cc-tab:focus-visible,.cc summary:focus-visible {outline:2px solid #287ddd; outline-offset:-2px}
            .cc .cc-panel h3 {line-height:1.35; font-size:1.36em; overflow-wrap:anywhere}
            .cc .cc-panel .cc-field {gap:6px; min-width:0; white-space:normal}
            .cc .cc-field input,.cc .cc-panel select,.cc .cc-row input[type=search] {min-height:36px; margin:0}
            .cc .cc-panel input[type=search] {box-sizing:border-box; width:100%; min-width:0}
            .cc .cc-row .btn {min-height:36px; margin:0; padding:7px 13px; line-height:1.35; border-radius:5px}
            .cc .cc-row .btn.cbi-button-action {color:white; background:#196bc3; border-color:#196bc3; text-shadow:none}
            .cc .cc-row .btn.cbi-button-action:hover {background:#15569b}
            .cc .cc-row .btn:disabled {opacity:.55}
            .cc .cc-panel .cc-log-actions {display:grid; grid-template-columns:auto 1fr auto auto}
            .cc .cc-log-actions span {white-space:nowrap; font-variant-numeric:tabular-nums}
            .cc .cc-row .cc-pending {opacity:.82}
            .cc .cc-row .cc-pending:empty,.cc .cc-status:empty {display:none}
            .cc .cc-status:not(:empty) {padding:10px 12px; border-left:3px solid currentColor; line-height:1.55}
            .cc .cc-tools {margin-top:16px}
            .cc .cc-tools .btn {padding:4px 8px; border:0; background:none; box-shadow:none; color:inherit}
            .cc .cc-panel[data-tab=subscription] .cc-choices {grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr))}
            .cc .cc-panel[data-tab=subscription] .cc-coverage {align-content:start}
            .cc .cc-settings .cc-more p {font-size:.96em}
            .cc .cc-panel .cc-settings .cc-more strong {font-weight:600}
            @container concord (max-width:620px) {
                .cc .cc-panel[data-tab=subscription] .cc-row .cbi-button-action {flex-basis:100%}
            }
            .cc .cc-more {margin:0; padding:0; background:none; border:none; min-width:0}
            .cc .cc-more > summary {cursor:pointer; font-weight:600; line-height:1.45; padding:5px 0; text-decoration:underline; text-underline-offset:3px; text-decoration-color:#287ddd}
            .cc .cc-more[open] > :not(summary) {margin:8px 0 0; max-width:78ch}
            .cc .cc-updates {display:grid; grid-template-columns:minmax(0,1fr); gap:12px; margin-top:4px;
                border-top:1px solid #8795a450; padding-top:16px}
            .cc .cc-updates h4 {margin:0; font-size:1.16em; font-weight:600; line-height:1.4}
            .cc .cc-update-list {display:grid; gap:10px; grid-template-columns:minmax(0,1fr)}
            .cc .cc-update-item {display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:8px}
            .cc .cc-update-item > div {display:flex; align-items:baseline; gap:5px 14px; flex-wrap:wrap}
            .cc .cc-update-item span {font-variant-numeric:tabular-nums; overflow-wrap:anywhere; opacity:.87}
            .cc .cc-update-item .btn {overflow-wrap:normal; word-break:normal; white-space:normal}
            .cc .cc-setup-updates {margin:8px 0 0}
            .cc .cc-update-item button {margin:0; min-height:36px; width:15em; max-width:100%;
                white-space:normal; height:auto; line-height:1.35; padding:7px; border-radius:5px}
            .cc .cc-updates .cc-row {justify-content:space-between}
            .cc .cc-updates p:empty {display:none}
            .cc .cc-updates [role=status] {font-weight:600}
            .cc .cc-success {padding:10px 12px; margin-bottom:12px; border-left:3px solid #10956c; background:#13976e14}
            @container concord (max-width:620px) {
                .cc .cc-update-item {grid-template-columns:minmax(0,1fr) minmax(0,1.1fr)}
                .cc .cc-update-item > div {display:grid; gap:2px}
                .cc .cc-update-item button {min-height:44px; width:100%}
            }
            @container concord (max-width:355px) {
                .cc .cc-update-item {grid-template-columns:minmax(0,1fr)}
                .cc .cc-update-item > div {display:flex; justify-content:space-between}
            }
            .cc .cc-facts {margin:0; display:grid; gap:14px; grid-template-columns:2fr 1fr 1fr; border-block:1px solid #8795a450; padding:16px 0}
            .cc .cc-facts dt,.cc .cc-facts dd {margin:0; line-height:1.5; overflow-wrap:anywhere}
            .cc .cc-facts dt {font-size:.94em; font-weight:400; opacity:.8}
            .cc .cc-facts dd {font-weight:600}
            .cc .cc-coverage {display:grid; grid-template-columns:auto minmax(0,1fr); align-items:center;
                gap:4px 10px; margin:0; padding:12px; border:1px solid #8795a470; border-radius:8px; white-space:normal}
            .cc .cc-coverage span {grid-column:2}
            .cc .cc-coverage input {margin:0}
            .cc .cc-coverage:has(input:checked) {border-color:#3187dc; box-shadow:inset 0 0 0 1px #3187dc; background:#3187dc10}
            .cc .cc-choice {grid-template-columns:auto minmax(0,1fr) auto; white-space:normal}
            .cc .cc-choice .cc-desc {grid-column:2/-1}
            .cc .cc-upx {min-height:32px; white-space:normal}
            .cc .cc-upx input {flex:none; margin:0}
            .cc .cc-row input[type=search] {flex:1 1 200px}
            .cc .cc-list-head .btn {min-height:34px; margin:0; white-space:normal}
            .cc .cc-list-head p {font-size:.94em}
            .cc .cc-list .cc-path {font:12px/1.5 monospace; overflow-wrap:anywhere; opacity:.75}
            .cc .cc-filters {display:grid; grid-template-columns:minmax(0,2fr) minmax(0,1fr); gap:10px}
            .cc .cc-log {max-height:min(55vh,560px); box-sizing:border-box; margin:0; min-height:10em; width:100%; white-space:pre-wrap; overflow-wrap:anywhere; word-break:break-word}
            .cc .cc-endpoint {display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
                border:1px solid #8795a450;border-radius:8px;padding:12px 14px}
            .cc .cc-endpoint > div {flex:1 1 190px;overflow-wrap:anywhere;min-width:0}
            .cc .cc-endpoint p {margin-top:4px}
            .cc .cc-ports {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,235px),1fr));gap:4px 16px}
            .cc .cc-ports > div {display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 10px;padding:6px 0;border-bottom:1px solid var(--cc-line,#8884)}
            .cc .cc-ports code {white-space:nowrap;font-size:12px}
            .cc .cc-command {font:13px/1.5 monospace; white-space:pre-wrap; overflow-wrap:anywhere; word-break:break-all; user-select:all; margin:0}
            .cc #editor {height:clamp(290px,52vh,640px); min-width:0; overflow:hidden; border-radius:6px}
            @container concord (max-width:620px) {
                .cc .cc-head {grid-template-columns:minmax(0,1fr) auto; gap:8px}
                .cc .cc-head h2 {font-size:1.45em}
                .cc .cc-head .cc-language {grid-area:1/2; min-height:38px; max-width:112px}
                .cc .cc-head span {grid-column:1/-1; justify-self:start; padding:4px 10px; font-size:.94em}
                .cc .cc-nav {display:grid; grid-template-columns:repeat(12,minmax(0,1fr)); gap:0}
                .cc .cc-nav .cc-tab {grid-column:span 3; min-width:0; min-height:44px; padding:10px 1px; white-space:normal; overflow-wrap:anywhere}
                .cc .cc-row .btn {flex:1 1 auto; min-height:42px}
                .cc .cc-panel .cc-row .cc-pending {flex-basis:100%}
                .cc .cc-list-head {grid-template-columns:minmax(0,1fr) auto; gap:8px}
                .cc .cc-list-head select {grid-row:2; grid-column:1}
                .cc .cc-list-head .btn {grid-area:2/2; min-height:40px}
                .cc .cc-list-head .cc-upx {grid-area:1/2; min-height:36px}
                .cc .cc-list-head .cc-locked {grid-column:1/-1}
                .cc .cc-field input,.cc .cc-panel select,.cc .cc-panel input[type=search] {min-height:40px}
                .cc .cc-facts {grid-template-columns:1fr 1fr; gap:10px}
                .cc .cc-facts > :first-child {grid-column:1/-1}
                .cc .cc-filters {grid-template-columns:minmax(0,1fr)}
                .cc .cc-panel .cc-log-actions {grid-template-columns:minmax(0,1fr) minmax(0,1.5fr)}
                .cc .cc-log-actions span {justify-self:end}
                .cc .cc-log-actions .cc-upx {grid-column:1/-1}
                .cc .cc-log-actions span {grid-row:1; grid-column:2}
                .cc .cc-panel .cc-log-actions .cc-upx {grid-row:1; padding-right:66px}
                .cc .cc-panel .cc-log-actions .btn {padding:6px}
                .cc .cc-row input[type=search] {flex-basis:100%}
                .cc .cc-choice {gap:5px 8px; padding:12px}
                .cc .cc-choice .cc-desc {grid-column:1/-1}
                .cc .cc-coverage span {grid-column:1/-1}
                .cc .cc-more > summary {padding:8px 0}
            }
            @container concord (max-width:355px) {
                .cc .cc-nav .cc-tab {font-size:.92em}
                .cc .cc-panel {padding:12px; gap:12px}
                .cc .cc-choice {padding:10px}
            }
        `),summary,nav,main,feedback);
        if (!profile) root.append(setupTools,setupUpdates);
        if (info.busy) {
            show(tr('Operation in progress','Операция выполняется'), para(tr('You can come back later. The page will refresh when the operation finishes.','Можно вернуться позже. Страница обновится после завершения.')));
            action().catch(e => { home(); notify(e.message, true); });
        } else {
            home();
            try {
                if (sessionStorage.getItem('concord-clash.servers')) {
                    sessionStorage.removeItem('concord-clash.servers');
                    if (profile) navigate('servers').catch(e=>notify(e.message,true));
                }
                const result=updated||sessionStorage.getItem('concord-clash.updated');
                sessionStorage.removeItem('concord-clash.updated');
                if (result) {
                    const message=result==='all'?tr('App and core updated.','Приложение и ядро обновлены.'):
                        result==='app'?tr('App updated.','Приложение обновлено.'):tr('Core updated.','Ядро обновлено.');
                    root.insertBefore(E('p',{class:'cc-success',role:'status'},message),main);
                }
            } catch (_) {}
        }
        return root;
    }
};
}
