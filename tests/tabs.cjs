// Passwordless disposable LuCI VM with a wizard subscription and a core installed.
// Use STATE=core for a fresh VM or STATE=setup after core installation. Never applies a profile.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');

(async()=>{
    const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']});
    const state=process.env.STATE||'installed';
    const port=Number(process.env.LUCI_PORT||18089);
    try {
        for (const lang of ['en','ru']) {
            const page=await browser.newPage({viewport:{width:1280,height:2600}});
            page.setDefaultTimeout(9000);
            await page.addInitScript(locale=>localStorage.setItem('concord-clash.language',locale),lang);
            await page.goto('http://127.0.0.1:'+port+'/cgi-bin/luci/admin/services/concord-clash');
            if (await page.locator('input[name=luci_username]').count()) {
                // Bootstrap can leave the login form hidden when resources time out on first boot.
                const login=page.locator('button.cbi-button-positive').first();
                if (!await login.waitFor({timeout:4000}).then(()=>true,()=>false)) await page.reload();
                await login.click();
            }
            const root=page.locator('.cc');
            await root.waitFor();
            const panel=root.locator('.cc-panel');
            const button=text=>root.getByRole('button',{name:text,exact:true});
            const t=(en,ru)=>lang==='en'?en:ru;
            const inspect=async name=>{
                const text=await root.innerText();
                if (lang==='en') assert.doesNotMatch(text.replace('Русский',''),/[а-яё]/i,name+' contains untranslated copy');
                const sizes=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
                assert(sizes[0]<=sizes[1]+1,name+' '+sizes);
                const overflow=await panel.evaluate(el=>[el,...el.querySelectorAll('button,label,.cc-row,.cc-grid,.cc-field,.cc-log,.cc-list-head,.cc-choice,.cc-group')].filter(n=>n.scrollWidth>n.clientWidth+2 && n.clientWidth>0).map(n=>n.className));
                assert.deepEqual(overflow,[],name+' '+sizes[1]+' '+overflow);
                if (process.env.SHOTS && [390,1280].includes(sizes[1]))
                    await root.screenshot({path:process.env.SHOTS+lang+'-'+name+'-'+sizes[1]+'.png',animations:'disabled'});
            };
            const language=page.locator('.cc-language');
            const changeLanguage=async code=>{
                await language.selectOption(code);
                await page.locator('.cc[lang='+code+']').waitFor();
                assert.equal(await page.evaluate(()=>localStorage.getItem('concord-clash.language')),code);
            };
            const other=t('ru','en');
            if (state==='installed') {
                await root.locator('[data-page=subscription]').click();
                const link=panel.locator('input[type=password]');
                await link.fill('https://example.org/changed');
                await changeLanguage(other);
                assert.equal(await link.inputValue(),'https://example.org/changed');
                await changeLanguage(lang);
                await page.reload();
                await root.waitFor();
            } else if (state==='setup') {
                await panel.locator('input[type=password]').fill('invalid');
                assert(await button(t('Set up your VPS','Настроить свой VPS')).isVisible());
                await button(t('Check and start','Проверить и запустить')).click();
                await root.locator('.cc-error').waitFor();
                assert((await root.locator('.cc-error').innerText()).includes('HTTPS'));
                await panel.locator('input[type=password]').fill('');
                await changeLanguage(other);
                await changeLanguage(lang);
            } else {
                await root.locator('input[value=extended]').check();
                await changeLanguage(other);
                await changeLanguage(lang);
                assert(await root.locator('input[value=extended]').isChecked());
            }
            for (const width of [1280,768,600,390,320]) {
                await page.setViewportSize({width,height:2600});
                if (state==='installed' && width!==1280) {
                    await page.reload();
                    await root.waitFor();
                }
                if (state==='core') {
                    await root.locator('input[value=popular]').check();
                    await inspect('wizard');
                    await root.locator('input[value=full]').check();
                    assert((await panel.innerText()).includes(t('Install Full','Установить Full')));
                    continue;
                }
                if (state==='setup') {
                    await panel.locator('input[type=password]').waitFor();
                    await inspect('setup');
                    assert.equal(await panel.locator('input[name=coverage]:checked').count(),1);
                    continue;
                }
                for (const id of ['home','servers','settings','subscription','yaml','kernel','logs','lists']) {
                    await root.locator('[data-page='+id+']').click();
                    await root.locator('.cc-panel[data-tab='+id+']').waitFor();
                    if (id==='home') {
                        await panel.locator('.cc-update-item').first().waitFor();
                        assert.equal(await panel.locator('.cc-update-item').count(),2);
                        assert(await button(t('Update all','Обновить всё')).isEnabled());
                    }
                    if (id==='yaml') await panel.locator('.ace_editor').waitFor();
                    if (id==='logs') await panel.locator('.cc-log-actions span:not(:empty)').waitFor();
                    if (id==='settings' || id==='subscription') {
                        await panel.locator('.cc-more').evaluateAll(nodes=>nodes.forEach(n=>n.open=true));
                        await inspect(id+'-help');
                        await panel.locator('.cc-more').evaluateAll(nodes=>nodes.forEach(n=>n.open=false));
                    }
                    await inspect(id);
                    if (id==='lists') {
                        await button(t('+ Domains','+ Домены')).click();
                        await panel.locator('input[type=text]').first().fill('example-work');
                        await panel.locator('textarea').first().fill('example.org');
                        await inspect('edit');
                        await button(t('Done','Готово')).click();
                        await button(t('Edit','Изменить')).first().click();
                        page.once('dialog',d=>d.accept());
                        await button(t('Delete','Удалить')).click();
                    }
                }
            }
            console.log(state,lang,'OK');
            await page.close();
        }
    } finally {await browser.close();}
})().catch(err=>{console.error(err.message.slice(0,480));process.exitCode=1;});
