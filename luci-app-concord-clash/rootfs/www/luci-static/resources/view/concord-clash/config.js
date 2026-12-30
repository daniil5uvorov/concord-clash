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

function profileModel(source) {
    const raw = source.replace(/^# cc-(?:interface|disabled|autostart): .*\n/gm,'');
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
        const editable=p.type==='inline' && ['domain','ipcidr'].includes(kind) && Array.isArray(p.payload);
        const managed=key.startsWith('cc-') && editable;
        const text=editable ? p.payload.map(String).map(s=>kind==='domain' && !/^[+*.]/.test(s) ? '='+s : s).join('\n') : '';
        const target=link?.target || disabled.get(key) || targets[0];
        lists.push({key,kind,name:managed ? key.slice(3) : key,managed,editable,source:p.type,
            text,original:text,enabled:!!link,target,index:link?.index ?? -1,locked:link===null});
        if (!targets.includes(target)) targets.push(target);
    }
    lists.sort((a,b)=>(a.index<0?Infinity:a.index)-(b.index<0?Infinity:b.index));
    const managedSub=/^# Concord Clash subscription$/m.test(raw) && data['proxy-providers']?.subscription;
    const settings={
        boot:!/^# cc-autostart: off$/m.test(source), level:data['log-level']||'info', sniff:!!data.sniffer?.enable, interval:managedSub?.interval||3600,
        iface:source.match(/^# cc-interface: (.*)$/m)?.[1] || '',quic:rules.includes(quicRule),
        delay:!!data['unified-delay'], concurrent:!!data['tcp-concurrent']
    };
    const initial={...settings};
    const m={lists,targets,settings,url:managedSub?.url || '',mode:data.mode||'rule',
        fallback:fallbackIndex<0 ? '' : rules[fallbackIndex].split(',')[1].trim(),serialize};
    return m;

    function serialize() {
        const out=parseProfile(raw);
        if (!out.has('rules')) out.set('rules',out.createNode([]));
        const seq=out.get('rules');
        if (!CCYaml.isSeq(seq)) throw new Error('Для редактирования раскройте ссылку rules в YAML.');
        const priority=[], removed=new Set(), off=[], used=new Set();
        for (const [key,p] of Object.entries(providers)) {
            if (key.startsWith('cc-') && p.type==='inline' && !lists.some(l=>l.key===key)) {
                if (links.get(key)===null) throw new Error('Список участвует в нескольких правилах.');
                out.deleteIn(['rule-providers',key]);
                if (links.has(key)) removed.add(links.get(key).index);
            }
        }
        for (const l of lists) {
            if (l.locked) continue;
            const own=!l.key || l.managed;
            const key=own ? 'cc-'+l.name.trim() : l.key;
            if (own && (!/^[\p{L}\p{N}_-]{1,60}$/u.test(l.name.trim()) || used.has(key) ||
                (key!==l.key && Object.hasOwn(providers,key)))) throw new Error('Имя списка должно быть уникальным. Используйте буквы, цифры, дефис или подчёркивание.');
            used.add(key);
            if (!targets.includes(l.target)) throw new Error('Выберите маршрут для списка.');
            if (own && l.key && key!==l.key && out.hasIn(['rule-providers',l.key])) out.deleteIn(['rule-providers',l.key]);
            if (l.text!==l.original || !l.key || key!==l.key) {
                const payload=listLines(l.kind,l.text);
                if (l.key && key===l.key) out.setIn(['rule-providers',key,'payload'],out.createNode(payload));
                else out.setIn(['rule-providers',key],out.createNode({type:'inline',behavior:l.kind,payload}));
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
        if (settings.iface && !/^[a-zA-Z0-9_.-]{1,15}$/.test(settings.iface)) throw new Error('Некорректный интерфейс.');
        const meta=(settings.boot?'':'# cc-autostart: off\n')+(settings.iface?'# cc-interface: '+settings.iface+'\n':'')+(off.length?'# cc-disabled: '+JSON.stringify(off)+'\n':'');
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
    catch (_) {
        const decoder=new TextDecoder();
        let data='';
        for (let page=0;;page++) {
            const hex=await call('profile-page',String(page));
            if (!hex) break;
            if (hex.length%2 || /[^0-9a-f]/i.test(hex)) throw new Error('Ошибка чтения профиля.');
            const bytes=Uint8Array.from(hex.match(/../g),h=>parseInt(h,16));
            data+=decoder.decode(bytes,{stream:true});
            if (bytes.length<16384) break;
        }
        return data+decoder.decode();
    }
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
                for (;;) {
                    await new Promise(done => setTimeout(done, 1200));
                    const [code,...lines] = (await call('progress')).split('\n');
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
        let listsOnly=true;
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
        async function applyDraft() {
            flush();
            if (!draft.trim()) throw new Error('Профиль пуст.');
            const hot=info.running && dirty && listsOnly && coverage===mode.trim();
            if (!hot && coverage==='lan' && !window.confirm('Применить изменения к устройствам LAN? При перезапуске возможен краткий перерыв.')) return;
            const current=await readProfile();
            if (current!==profile) throw new Error('Профиль был изменён в другой вкладке. Скопируйте свои изменения перед обновлением страницы.');
            await writeProfile(draft.trim()+'\n');
            await action(hot?'reload':'apply',coverage);
        }
        function footer() {
            return row(button('Сохранить и применить',applyDraft,true),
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
            return profileModel(draft);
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
                            item.append(field('Название списка',name));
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
            show('Списки и маршруты',para('Срабатывает первое совпадение. Новые списки стоят перед правилами профиля. Отключённые списки остаются в YAML.'),
                ...(m.mode==='rule'?[]:[para('Переключите режим на «По правилам» в настройках, чтобы списки работали.')]),
                row(button('+ Домены',()=>add('domain'),true),button('+ IP-сети',()=>add('ipcidr')),filters),
                box,field('Остальной трафик · MATCH',select([['','Без завершающего правила'],...[...new Set([...m.targets,m.fallback])].filter(Boolean).map(t=>[t,destination(t)])],m.fallback,v=>{m.fallback=v;changed();})),
                footer());
            refresh();
        }
        async function settings(m) {
            const s=m.settings;
            const update=k=>v=>{s[k]=v;changed();};
            const devices=(await call('interfaces')).split('\n').filter(Boolean);
            const fields=[
                ...coverageFields(),
                E('div',{class:'cc-grid'},[
                    field('Входной интерфейс LAN',select([['','Автоматически · LAN'],...[...new Set([...devices,s.iface])].filter(Boolean)],s.iface,update('iface'))),
                    field('Режим маршрутизации',select([['rule','По правилам'],['global','Глобальный'],['direct','Напрямую']],m.mode,v=>{m.mode=v;changed();})),
                    field('Уровень журнала',select(['silent','error','warning','info','debug'],s.level,update('level')))
                ]),
                toggle('Запускать при загрузке роутера',s.boot,update('boot')),
                toggle('Определять домены по TLS и HTTP',s.sniff,update('sniff')),
                toggle('Блокировать QUIC · UDP/443 в режиме правил',s.quic,update('quic')),
                toggle('Параллельное подключение TCP',s.concurrent,update('concurrent')),
                toggle('Единый замер задержки',s.delay,update('delay'))
            ];
            if (m.url) {
                const interval=E('input',{type:'number',min:'60',max:'604800',value:String(s.interval)});
                interval.oninput=()=>update('interval')(Number(interval.value));
                fields.push(field('Обновление подписки · секунды',interval));
            }
            show('Настройки',...fields,footer());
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
                para('Показаны последние события из памяти роутера. Уровень записи задаётся в настройках.'));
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
                    if (m?.url) {m.url=link.value.trim();draft=m.url===dataUrl ? original : m.serialize();}
                    else if (link.value.trim()) draft=subscription(link.value.trim());
                    else throw new Error('Вставьте ссылку на подписку.');
                };
            } else if (m) {
                if (id==='lists') drawLists(m);
                if (id==='settings') await settings(m);
                const snapshot=JSON.stringify(m);
                flush=()=>{
                    draft=JSON.stringify(m)!==snapshot ? m.serialize() : original;
                };
            }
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
                show(mode.trim()==='lan' ? 'Устройства LAN · IPv4' : 'Локальный прокси', ...kernel,
                    para('Автозапуск · '+(info.boot?'включён':'выключен')),
                    row(...(info.running ? [button('Открыть MetaCubeXD ↗',panel,true),button('Остановить',()=>action('stop'))] :
                        [button('Запустить',()=>action('start'),true)]), button('Списки и маршруты',()=>navigate('lists')),button('Обновить статус',()=>location.reload())),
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
            '.cc-list,.cc-field,.cc-lists{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}.cc-list{padding:16px 0;border-top:1px solid #8795a450}.cc-list-head,.cc-grid{display:grid;align-items:center;gap:12px;grid-template-columns:minmax(0,1fr) minmax(140px,1fr) auto auto}.cc-grid{grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))}.cc-list-head p{opacity:.75;font-size:.92em}.cc .cc-field{cursor:default;margin:0}.cc-list-head strong{overflow-wrap:anywhere}',
            '.cc .cc-field input,.cc .cc-field textarea,.cc .cc-panel select{width:100%;min-width:0;max-width:100%;box-sizing:border-box}.cc textarea{font:14px/1.6 monospace;padding:10px;resize:vertical}.cc .cc-pending{font-size:.92em}.cc .cc-upx{margin:0}.cc .cc-log{max-height:55vh;font:13px/1.5 monospace;padding:12px;background:#101b28;color:#e3eefc}.cc .cc-row input{min-width:0;max-width:100%}@media(max-width:720px){.cc-list-head{grid-template-columns:minmax(0,1fr) auto}.cc-list-head select{grid-row:2;grid-column:1/-1}.cc-nav{gap:0 5px}.cc .cc-tab{padding:10px 4px}}',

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
