'use strict';
(() => {
const serverKinds = ['vless','hysteria2','anytls','ss','tuic','mieru','trojan','vmess','snell'];
const serverNames = ['VLESS · REALITY + XHTTP','Hysteria 2','AnyTLS','Shadowsocks','TUIC','Mieru','Trojan','VMess','Snell'];
const serverCount = bundle => ({popular:3,extended:6,full:9})[bundle] || 0;

// The remote machine supplies credentials only. Never import arbitrary server YAML.
function serverNodes(bundle, host, domain, access) {
    const count=serverCount(bundle);
    const get=(k,pattern=/^[a-f0-9]{48}$/)=>{
        const value=access[k];
        if (typeof value!=='string' || !pattern.test(value)) throw new Error('CC_SERVER');
        return value;
    };
    const ports=access?.ports;
    if (!Array.isArray(ports)||ports.length!==count||new Set(ports).size!==count||
        ports.some(p=>!Number.isInteger(p)||p<1024||p>65535)||ports[1]+31>65535||
        ports.some(p=>p>ports[1]&&p<=ports[1]+31)) throw new Error('CC_SERVER');
    if (!count ||
        ![host,domain].every(s=>/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/.test(s))) throw new Error('CC_ADDRESS');
    const uuid=get('uuid',/^[a-f0-9-]{36}$/);
    const trust={sni:domain,fingerprint:get('fingerprint',/^[a-f0-9]{64}$/)};
    return serverKinds.slice(0,count).map((type,i)=>{
        const n={name:'VPS-'+type,type,server:host,port:ports[i],udp:true};
        if (type==='vless') return {...n,uuid,tls:true,servername:domain,'client-fingerprint':'chrome',
            'reality-opts':{'public-key':get('public',/^[a-zA-Z0-9_-]{43}$/),'short-id':get('short',/^[a-f0-9]{16}$/)},
            network:'xhttp','xhttp-opts':{path:'/'+get('path',/^[a-f0-9]{24}$/),host:domain,mode:'stream-one'}};
        if (type==='hysteria2') return {...n,...trust,password:get(type),ports:n.port+'-'+(n.port+31),'hop-interval':'10-20'};
        if (type==='ss') return {...n,password:get(type),cipher:'aes-256-gcm'};
        if (type==='mieru') return {...n,transport:'TCP',username:'router',password:get(type)};
        if (type==='snell') return {...n,version:4,psk:get(type)};
        if (type==='vmess') return {...n,tls:true,servername:trust.sni,fingerprint:trust.fingerprint,
            uuid:get('vmid',/^[a-f0-9-]{36}$/),alterId:0,cipher:'auto'};
        if (type==='tuic') n.uuid=uuid;
        return {...n,...trust,password:get(type)};
    });
}

// A timeout can mean the router started the SSH job but its reply never
// reached the browser. Only repeat the session-bound read, never the SSH job.
async function deployServer(action,call,token,auth,domain,bundle) {
    let failure, retries=0;
    try { await action('server-deploy',token,auth,domain,bundle); }
    catch (e) { failure=e; }
    for (let i=0;i<150;i++) {
        let reply;
        try {
            reply=await call('server-result',token);
            retries=0;
        } catch (e) {
            if (e.message==='CC_EXPIRED'||++retries>3) throw failure||e;
        }
        if (reply && reply!=='busy') {
            try { return JSON.parse(reply); } catch (_) { throw new Error('CC_SERVER'); }
        }
        await new Promise(resolve=>setTimeout(resolve,1000));
    }
    throw failure||new Error('CC_EXPIRED');
}

window.CCServer=async function({E,tr,call,action,show,field,row,para,more,select,toggle,button,active,profile,mode,reopen,writeSecret,apply,back,routes}) {
    const count=serverCount(active);
    if (!count) throw new Error(tr('Install a managed core first.','Сначала установите ядро из каталога.'));
    const status=JSON.parse(await call('server-status'));
    const errors={
        CC_TOOLS:tr('Install openssh-client and openssh-keygen in System → Software. Check free space and package feeds.','Установите openssh-client и openssh-keygen в разделе Система → Пакеты. Проверьте место и источники пакетов.'),
        CC_ADDRESS:tr('Check the host, user and port numbers.','Проверьте адрес, пользователя и номера портов.'),
        CC_SSH:tr('No SSH host key. Check the IP, SSH port and Ed25519 host key.','Нет ключа SSH. Проверьте IP, порт и наличие ключа Ed25519 на сервере.'),
        CC_AUTH:tr('SSH access failed. Check the fingerprint and credentials. For non-root users, enable passwordless sudo.','Ошибка SSH. Сверьте отпечаток и данные входа. Для обычного пользователя нужен sudo без пароля.'),
        CC_EXPIRED:tr('Start over and check the server again.','Начните заново и проверьте сервер ещё раз.'),
        CC_ERROR_platform:tr('Use Ubuntu Server or Debian with systemd. Check administrator access and install missing tools with sudo apt install python3 openssl iproute2 ca-certificates.','Нужен сервер Ubuntu или Debian с systemd. Проверьте права администратора. Если нет нужных пакетов, выполните sudo apt install python3 openssl iproute2 ca-certificates.'),
        CC_ERROR_domain:tr('The TLS name must resolve to the VPS IPv4 address. Check the DNS A record or use another name.','Имя TLS должно указывать на IPv4 сервера. Проверьте A-запись DNS или укажите другое имя.'),
        CC_ERROR_ports:tr('No free ports for this bundle. Check the VPS listeners.','Недостаточно свободных портов. Проверьте службы на VPS.'),
        CC_ERROR_redirect:tr('Install iptables on the VPS and check access to the IPv4 NAT table.','Установите iptables на VPS и проверьте доступ к таблице NAT IPv4.'),
        CC_ERROR_space:tr('Free at least 110 MiB on the VPS.','Освободите на VPS не менее 110 МиБ.'),
        CC_ERROR_download:tr('Core download or checksum failed on the VPS. Check access to GitHub.','Ошибка загрузки или проверки ядра на VPS. Проверьте доступ к GitHub.'),
        CC_ERROR_existing:tr('A server already exists. Reuse its original bundle and TLS name or use a clean VPS.','Сервер уже настроен. Укажите исходные набор и имя TLS или возьмите чистый VPS.'),
        CC_ERROR_start:tr('Server failed to start. Check systemd and the ports.','Не удалось запустить сервер. Проверьте systemd и порты.'),
        CC_ERROR_config:tr('Concord rejected the server profile.','Concord не принял профиль сервера.'),
        CC_VERIFY:tr('The HTTPS test failed. The previous profile was kept. Check firewall rules or try a different protocol.','Проверка HTTPS не прошла. Предыдущий профиль сохранён. Проверьте файрвол или выберите другой протокол.'),
        CC_BUNDLE:tr('The core changed. Reload LuCI.','Ядро изменилось. Обновите LuCI.'),
        CC_SERVER:tr('Check SSH permissions, Python 3 and passwordless sudo on the server.','Проверьте права SSH, Python 3 и sudo без пароля на сервере.')
    };
    const run=fn=>async()=>{
        try { await fn(); } catch(err) { throw new Error(errors[err.message.split('\n')[0]]||err.message); }
    };
    const title=tr('Set up your VPS','Настроить свой VPS');
    const req=para(tr('Use your own Ubuntu Server 22.04, 24.04 or 26.04 LTS, or Debian 12 or 13, on x86-64 or ARM64. You need SSH, root or passwordless sudo and 110 MiB free. A public IPv4 address is enough.',
        'Нужен свой сервер с Ubuntu Server 22.04, 24.04 или 26.04 LTS либо Debian 12 или 13, x86-64 или ARM64. Требуются SSH, root или sudo без пароля и 110 МиБ свободного места. Достаточно публичного IPv4.'));
    const cancel=()=>button(tr('Back','Назад'),back);
    if (!status.tools) return show(title,req,para(tr('The router needs openssh-client and openssh-keygen. This also sets OpenSSH as the outgoing SSH client. The router SSH server stays unchanged.',
        'Роутеру нужны openssh-client и openssh-keygen. Исходящие подключения SSH будут использовать OpenSSH. Служба SSH на роутере не изменится.')),
        row(button(tr('Install SSH tools','Установить компоненты SSH'),run(async()=>{await action('server-tools');await reopen();}),true),cancel()));
    const input=(value,hint='')=>E('input',{type:'text',value,placeholder:hint,autocomplete:'off',spellcheck:'false',autocapitalize:'none'});
    const host=input('','203.0.113.10'), port=input('22'), user=input('root'), domain=input('',tr('Automatic','Автоматически'));
    const label=input('',tr('Germany','Германия'));
    const text=tr('Server IPv4 or hostname','IPv4 или адрес сервера');
    const authBox=E('div',{class:'cc-stack'}), ports=E('div',{class:'cc-ports'});
    const grid=(...items)=>E('div',{class:'cc-grid'},items);
    const submit=button(tr('Check SSH host','Проверить SSH'),run(prepare),true);
    let primary=0, capture=mode.trim()==='local'||!profile?'local':'lan';
    const protocol=select(serverNames.slice(0,count).map((v,i)=>[String(i),v]),'0',v=>{primary=Number(v);});
    const coverage=select([['local',tr('Router only','Только роутер')],['lan',tr('Wi-Fi and wired devices','Устройства Wi-Fi и LAN')]],capture,v=>{capture=v;});
    const choices=()=>grid(field(profile?tr('Protocol to test','Протокол для проверки'):tr('First connection','Первое подключение'),protocol),
        profile?para(tr('Your existing servers, rules and device settings will stay in place.','Существующие серверы, правила и настройки устройств сохранятся.')):field(tr('Devices','Устройства'),coverage));
    function reset(){
        authBox.replaceChildren();
        const h=host.value.trim();
        domain.placeholder=/^[0-9.]+$/.test(h)?h.replace(/\./g,'-')+'.sslip.io':h||tr('Automatic','Автоматически');
    }
    for (const el of [host,port,user,domain,label]) el.oninput=reset;
    reset();
    const settings=E('div',{class:'cc-settings'},[
        grid(field(tr('Server name','Название сервера'),label),field(text,host)),grid(field(tr('SSH user','Пользователь SSH'),user),field(tr('SSH port','Порт SSH'),port)),
        para(tr('Use a name such as Germany or Moscow. Leave it empty to use the address. To refresh a saved server, enter its existing name and address.',
            'Назовите сервер, например «Германия» или «Москва». Без имени используем адрес. Для обновления укажите сохранённые имя и адрес.')),
        field(tr('TLS name (SNI)','Имя TLS (SNI)'),domain),
        para(tr('Leave blank to use the server hostname or an IP-based sslip.io name. For your own domain, set a single DNS A record to this IPv4 without a CDN. The server checks DNS and generates a pinned certificate.',
        'По умолчанию используется адрес сервера или имя sslip.io на основе IP. Для своего домена создайте одну A-запись на IPv4 сервера без CDN. Мастер проверит DNS и создаст сертификат с проверкой отпечатка.')),
        para(tr('The VPS will choose free random ports. Hysteria 2 will switch between 32 UDP ports every 10–20 seconds. The installer adds one iptables redirect for this range. You will see which ports to allow before connecting.',
            'VPS выберет случайные свободные порты. Hysteria 2 будет менять порт каждые 10–20 секунд в диапазоне из 32 UDP-портов. Мастер добавит одно правило перенаправления iptables и покажет, какие порты открыть перед подключением.')),
        choices()
    ]);
    show(title,req,para(active[0].toUpperCase()+active.slice(1)+' · '+tr('Only protocols supported by both the installed bundle and the server are configured.','Настроятся только протоколы, которые поддерживают и установленный набор, и сервер.')),
        settings,row(submit,cancel()),authBox);
    async function prepare(){
        reset();
        const h=host.value.trim(), u=user.value.trim(), d=(domain.value.trim()||domain.placeholder).toLowerCase();
        if (!/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/.test(h)||!/^[a-z_][a-z0-9_-]{0,30}$/.test(u)||
            !/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,63}$/.test(d)) throw new Error('CC_ADDRESS');
        const name=label.value.trim()||h;
        const existing=routes.checkLabel(name,h);
        if (existing&&!window.confirm(tr('Refresh this server and its bridges with the credentials from the VPS?',
            'Обновить данные подключения к этому серверу и связанным мостам с VPS?'))) return;
        const {token,pub,fingerprint}=await action('server-prepare',h,port.value.trim(),u);
        if (!/^[a-f0-9]{32}$/.test(token)||!/^ssh-ed25519 [a-zA-Z0-9+/=]+ cc-[a-f0-9]{32}$/.test(pub)) throw new Error('CC_SERVER');
        let verified=false,auth='temporary';
        const code=s=>E('pre',{class:'cc-command'},document.createTextNode(s));
        const login=E('div',{class:'cc-stack'});
        const secret=E('input',{type:'password',autocomplete:'new-password'});
        const key=E('textarea',{autocomplete:'off',rows:5,spellcheck:'false'});
        const expiry=new Date(Date.now()+900000).toISOString().slice(0,19).replace(/[^0-9]/g,'')+'Z';
        const command='umask 077; mkdir -p ~/.ssh && echo \'restrict,expiry-time="'+expiry+'",command="sed -i /cc-'+token+'$/d ~/.ssh/authorized_keys && exec '+(u==='root'?'':'sudo -n ')+'python3 -" '+pub+'\' >> ~/.ssh/authorized_keys';
        const options=[['temporary',tr('One-time command','Разовая команда')]];
        if (location.protocol==='https:') options.push(['password',tr('SSH password','Пароль SSH')],['key',tr('SSH private key','Закрытый ключ SSH')]);
        function method(v){
            auth=v; key.value=secret.value='';
            if (v==='temporary') return login.replaceChildren(para(tr('Run this once in your hosting console as ','Выполните один раз в консоли хостинга от имени ')+u+'. '+tr('It adds a temporary SSH key removed on use. Use within 15 minutes. Password and private key entry require HTTPS LuCI.','Временный ключ SSH удалится при подключении. Используйте в течение 15 минут. Ввод пароля и закрытого ключа доступен в LuCI по HTTPS.')),
                code(command),button(tr('Copy command','Скопировать команду'),async()=>{if(navigator.clipboard) await navigator.clipboard.writeText(command);else window.prompt(tr('Copy this command','Скопируйте команду'),command);}));
            login.replaceChildren(v==='key'?field(tr('Unencrypted OpenSSH key','Ключ OpenSSH без парольной фразы'),key):field(tr('SSH password','Пароль SSH'),secret));
        }
        method(auth);
        const install=button(tr('Install server','Установить сервер'),run(async()=>{
            if (!verified) throw new Error(tr('Verify the SSH fingerprint first.','Сначала сверьте отпечаток SSH.'));
            if (!window.confirm(tr('Install a system service on ','Установить системную службу на ')+h+'?')) return;
            if (auth!=='temporary') {
                const value=auth==='key'?key.value.trim():secret.value;
                if(!value||value.length>12000) throw new Error('CC_AUTH');
                await writeSecret(JSON.stringify({token,value}));
                key.value=secret.value='';
            }
            let receipt;
            try {
                receipt=await deployServer(action,call,token,auth,d,active);
            } catch (e) {
                reset();
                throw e;
            }
            const nodes=serverNodes(active,h,d,receipt);
            const transport=['TCP','UDP','TCP','TCP/UDP','UDP','TCP','TCP','TCP','TCP'];
            ports.replaceChildren(...nodes.map((node,i)=>E('div',{},[
                E('span',{},serverNames[i]),E('code',{},(node.ports||node.port)+' '+transport[i])])));
            const connect=button(profile?tr('Test and add','Проверить и добавить'):tr('Connect','Подключить'),run(async()=>{
                await apply(routes.add(name,nodes,primary),profile?mode.trim():capture,token);
            }),true);
            show(name,para(h+' · '+d),
                para(tr('Server ready. Allow these ports in the provider firewall and on the VPS. For Hysteria 2 allow the full UDP range at the provider and its first port on the VPS after redirection. Continue to test the connection.',
                'Сервер готов. Разрешите входящие порты в панели хостинга и на VPS. Для Hysteria 2 откройте у хостера весь диапазон UDP, на VPS после перенаправления достаточно первого порта. Продолжите для проверки подключения.')),
                ports,E('div',{class:'cc-settings'},[choices()]),
                row(connect,cancel()));
            ports.scrollIntoView({block:'start'});
        }),true);
        authBox.replaceChildren(para(tr('Compare the SSH host fingerprint with this command in the VPS console.','Сверьте отпечаток SSH с выводом команды в консоли VPS.')),
            code('ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub'),code(fingerprint),
            toggle(tr('The fingerprints match','Отпечатки совпадают'),false,v=>{verified=v;}),
            field(tr('SSH access','Доступ по SSH'),select(options,auth,method)),login,
            para(tr('The installer checks the OS, ports and target site, verifies the download and starts Concord. It does not open the firewall. The router tests HTTPS to example.org before accepting the profile.',
                'Мастер проверит ОС, порты и сайт, сверит загрузку и запустит Concord. Входящий доступ нужно разрешить самостоятельно. Роутер проверит HTTPS-запрос к example.org перед сохранением профиля.')),row(install));
        authBox.scrollIntoView({block:'start'});
    }
};
})();
