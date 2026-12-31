'use strict';
(() => {
// Protocol, port, display name and subscription are not host identities.
function serverKey(address) {
    if (typeof address!=='string') return '';
    // Strip an explicit port only on a name, IPv4 or bracketed IPv6.
    const host=address.trim().toLowerCase().replace(/^(\[[^\]]+\]|[^:]+):\d+$/,'$1').replace(/\.$/,'');
    if (!host || /[\s/@?#\\]/.test(host)) return '';
    // Never pass names to URL. It can turn numeric labels into IPv4.
    if (!host.includes(':')) return /[\[\]]/.test(host)?'':host;
    try {
        return new URL('http://'+(host.startsWith('[')?host:'['+host+']')).hostname;
    } catch (_) { return ''; }
}

// The controller lists current names but omits their host. Match by exact
// name, never by order. Discard all other cached fields after parsing.
window.CCProviderHosts=async function(source,live,readCache,readProxies) {
    const providers=CCYaml.parse(source,{maxAliasCount:100})?.['proxy-providers']||{};
    // Concord omits inline providers from its updatable inventory. Only use
    // names exposed by the running core, including its filters and overrides.
    const missing=new Set(Object.keys(providers).filter(feed=>providers[feed]?.type==='inline' &&
        !/^cc-hop-\d+$/.test(feed) && !live[feed]?.proxies?.length));
    if (missing.size && readProxies) {
        try {
            const all=await readProxies();
            const groups=new Map();
            for (const [name,node] of Object.entries(all)) {
                const feed=node?.['provider-name'];
                if (!missing.has(feed)) continue;
                if (!groups.has(feed)) groups.set(feed,[]);
                groups.get(feed).push({name,type:node.type});
            }
            for (const [feed,proxies] of groups)
                Object.defineProperty(live,feed,{value:{proxies},enumerable:true,configurable:true});
        } catch (_) { /* Keep file and HTTP providers usable if this read fails. */ }
    }
    for (const [feed,provider] of Object.entries(providers)) {
        const nodes=live[feed]?.proxies;
        if (!Array.isArray(nodes)||!nodes.length||/^cc-hop-\d+$/.test(feed)) continue;
        const override=provider?.override||{};
        if (override['proxy-name']?.length) continue;
        try {
            let list=provider.payload;
            if (provider.type!=='inline') {
                const path=provider.path?.replace(/^\.\//,'');
                if (typeof path!=='string'||!/^(providers|proxy_providers)\/[a-zA-Z0-9_%.-]+$/.test(path)) continue;
                const text=await readCache(path);
                const cache=CCYaml.parse(text,{maxAliasCount:100});
                list=Array.isArray(cache)?cache:cache?.proxies;
            }
            if (!Array.isArray(list)) continue;
            const hosts=new Map();
            for (const n of list) {
                if (typeof n?.name!=='string') continue;
                const name=(override['additional-prefix']||'')+n.name+(override['additional-suffix']||'');
                const host=serverKey(n.server);
                hosts.set(name,hosts.has(name)&&hosts.get(name)!==host?'':host);
            }
            for (const node of nodes) {
                if (hosts.has(node.name)) node.server=hosts.get(node.name);
            }
        } catch (_) { /* Missing or unrecognized caches cannot identify a server. */ }
    }
    return live;
};

// Only names are tracked here. Credentials live exclusively in normal YAML nodes.
window.CCRoutes=function(source,tr=(en)=>en,live={},edit=false) {
    const fail=(en,ru)=>{throw new Error(tr(en,ru));};
    const initial=!source.trim();
    const prefix='# cc-vps: ';
    const lines=source.split('\n');
    const tags=lines.filter(line=>line.startsWith(prefix));
    const legacy=lines.includes('# Concord Clash server');
    const raw=initial?'# Concord Clash server\nmode: rule\nlog-level: info\nipv6: false\nrules:\n  - MATCH,Proxy\n':
        lines.filter(line=>!line.startsWith(prefix)).join('\n');
    const doc=CCYaml.parseDocument(raw,{prettyErrors:false});
    if (doc.errors.length||!CCYaml.isMap(doc.contents)) fail('Check the YAML profile.','Проверьте YAML профиля.');
    const data=doc.toJS({maxAliasCount:100});
    const nodes=data.proxies||[], groups=data['proxy-groups']||[];
    const invalid=()=>fail('Check proxies, proxy groups and # cc-vps in YAML.','Проверьте узлы, группы и # cc-vps в YAML.');
    if (!Array.isArray(nodes)||!Array.isArray(groups)||tags.length>1) invalid();
    const byName=new Map(nodes.map(n=>[n.name,n]));
    const names=new Set([...byName.keys(),...groups.map(g=>g.name),'DIRECT','REJECT','GLOBAL']);
    const direct=nodes.filter(n=>typeof n.server==='string' && n.server && !n['dialer-proxy'] && !n['realm-opts'] &&
        typeof n.name==='string' && !/[,\r\n/]/.test(n.name));
    let state={group:initial||legacy?'Proxy':'VPS routes',servers:[],bridges:[]};
    if (tags.length) {
        try {state=JSON.parse(tags[0].slice(prefix.length));} catch (_) {invalid();}
    } else if (legacy) {
        const old=direct.filter(n=>n.name==='VPS-'+n.type);
        if (old.length) state.servers.push({label:'VPS',names:old.map(n=>n.name)});
    } else {
        for(let i=2;names.has(state.group);i++) state.group='VPS routes '+i;
    }
    if (!state||typeof state.group!=='string'||!Array.isArray(state.servers)||!Array.isArray(state.bridges)) invalid();
    const {servers,bridges,group}=state;
    for (const s of servers) {
        if (!s||typeof s.label!=='string'||!Array.isArray(s.names)||!s.names.length||
            s.names.some(name=>!direct.includes(byName.get(name)))) invalid();
    }
    // Bind to the provider and exact node name, never to its position or credentials.
    const providers=data['proxy-providers']||{};
    const feeds=Object.keys(providers).filter(id=>!bridges.some(b=>b?.mirror===id));
    const hosts=new Map(direct.map(n=>[n.name,serverKey(n.server)]));
    const known=new Map(), members=[];
    for (const b of bridges) {
        if (!b) invalid();
        for (const n of [b.first,b.last]) {
            if (!n) continue;
            if (!feeds.includes(n.feed)||typeof n.node!=='string'||typeof n.name!=='string') invalid();
            known.set(n.name,n);
        }
    }
    const label=name=>name.replaceAll(',','，').replaceAll('/','／').replace(/[\x00-\x1f]/g,' ');
    const reserved=new Set([...names,...known.keys()]);
    const ids=new Map([...known.values()].map(n=>[JSON.stringify([n.feed,n.node]),n.name]));
    for (const feed of feeds) {
        const seen=new Set();
        for (const item of live[feed]?.proxies||[]) {
            const node=item?.name;
            if (typeof node!=='string'||!node||seen.has(node)||/[\x00-\x1f]/.test(node)||
                /^(direct|reject|pass|compatible)$/i.test(item.type)) continue;
            seen.add(node);
            const base=label(feed)+' · '+label(node);
            let name=ids.get(JSON.stringify([feed,node]));
            if (!name) {
                name=base;
                for(let i=2;reserved.has(name);i++) name=base+' ('+i+')';
            }
            const n={feed,node,name};
            reserved.add(name);
            known.set(name,n);
            members.push(n);
            hosts.set(name,serverKey(item.server));
        }
    }
    const visited=new Map([...direct,...known.values()].map(n=>[n.name,new Set([hosts.get(n.name)])]));
    const endpoints=[...direct,...members].filter(n=>hosts.get(n.name));
    const active=new Set(endpoints.map(n=>n.name));
    const conflicts=new Set();
    const hostCount=new Set(endpoints.map(n=>hosts.get(n.name))).size;
    const exits=entry=>endpoints.filter(n=>active.has(entry)&&!visited.get(entry).has(hosts.get(n.name))).map(n=>n.name);
    const groupByName=new Map(groups.map(g=>[g.name,g]));
    for (const b of bridges) {
        if (visited.has(b.name)||!visited.has(b.entry)) invalid();
        const last=b.last||byName.get(b.exit),node=byName.get(b.name);
        if (!last) invalid();
        if (!!b.first!==!!b.via||!!b.last!==!!b.mirror) invalid();
        if (b.first && (b.first.name!==b.entry||!/^cc-via-\d+$/.test(b.via)||!groupByName.has(b.via))) invalid();
        if (b.last) {
            if (b.last.name!==b.exit||!/^cc-hop-\d+$/.test(b.mirror)||groupByName.get(b.name)?.use?.[0]!==b.mirror||
                providers[b.mirror]?.override?.['dialer-proxy']!==(b.via||b.entry)) invalid();
        } else if (!direct.includes(last)||node?.['dialer-proxy']!==(b.via||b.entry)||
            node.server!==last.server||node.type!==last.type) invalid();
        // Old routes may already repeat a host or acquire a collision after
        // a refresh. Keep them removable without breaking the whole page.
        const path=visited.get(b.entry), end=hosts.get(b.exit);
        visited.set(b.name,new Set([...path,end]));
        if (conflicts.has(b.entry)||(end&&path.has(end))) conflicts.add(b.name);
        else if (active.has(b.entry)&&active.has(b.exit)) active.add(b.name);
    }
    const entries=[...active].filter(name=>visited.get(name).size<hostCount);
    const groupIndex=groups.findIndex(g=>g.name===group);
    const selector=groups[groupIndex];
    if (selector && (selector.type!=='select'||!Array.isArray(selector.proxies))) invalid();
    if (groupIndex<0 && names.has(group)) invalid();
    function sequence(path) {
        if (!doc.hasIn(path)) doc.setIn(path,doc.createNode([]));
        const seq=doc.getIn(path);
        if (!CCYaml.isSeq(seq)) invalid();
        return seq;
    }
    function result(target='') {
        return {target,text:prefix+JSON.stringify(state)+'\n'+doc.toString({lineWidth:0})};
    }
    function append(items,target) {
        const pool=items.length&&sequence(['proxies']);
        for (const item of items) {
            if (names.has(item.name)) fail('This route already exists.','Такой маршрут уже существует.');
            pool.items.push(doc.createNode(item));
        }
        const ordered=[target,...items.map(n=>n.name).filter(n=>n!==target)];
        if (selector) {
            const members=sequence(['proxy-groups',groupIndex,'proxies']);
            for (const name of ordered) members.items.push(doc.createNode(name));
        } else sequence(['proxy-groups']).items.push(doc.createNode({name:group,type:'select',proxies:ordered}));
        return result(target);
    }
    function checkLabel(label,host) {
        if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,62}$/u.test(label))
            fail('Use up to 63 letters, digits, spaces, dots, hyphens or underscores.','До 63 букв, цифр, пробелов, точек, дефисов или подчёркиваний.');
        const key=serverKey(host);
        const same=servers.find(s=>s.label===label&&s.names.every(n=>hosts.get(n)===key));
        if (same) return same;
        if (servers.some(s=>s.label.toLowerCase()===label.toLowerCase()||
            s.names.some(n=>hosts.get(n)===key)))
            fail('This server or name is already in the profile.','Сервер или имя уже есть в профиле.');
    }
    function add(label,items,primary) {
        if (!items[primary]) invalid();
        const existing=checkLabel(label,items[0].server);
        if (existing) {
            const updates=new Map();
            for (const name of existing.names) {
                const node=items.find(n=>n.type===byName.get(name).type);
                if (!node) invalid();
                updates.set(name,{...node,name});
            }
            if (updates.size!==items.length) invalid();
            // The bridge is a separate outbound. Keep its credentials in sync with its exit.
            for (const b of bridges) {
                if (updates.has(b.exit)) updates.set(b.name,{...updates.get(b.exit),name:b.name,'dialer-proxy':b.via||b.entry});
            }
            const pool=sequence(['proxies']);
            nodes.forEach((node,i)=>{
                if (updates.has(node.name)) pool.items[i]=doc.createNode(updates.get(node.name));
            });
            return result(existing.names.find(n=>byName.get(n).type===items[primary].type));
        }
        const renamed=items.map(n=>({...n,name:label+' · '+n.type}));
        servers.push({label,names:renamed.map(n=>n.name)});
        return append(renamed,renamed[primary].name);
    }
    function attach(feed,url) {
        if (!/^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,62}$/u.test(feed)||Object.hasOwn(providers,feed)||feed==='default'||
            names.has(feed)||feed===group||/^cc-(via|hop)-/.test(feed))
            fail('Use a unique subscription name.','Укажите уникальное имя подписки.');
        if (!/^https:\/\/[^\s]+$/i.test(url)||!new URL(url).hostname)
            fail('Use an HTTPS subscription URL.','Введите HTTPS-ссылку на подписку.');
        const path=feed==='subscription'?'./providers/subscription.yaml':'./providers/cc-'+encodeURIComponent(feed)+'.yaml';
        if (Object.values(providers).some(p=>p.path===path)) invalid();
        doc.setIn(['proxy-providers',feed],doc.createNode({type:'http',url,path,interval:3600,proxy:'DIRECT'}));
        sequence(['proxy-groups']).items.push(doc.createNode({name:feed,type:'select',use:[feed],'empty-fallback':'REJECT'}));
        const out=result();
        if (feed==='subscription'&&!lines.includes('# Concord Clash subscription')) out.text='# Concord Clash subscription\n'+out.text;
        out.provider=feed;
        return out;
    }
    function unique(prefix) {
        let i=1;
        while (reserved.has(prefix+i)||Object.hasOwn(providers,prefix+i)||group===prefix+i) i++;
        return prefix+i;
    }
    function pin(name,provider,member,hidden) {
        // Concord splits filter alternatives on a literal backtick.
        const filter='^'+member.replace(/[.*+?^\x24{}()|[\]\\]/g,'\\$&').replaceAll('\x60','\\x60')+'$';
        sequence(['proxy-groups']).items.push(doc.createNode({
            name,type:'select',use:[provider],filter,hidden,'empty-fallback':'REJECT'
        }));
    }
    function bridge(entry,exit) {
        if (!exits(entry).includes(exit))
            fail('Choose an exit that is not already on this route.','Выберите выход, которого ещё нет в маршруте.');
        const name=entry+' → '+exit;
        if (reserved.has(name)) fail('This route already exists.','Такой маршрут уже существует.');
        if (new TextEncoder().encode(name).length>800)
            fail('This route name is too long. Use shorter server names.','Название маршрута слишком длинное. Сократите имена серверов.');
        const first=known.get(entry),last=known.get(exit);
        const b={entry,exit,name,first,last};
        if (first) {
            b.via=bridges.find(other=>other.entry===entry)?.via;
            if (!b.via) {
                b.via=unique('cc-via-');
                pin(b.via,first.feed,first.node,true);
            }
        }
        bridges.push(b);
        const dialer=b.via||entry;
        if (!last) return append([{...byName.get(exit),name,'dialer-proxy':dialer}],name);
        // Concord watches this same cache file. Only the original feed downloads it.
        const source=providers[last.feed];
        const shared=bridges.find(other=>other.mirror&&other.entry===entry&&other.last?.feed===last.feed);
        if (shared) {
            b.mirror=shared.mirror;
            pin(name,b.mirror,b.mirror+' · '+last.node,false);
            return append([],name);
        }
        b.mirror=unique('cc-hop-');
        const prefix=b.mirror+' · ';
        const override={...source.override,'dialer-proxy':dialer,
            'additional-prefix':prefix+(source.override?.['additional-prefix']||'')};
        const mirror={type:'file',override};
        if (source.type==='inline') {
            mirror.type='inline';
            // Keep credentials and address edits in one place. Share the
            // original sequence, even if it is already a YAML alias.
            let payload=doc.getIn(['proxy-providers',last.feed,'payload']);
            if (CCYaml.isAlias(payload)) payload=payload.resolve(doc);
            if (!CCYaml.isSeq(payload)) invalid();
            mirror.payload=doc.createAlias(payload);
        } else {
            mirror.path=source.path||'./providers/'+b.mirror+'-source.yaml';
            if (!source.path) {
                for (let i=2;Object.values(providers).some(p=>p.path===mirror.path);i++)
                    mirror.path='./providers/'+b.mirror+'-source-'+i+'.yaml';
                doc.setIn(['proxy-providers',last.feed,'path'],mirror.path);
            }
        }
        for (const key of ['age-secret-key','filter','exclude-filter','exclude-type'])
            if (source[key]!=null) mirror[key]=source[key];
        doc.setIn(['proxy-providers',b.mirror],doc.createNode(mirror));
        pin(name,b.mirror,prefix+last.node,false);
        return append([],name);
    }
    function remove(removed,mirror) {
        const used=()=>fail('Change the rules, groups or bridges using this route first.','Сначала измените правила, группы или мосты, использующие этот маршрут.');
        if (bridges.some(b=>removed.has(b.entry)||removed.has(b.exit))) used();
        const refs=new Set(removed);
        const remaining=selector?.proxies.filter(n=>!removed.has(n))||[];
        if (!remaining.length) refs.add(group);
        const seen=new Set();
        function references(value) {
            if (typeof value==='string') return value.split(',').some(s=>refs.has(s.trim()));
            if (!value||typeof value!=='object'||seen.has(value)) return false;
            seen.add(value);
            return Object.values(value).some(references);
        }
        const otherNodes=nodes.filter(n=>!removed.has(n.name));
        const otherFeeds={...providers};
        if (mirror) {
            delete otherFeeds[mirror];
            refs.add(mirror);
        }
        if (references({...data,proxies:otherNodes,'proxy-providers':otherFeeds,
            'proxy-groups':groups.filter(g=>g.name!==group&&!removed.has(g.name))})||
            lines.some(l=>l.startsWith('# cc-disabled: ')&&[...refs].some(n=>l.includes(JSON.stringify(n))))) used();
        const drop=(path,values,match)=>{
            const seq=sequence(path);
            seq.items=seq.items.filter((_,i)=>!match(values[i]));
        };
        if (nodes.length) drop(['proxies'],nodes,n=>removed.has(n.name));
        if (selector && remaining.length) drop(['proxy-groups',groupIndex,'proxies'],selector.proxies,n=>removed.has(n));
        if (groups.length) drop(['proxy-groups'],groups,g=>removed.has(g.name)||(!remaining.length&&g.name===group));
        if (mirror) doc.deleteIn(['proxy-providers',mirror]);
        return result();
    }
    function removeServer(label) {
        const server=servers.find(s=>s.label===label);
        if (!server) invalid();
        state.servers=servers.filter(s=>s!==server);
        return remove(new Set(server.names));
    }
    function removeBridge(name) {
        const link=bridges.find(b=>b.name===name);
        if (!link) invalid();
        state.bridges=bridges.filter(b=>b.name!==name);
        const removed=new Set([name]);
        if (link.via&&!state.bridges.some(b=>b.via===link.via)) removed.add(link.via);
        return remove(removed,state.bridges.some(b=>b.mirror===link.mirror)?null:link.mirror);
    }
    const rules=data.rules||[];
    const index=Array.isArray(rules)?rules.findIndex(r=>typeof r==='string' && /^MATCH,[^,]+$/.test(r)):-1;
    const fallback=index<0?'':rules[index].split(',')[1].trim();
    const choices=selector?[...new Set([fallback,group,...selector.proxies,...groups.filter(g=>!g.hidden).map(g=>g.name),'DIRECT']
        .filter(n=>typeof n==='string'&&n&&!/[,\r\n]/.test(n)))]:[];
    const canUse=index>=0 && (!data.mode||data.mode==='rule');
    function use(name) {
        if (!canUse||!choices.includes(name)||conflicts.has(name)||name===fallback) fail('Choose a different route.','Выберите другой маршрут.');
        doc.setIn(['rules',index],'MATCH,'+name);
        return result(bridges.some(b=>b.name===name)||direct.some(n=>n.name===name)?name:'');
    }
    // A failed probe must leave the form reusable, including its original inventory.
    if (edit) return {attach,add,bridge,removeServer,removeBridge,use};
    const operation=key=>(...args)=>window.CCRoutes(source,tr,live,true)[key](...args);
    return {direct,servers,bridges,group,members,feeds,active,hosts,hostCount,conflicts,attach:operation('attach'),entries,exits,checkLabel,canUse,fallback,choices,
        add:operation('add'),bridge:operation('bridge'),use:operation('use'),
        removeServer:operation('removeServer'),removeBridge:operation('removeBridge')};
};
window.CCServerList=function({E,tr,show,field,row,para,more,select,button,routes,openServer,refresh,reloadRoutes,apply}) {
    const {direct,servers,bridges,group}=routes;
    const title=tr('Servers and bridges','Серверы и мосты');
    const card=(title,body,action)=>E('div',{class:'cc-endpoint'},[
        E('div',{},[E('strong',{},document.createTextNode(title)),para(body)]),action]);
    const remove=(name,fn)=>button(tr('Remove','Убрать'),()=>{
        if(window.confirm(tr('Remove this route or server from the router profile? The VPS service will keep running.',
            'Убрать маршрут или сервер из профиля роутера? Служба на VPS продолжит работать.')+'\n'+name)) return apply(fn());
    });
    const section=(name,...items)=>E('section',{class:'cc-group'},[E('h4',{},name),...items]);
    const grid=(...items)=>E('div',{class:'cc-grid'},items);
    const name=E('input',{type:'text',placeholder:tr('For example, Work','Например, Работа'),maxlength:63});
    const url=E('input',{type:'password',autocomplete:'off',placeholder:'https://…'});
    const addFeed=more(tr('Add a subscription','Добавить подписку'),
        grid(field(tr('Subscription name','Имя подписки'),name),field(tr('HTTPS link','HTTPS-ссылка'),url)),
        row(button(tr('Check and add','Проверить и добавить'),()=>apply(routes.attach(name.value.trim(),url.value.trim())),true)));
    const parts=[row(button(tr('Add VPS','Добавить VPS'),openServer,true)),addFeed,
        para(tr('Each server stays available directly. Use Lists for individual domains or choose a route in MetaCubeXD.',
            'Каждый сервер доступен напрямую. Назначайте маршруты доменам в «Списках» или выбирайте их в MetaCubeXD.'))];
    if (routes.feeds.length) parts.push(section(tr('Subscriptions','Подписки'),
        ...routes.feeds.map(feed=>para(feed+' · '+tr('Nodes: ','Узлов: ')+routes.members.filter(n=>n.feed===feed).length)),
        para(tr('Choose a node below by subscription and name. Start Concord to see live nodes. A missing node blocks its route until it returns.',
            'Узлы указаны ниже по имени подписки и сервера. Для загрузки запустите Concord. Если узел исчезнет, его маршрут будет заблокирован до возвращения.')),
        row(button(tr('Reload node list','Обновить список узлов'),refresh))));
    if (routes.members.some(n=>!routes.hosts.get(n.name))) parts.push(para(tr(
        'Nodes without a verified server address are excluded from bridges. Refresh the subscription or use a Clash YAML feed.',
        'Узлы без подтверждённого адреса исключены из мостов. Обновите подписку или используйте подписку в формате Clash YAML.')));
    function inventory(title,cards) {
        if (cards.length<=4) return cards;
        const filter=E('input',{type:'search',placeholder:tr('Name or protocol','Имя или протокол')});
        filter.oninput=()=>{
            for (const item of cards) item.style.display=item.textContent.toLowerCase().includes(filter.value.trim().toLowerCase())?'':'none';
        };
        return [more(title+' ('+cards.length+')',field(tr('Search','Поиск'),filter),...cards)];
    }
    const hosts=servers.map(s=>{
        const nodes=s.names.map(name=>direct.find(n=>n.name===name));
        return card(s.label,nodes[0].server+' · '+nodes.map(n=>n.type).join(', '),
            remove(s.label,()=>routes.removeServer(s.label)));
    });
    parts.push(...inventory(tr('Saved servers','Сохранённые серверы'),hosts));
    const saved=bridges.map(b=>card(b.name,routes.conflicts.has(b.name)?
        tr('This saved route repeats a server. Switch its rules to another route and remove it.',
            'В сохранённом маршруте повторяется сервер. Перенесите правила на другой маршрут и удалите этот мост.'):routes.active.has(b.name)?tr('Traffic leaves through ','Выход через ')+b.exit:tr('Node unavailable','Узел недоступен'),
        remove(b.name,()=>routes.removeBridge(b.name))));
    const items=inventory(tr('Saved bridges','Сохранённые мосты'),saved);
    if (routes.entries.length) {
        const choices=routes.entries;
        const box=E('div',{});
        const labels=names=>names.map(name=>[name,routes.hosts.get(name)?name+' · '+routes.hosts.get(name):name]);
        const entry=select(labels(choices),choices[0],update);
        const preview=para('');
        const reverse=button(tr('Swap servers','Поменять местами'),()=>{
            const previous=entry.value;
            entry.value=exit.value;
            update();
            exit.value=previous;
            describe();
        });
        let exit;
        const create=button(tr('Test and add bridge','Проверить и добавить мост'),async()=>{
            const from=entry.value, to=exit.value;
            const current=routes.feeds.length?await reloadRoutes():routes;
            if (!current.exits(from).includes(to))
                throw new Error(tr('The route changed. Reload the node list and select two different servers.',
                    'Маршрут изменился. Обновите список узлов и выберите два разных сервера.'));
            return apply(current.bridge(from,to));
        },true);
        function update(){
            const targets=routes.exits(entry.value);
            exit=select(labels(targets),targets.includes(exit?.value)?exit.value:targets[0],describe);
            box.replaceChildren(field(tr('2. Exit server','2. Сервер выхода'),exit));
            describe();
        }
        function describe(){
            reverse.disabled=bridges.some(b=>b.name===entry.value);
            create.disabled=bridges.some(b=>b.entry===entry.value&&b.exit===exit.value);
            preview.textContent=tr('Router → ','Роутер → ')+entry.value+' → '+exit.value+tr(' → Internet',' → Интернет')+
                (create.disabled?tr(' · Already added',' · Уже добавлен'):'');
        }
        update();
        items.push(para(tr('Choose any server or saved bridge as the dialer, then choose the exit. Each step uses its own protocol. No SSH or changes on the servers are needed.',
            'Выберите входной сервер или готовый мост, затем выход. У каждого узла свой протокол. Для создания моста SSH и изменения на VPS не нужны.')),
            grid(field(tr('1. Server or bridge (dialer)','1. Сервер или мост (dialer)'),entry),box),preview,
            row(create,reverse));
    } else if (routes.hostCount===1) items.push(para(tr(
        'Only one server address is available. Different ports or protocols on that server are not separate hops. Add a VPS or a subscription with another server.',
        'Доступен один адрес сервера. Разные протоколы и порты на нём не образуют мост. Добавьте VPS или подписку с другим сервером.')));
    else items.push(para(tr('Add at least two nodes from a subscription, a VPS or the YAML proxies list.',
        'Добавьте хотя бы два узла из подписки, своих VPS или раздела proxies в YAML.')));
    parts.push(section(tr('Bridges','Мосты'),...items));
    if (routes.choices.length && routes.canUse) {
        const change=button(tr('Apply route','Применить маршрут'),()=>apply(routes.use(target.value)));
        const target=select(routes.choices.filter(name=>name===routes.fallback||!routes.conflicts.has(name)),routes.fallback,v=>{change.disabled=v===routes.fallback;});
        change.disabled=true;
        parts.push(section(tr('Default route','Маршрут по умолчанию'),
            para(tr('Only unmatched traffic uses this route. Select the group to switch in MetaCubeXD. Earlier rules keep their priority.',
                'Сюда отправится трафик, не попавший под правила. Для переключения в MetaCubeXD выберите группу.')),
            field(tr('Unmatched traffic (MATCH)','Остальной трафик (MATCH)'),target),
            row(change)));
    }
    parts.push(para(tr('Saving restarts Concord briefly. The previous profile can be restored from Overview until reboot.',
        'При сохранении Concord ненадолго перезапустится. До перезагрузки предыдущий профиль можно вернуть в «Обзоре».')));
    show(title,E('div',{class:'cc-settings'},parts));
};
})();
