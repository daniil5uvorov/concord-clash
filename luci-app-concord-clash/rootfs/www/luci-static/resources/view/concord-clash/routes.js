'use strict';
(() => {
// Only names are tracked here. Credentials live exclusively in normal YAML nodes.
window.CCRoutes=function(source,tr=(en)=>en,edit=false) {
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
    // A saved route can itself dial the next outbound. Parents precede children.
    const host=n=>n.server.toLowerCase().replace(/\.$/,'');
    const visited=new Map(direct.map(n=>[n.name,new Set([host(n)])]));
    const hostCount=new Set(direct.map(host)).size;
    const exits=entry=>direct.filter(n=>visited.has(entry)&&!visited.get(entry).has(host(n))).map(n=>n.name);
    for (const b of bridges) {
        if (!b||visited.has(b.name)||!byName.has(b.name)||!visited.has(b.entry)) invalid();
        const last=byName.get(b.exit),node=byName.get(b.name);
        if (!direct.includes(last)||visited.get(b.entry).has(host(last))||
            node['dialer-proxy']!==b.entry||node.server!==last.server||node.type!==last.type) invalid();
        visited.set(b.name,new Set([...visited.get(b.entry),host(last)]));
    }
    const entries=[...visited.keys()].filter(name=>visited.get(name).size<hostCount);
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
        const pool=sequence(['proxies']);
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
        const same=servers.find(s=>s.label===label&&s.names.every(n=>byName.get(n).server.toLowerCase()===host.toLowerCase()));
        if (same) return same;
        if (servers.some(s=>s.label.toLowerCase()===label.toLowerCase()||
            s.names.some(n=>byName.get(n).server.toLowerCase()===host.toLowerCase())))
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
                if (updates.has(b.exit)) updates.set(b.name,{...updates.get(b.exit),name:b.name,'dialer-proxy':b.entry});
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
    function bridge(entry,exit) {
        const last=byName.get(exit);
        if (!exits(entry).includes(exit))
            fail('Choose an exit that is not already on this route.','Выберите выход, которого ещё нет в маршруте.');
        const name=entry+' → '+exit;
        if (new TextEncoder().encode(name).length>800)
            fail('This route name is too long. Use shorter server names.','Название маршрута слишком длинное. Сократите имена серверов.');
        bridges.push({entry,exit,name});
        return append([{...last,name,'dialer-proxy':entry}],name);
    }
    function remove(removed) {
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
        if (references({...data,proxies:otherNodes,'proxy-groups':groups.filter(g=>g.name!==group)})||
            lines.some(l=>l.startsWith('# cc-disabled: ')&&[...refs].some(n=>l.includes(JSON.stringify(n))))) used();
        const drop=(path,values,match)=>{
            const seq=sequence(path);
            seq.items=seq.items.filter((_,i)=>!match(values[i]));
        };
        drop(['proxies'],nodes,n=>removed.has(n.name));
        if (selector && remaining.length) drop(['proxy-groups',groupIndex,'proxies'],selector.proxies,n=>removed.has(n));
        else if (selector) drop(['proxy-groups'],groups,g=>g.name===group);
        return result();
    }
    function removeServer(label) {
        const server=servers.find(s=>s.label===label);
        if (!server) invalid();
        state.servers=servers.filter(s=>s!==server);
        return remove(new Set(server.names));
    }
    function removeBridge(name) {
        if (!bridges.some(b=>b.name===name)) invalid();
        state.bridges=bridges.filter(b=>b.name!==name);
        return remove(new Set([name]));
    }
    const rules=data.rules||[];
    const index=Array.isArray(rules)?rules.findIndex(r=>typeof r==='string' && /^MATCH,[^,]+$/.test(r)):-1;
    const fallback=index<0?'':rules[index].split(',')[1].trim();
    const choices=selector?[...new Set([fallback,group,...selector.proxies,...groups.map(g=>g.name),'DIRECT']
        .filter(n=>typeof n==='string'&&n&&!/[,\r\n]/.test(n)))]:[];
    const canUse=index>=0 && (!data.mode||data.mode==='rule');
    function use(name) {
        if (!canUse||!choices.includes(name)||name===fallback) fail('Choose a different route.','Выберите другой маршрут.');
        doc.setIn(['rules',index],'MATCH,'+name);
        return result(bridges.some(b=>b.name===name)||direct.some(n=>n.name===name)?name:'');
    }
    // A failed probe must leave the form reusable, including its original inventory.
    if (edit) return {add,bridge,removeServer,removeBridge,use};
    const operation=key=>(...args)=>window.CCRoutes(source,tr,true)[key](...args);
    return {direct,servers,bridges,group,entries,exits,checkLabel,canUse,fallback,choices,
        add:operation('add'),bridge:operation('bridge'),use:operation('use'),
        removeServer:operation('removeServer'),removeBridge:operation('removeBridge')};
};
window.CCServerList=function({E,tr,show,field,row,para,more,select,button,routes,openServer,apply}) {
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
    const parts=[row(button(tr('Add VPS','Добавить VPS'),openServer,true)),
        para(tr('Each server stays available directly. Use Lists for individual domains or choose a route in MetaCubeXD.',
            'Каждый сервер доступен напрямую. Назначайте маршруты доменам в «Списках» или выбирайте их в MetaCubeXD.'))];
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
    const saved=bridges.map(b=>card(b.name,tr('Traffic leaves through ','Выход через ')+b.exit,
        remove(b.name,()=>routes.removeBridge(b.name))));
    const items=inventory(tr('Saved bridges','Сохранённые мосты'),saved);
    if (routes.entries.length) {
        const choices=routes.entries;
        const box=E('div',{});
        const entry=select(choices,choices[0],update);
        const preview=para('');
        const reverse=button(tr('Swap servers','Поменять местами'),()=>{
            const previous=entry.value;
            entry.value=exit.value;
            update();
            exit.value=previous;
            describe();
        });
        let exit;
        const create=button(tr('Test and add bridge','Проверить и добавить мост'),()=>apply(routes.bridge(entry.value,exit.value)),true);
        function update(){
            const targets=routes.exits(entry.value);
            exit=select(targets,targets.includes(exit?.value)?exit.value:targets[0],describe);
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
    } else items.push(para(tr('Add two different VPS hosts to create a bridge. You can also use direct nodes in the YAML proxies list.',
        'Для моста нужны два разных сервера. Подойдут и прямые узлы из раздела proxies в YAML.')));
    parts.push(section(tr('Bridges','Мосты'),...items));
    if (routes.choices.length && routes.canUse) {
        const change=button(tr('Apply route','Применить маршрут'),()=>apply(routes.use(target.value)));
        const target=select(routes.choices,routes.fallback,v=>{change.disabled=v===routes.fallback;});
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
