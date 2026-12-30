'use strict';
'require view';
'require fs';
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

return view.extend({
    handleSave: null,
    handleSaveApply: null,
    handleReset: null,
    load: () => Promise.all([call('status'), read('build'), read('mode'), read('profile.yaml'), read('catalog')]),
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
            const install = button('Установить ядро', () => action('install', choice, override || 'auto'), true);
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
                detail, row(...(info.installed ? [button('Назад', home)] : []), install));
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
            if (!supported) return show('Неподдерживаемая архитектура',para('Нет ядра для этой прошивки или процессора. Проверьте архитектуру выше.'));
            if (!info.installed) return chooseCore();
            if (!profile) {
                show('Первая настройка', ...kernel, para('Ядро и MetaCubeXD установлены. Добавьте подписку или профиль YAML.'),
                    row(button('Настроить профиль',configure,true), button('Сменить ядро',chooseCore)));
            } else {
                show(mode.trim()==='lan' ? 'Устройства LAN · IPv4' : 'Локальный прокси', ...kernel,
                    row(...(info.running ? [button('Открыть MetaCubeXD ↗',panel,true),button('Остановить',()=>action('stop'))] :
                        [button('Запустить',()=>action('start'),true)]), button('Изменить профиль',configure),button('Сменить ядро',chooseCore)),
                    para('Панель доступна по HTTP в доверенной LAN на порту 9090.'));
            }
        }
        root.append(E('style',{},[
            '.cc{max-width:900px;margin:12px auto}.cc-head,.cc-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.cc-head{justify-content:space-between;margin-bottom:16px}',
            '.cc-panel{border:1px solid #8795a452;border-radius:12px;padding:clamp(14px,3vw,26px);display:grid;gap:16px;grid-template-columns:minmax(0,1fr)}',
            '.cc h2,.cc h3,.cc p{margin:0}.cc p{line-height:1.55}.cc-on,.cc-off{padding:7px 12px;border-radius:18px;background:#8194aa20}.cc-on{background:#13976e20;color:#10956c}',
            '.cc-row .btn{max-width:100%;height:auto;white-space:normal;overflow-wrap:anywhere}.cc label{overflow-wrap:anywhere}.cc-choices{display:grid;gap:10px}.cc .cc-choice{display:grid;align-items:center;grid-template-columns:auto 1fr auto;gap:6px 12px;padding:15px;margin:0;border:1px solid #8795a470;border-radius:10px;text-align:left}.cc .cc-choice input{margin:0}.cc .cc-choice strong{font-size:1.12em}.cc .cc-desc{grid-column:2/4;line-height:1.55}.cc .cc-selected{background:#3187dc10;border-color:#3187dc;box-shadow:inset 0 0 0 1px #3187dc}.cc-upx{display:flex;align-items:center;gap:8px}.cc-upx input,.cc-choice input{accent-color:#287dd3}',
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
