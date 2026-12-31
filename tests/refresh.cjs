// Exercise the LuCI loader without a router or an actual package update.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const view='luci-app-concord-clash/rootfs/www/luci-static/resources/view/concord-clash/';
const loader=fs.readFileSync(view+'config.js','utf8');
const appPath=view+'app.js';
(async()=>{
    let attempts=0, reads=0, renders=0;
    const old={isConnected:true,replaceWith(node){
        assert.equal(node.name,'ready');
        assert.equal(reads,2);
        this.isConnected=false;
    }};
    const refresh=Function('view','E','fs','rpc','ui','L','setTimeout','loadApp','window',
        loader.split('return view.extend(')[0].replace('import(', 'loadApp(')+';return refresh;');
    assert.equal(loader.includes('async function refresh('),true);
    assert.doesNotMatch(loader,/location\.reload/);
    const source=fs.readFileSync(appPath,'utf8');
    assert.doesNotMatch(source.slice(source.indexOf('function updates()'),source.indexOf('async function panel()')),/location\.reload/);
    const mock=async url=>{
        assert.match(url,/\/app\.js\?/);
        assert(old.isConnected);
        if (++attempts===1) throw Error('temporary network failure');
        return {default:()=>({
            async load(){ if (++reads===1) throw Error('rpcd restarting'); return 'data'; },
            render(data,updated){assert.equal(data,'data'); assert.equal(updated,'app'); renders++; return {name:'ready',scrollIntoView(){}}; }
        })};
    };
    const run=fn=>refresh({},null,null,null,null,null,fn=>fn(),fn,{});
    await run(mock)(old,'app');
    assert.equal(renders,1);
    assert.equal(old.isConnected,false);
    const failed={isConnected:true,replaceWith(){assert.fail('replaced before ready');}};
    let tries=0;
    await assert.rejects(run(async()=>{tries++;throw Error('offline');})(failed,'app'),/offline/);
    assert(tries>1 && tries<=5);
    assert(failed.isConnected);
})().catch(err=>{console.error(err); process.exitCode=1;});
