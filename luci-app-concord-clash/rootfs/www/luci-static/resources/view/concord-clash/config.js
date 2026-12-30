'use strict';
'require view';
'require fs';
'require ui';

const base = '/opt/concord-clash/';
const helper = '/usr/libexec/concord-clash';
const starter = 'hysteria2,ss,trojan,vless,vmess';
const protocols = {
    vless:'VLESS / REALITY', vmess:'VMess', ss:'Shadowsocks', trojan:'Trojan',
    hysteria2:'Hysteria 2', tuic:'TUIC', anytls:'AnyTLS', wireguard:'WireGuard',
    openvpn:'OpenVPN', ssh:'SSH', socks5:'SOCKS5', http:'HTTP', ssr:'SSR',
    hysteria:'Hysteria', masque:'MASQUE', 'gost-relay':'Gost Relay', snell:'Snell',
    naive:'Naive', mieru:'Mieru', shadowquic:'ShadowQUIC'
};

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

async function call(...args) {
    const res = await fs.exec(helper, args);
    if (res.code !== 0) throw new Error(res.stderr || res.stdout || 'Команда не выполнена');
    return (res.stdout || '').trim();
}

const read = file => L.resolveDefault(fs.read(base + file), '');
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
    await loadScript('/luci-static/resources/view/concord-clash/ace/ace.js');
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

function bestBuild(text, arch, chosen, kind) {
    if (!chosen.length) return null;
    let best = null;
    for (const row of text.trim().split('\n')) {
        const [target, flags, packing, size] = row.split(' ');
        const bytes = Number(size);
        if (target !== arch || packing !== kind || !Number.isSafeInteger(bytes) || bytes <= 0) continue;
        const protocols = flags.split(',');
        if (chosen.every(id => protocols.includes(id)) && (!best || bytes < best.bytes))
            best = { protocols, bytes };
    }
    return best;
}

return view.extend({
    handleSave: null,
    handleSaveApply: null,
    handleReset: null,
    load: () => Promise.all([call('status'), read('build'), read('mode'), read('profile.yaml'), read('builder'), read('catalog')]),
    render([raw, build, mode, profile, pairing, catalog]) {
        const info = JSON.parse(raw);
        const supported = ['aarch64','x86_64'].includes(info.arch);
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
                    if (args[0] === 'apply' && detail && detail !== '{"warnings":[]}') {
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
        const packed = build.trim().split(' ');
        const active = (packed[0] || starter).split(',');
        const kernel = info.installed ? [para('Concord  ·  ' + mib(info.size) + (packed[1] === 'upx' ? '  ·  UPX' : '')),
            para(packed[0] ? active.map(p => protocols[p] || p).join('  ·  ') : 'Состав сторонней сборки неизвестен')] : [];
        function custom() {
            const checks = {};
            const list = E('div', {class:'cc-grid'}, Object.entries(protocols).map(([id,label]) => {
                const c = checks[id] = E('input', {type:'checkbox'});
                c.checked = active.includes(id);
                return E('label', {}, [c, ' ' + label]);
            }));
            const upx = E('input', {type:'checkbox'});
            upx.checked = packed[1] !== 'raw';
            const code = E('input', {type:'password', autocomplete:'off', placeholder:'http://192.168.1.5:8787/…#RW…'});
            code.value = pairing.trim();
            const auto = E('input', {type:'checkbox'});
            auto.checked = !!catalog.trim() && !pairing.trim();
            const privateSettings = E('div', {}, [E('strong', {}, 'Код подключения к сборщику'), code,
                para('Вставьте строку с доверенного ПК или сервера. Сборщик поставляет исполняемый код.')]);
            const preview = para('');
            const selected = () => Object.keys(checks).filter(id => checks[id].checked).sort();
            const match = () => bestBuild(catalog, info.arch, selected(), upx.checked ? 'upx' : 'raw');
            function sync() {
                privateSettings.style.display = auto.checked ? 'none' : '';
                const candidate = match();
                preview.textContent = !auto.checked ? 'Сборщик получает только архитектуру, список протоколов и выбор UPX.' :
                    !selected().length ? 'Отметьте хотя бы один протокол.' :
                    !candidate ? 'В этом выпуске подходящего ядра нет.' :
                    'К установке · ' + mib(candidate.bytes) + ' · ' + candidate.protocols.map(id => protocols[id] || id).join(', ') +
                    (candidate.bytes + 1048576 >= info.free * 1024 ? '. Мало места для установки.' : '');
            }
            auto.onchange = upx.onchange = sync;
            Object.values(checks).forEach(c => c.onchange = sync);
            sync();
            function select(ids) { Object.keys(checks).forEach(id => checks[id].checked = ids.includes(id)); sync(); }
            show('Состав ядра · ' + (info.arch === 'aarch64' ? 'ARM64' : 'x86-64'), para('Выберите нужные протоколы. Мастер подберёт минимальный по размеру вариант.'),
                row(button('Только VLESS', () => select(['vless'])), button('Популярные', () => select(starter.split(','))),
                    button('Все', () => select(Object.keys(protocols)))), list,
                E('label', {}, [upx, ' Сжать в UPX для экономии flash']),
                para('На запуск может потребоваться больше RAM. При проблемах снимите флажок.'),
                ...(catalog.trim() ? [E('label', {}, [auto, ' Готовая сборка из GitHub Releases'])] : []),
                privateSettings, preview,
                row(button('Назад', home), button('Получить ядро', async () => {
                    const chosen = selected();
                    if (!chosen.length) throw new Error('Выберите хотя бы один протокол.');
                    if (auto.checked) {
                        const candidate = match();
                        if (!candidate) throw new Error('В этом выпуске подходящего ядра нет.');
                        return action('install', candidate.protocols.join(','), upx.checked ? 'upx' : 'raw', 'github');
                    }
                    if (!/^https?:\/\/[^\s#]+#RW[A-Za-z0-9+/=]{54}$/.test(code.value.trim()))
                        throw new Error('Нужна полная строка с адресом и открытым ключом сборщика.');
                    await fs.write(base+'builder.tmp', code.value.trim()+'\n', 384);
                    await action('install', chosen.join(','), upx.checked ? 'upx' : 'raw');
                }, true)));
        }
        function configure() {
            const link = E('input', {type:'password', autocomplete:'off', placeholder:'https://…'});
            const yaml = E('div', {id:'editor', style:'height:330px;width:100%'});
            const local = E('input', {name:'coverage', type:'radio'});
            const lan = E('input', {name:'coverage', type:'radio'});
            lan.checked = mode.trim() === 'lan';
            local.checked = !lan.checked;
            let source = profile || 'mode: rule\nlog-level: info\nrules:\n  - MATCH,DIRECT\n';
            const managed = profile.match(/^    url: (".*")$/m);
            if (managed) {
                try { link.value = JSON.parse(managed[1]); } catch (_) {}
            }
            let manual = !!profile;
            const sourcePane = E('div');
            async function choose(useEditor) {
                if (editor) { source = editor.getValue(); editor.destroy(); editor = null; }
                manual = useEditor;
                if (manual) {
                    sourcePane.replaceChildren(para('Только доверенный YAML. Мастер задаёт контроллер, mixed-port и tproxy-port. Уберите их, external-ui, secret и allow-lan из импорта.'), yaml);
                    await initializeAceEditor(source);
                } else {
                    sourcePane.replaceChildren(para('Ссылка на подписку Clash. Группа Proxy обновляется раз в час.'), link);
                }
            }
            show('Профиль и маршрутизация', row(button('Подписка', () => choose(false)),button('Редактор YAML', () => choose(true))),
                sourcePane, E('strong', {}, 'Как направлять трафик'),
                E('label', {}, [local,' Только на роутере · HTTP/SOCKS5 на 127.0.0.1:7890']),
                E('label', {}, [lan,' Устройства LAN · прозрачный прокси IPv4']),
                para('В режиме LAN подключение TCP и UDP к публичным адресам идёт через Concord. Локальные сети, DNS и IPv6 остаются без изменений.'),
                row(button('Назад', home),button('Проверить и запустить', async () => {
                    const text = manual ? editor.getValue() : subscription(link.value.trim());
                    if (!text.trim()) throw new Error('Профиль пуст.');
                    if (lan.checked && !window.confirm('Применить этот профиль ко всей LAN? Проверьте, что подписка доступна и выбранные протоколы есть в ядре.')) return;
                    await fs.write(base+'profile.tmp', text.trim()+'\n', 384);
                    await action('apply',lan.checked ? 'lan' : 'local');
                },true)));
            choose(manual).catch(e => notify(e.message,true));
        }
        async function panel() {
            const secret = (await read('secret')).trim();
            if (!secret) throw new Error('Нет доступа к ключу панели.');
            window.open(dashboard(info.lan,secret), '_blank','noopener,noreferrer');
        }
        function home() {
            if (editor) { editor.destroy(); editor = null; }
            if (!supported) return show('Неподдерживаемая архитектура',para('Сейчас доступны только ARM64 и x86-64.'));
            if (!profile || !info.installed) {
                show('Первая настройка', ...kernel, para(info.installed ? 'Начните с установленного ядра или соберите своё.' :
                    catalog.trim() ? 'MetaCubeXD уже установлена. Выберите протоколы, и роутер получит подходящее ядро.' : 'MetaCubeXD уже входит в пакет. Для ядра нужен код сборщика или пакет со встроенным ядром.'),
                    row(...(info.installed ? [button('Настроить профиль',configure,true)] : []),
                        button('Выбрать протоколы',custom,!info.installed)));
            } else {
                show(mode.trim()==='lan' ? 'Устройства LAN · IPv4' : 'Локальный прокси', ...kernel,
                    row(...(info.running ? [button('Открыть MetaCubeXD ↗',panel,true),button('Остановить',()=>action('stop'))] :
                        [button('Запустить',()=>action('start'),true)]), button('Изменить профиль',configure),button('Сменить ядро',custom)),
                    para('Панель доступна по HTTP в доверенной LAN на порту 9090.'));
            }
        }
        root.append(E('style',{},[
            '.cc{max-width:900px;margin:12px auto}.cc-head,.cc-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.cc-head{justify-content:space-between;margin-bottom:16px}',
            '.cc-panel{border:1px solid #8795a452;border-radius:12px;padding:clamp(14px,3vw,26px);display:grid;gap:16px;grid-template-columns:minmax(0,1fr)}',
            '.cc h2,.cc h3,.cc p{margin:0}.cc p{line-height:1.55}.cc-on,.cc-off{padding:7px 12px;border-radius:18px;background:#8194aa20}.cc-on{background:#13976e20;color:#10956c}',
            '.cc-row .btn{max-width:100%;height:auto;white-space:normal;overflow-wrap:anywhere}.cc label{overflow-wrap:anywhere}.cc-grid{display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(170px,1fr))}.cc-grid label{padding:10px;border:1px solid #8795a452;border-radius:7px;cursor:pointer}',
            '.cc input[type=password]{width:100%;max-width:none;box-sizing:border-box}.cc-status,.cc pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:300px;overflow:auto;margin:12px 0}.cc-error{color:#d34b3c}.cc label{cursor:pointer}'
        ].join('')),summary,main,feedback, row(button('Журнал', async () => show('Журнал',E('pre',{},document.createTextNode((await call('logs')) || 'Записей пока нет')),button('Назад',home))),
            button('Обновить статус',()=>location.reload())));
        if (info.busy) {
            show('Операция выполняется', para('Можно вернуться позже. Страница обновится после завершения.'));
            action().catch(e => { home(); notify(e.message, true); });
        } else home();
        return root;
    }
});
