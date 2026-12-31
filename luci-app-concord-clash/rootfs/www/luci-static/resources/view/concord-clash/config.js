'use strict';
'require view';
'require fs';
'require rpc';
'require ui';

// Keep LuCI and its authenticated session mounted during package upgrades.
// A distinct module URL also lets the browser retry a failed module request.
async function openApp(updated) {
    let lastError;
    for (const delay of [0,500,1500,3000]) {
        if (delay) await new Promise(resolve=>setTimeout(resolve,delay));
        try {
            const module=await import('/luci-static/resources/view/concord-clash/app.js?v='+Date.now());
            const app=module.default(L,E,fs,rpc,ui,refresh);
            return app.render(await app.load(),updated);
        } catch (error) { lastError=error; }
    }
    throw lastError;
}

async function refresh(root,updated) {
    const next=await openApp(updated);
    if (!root.isConnected) return;
    // Lazy panels must load the scripts from the newly installed package.
    window.CCRoutes=window.CCServer=null;
    root.replaceWith(next);
    next.scrollIntoView({block:'start'});
}

return view.extend({
    handleSave:null,
    handleSaveApply:null,
    handleReset:null,
    load:()=>openApp(),
    render:root=>root
});
