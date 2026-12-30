// Run with playwright-core and Chrome against a disposable, passwordless LuCI VM.
// Requires an installed core and a profile. No edits are applied to the service.
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');

(async () => {
    const browser = await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']});
    try {
        const page = await browser.newPage({viewport:{width:1280,height:2250}});
        page.setDefaultTimeout(12000);
        const port = Number(process.env.LUCI_PORT || 18089);
        await page.addInitScript(()=>localStorage.setItem('concord-clash.language','ru'));
        await page.goto('http://127.0.0.1:'+port+'/cgi-bin/luci/admin/services/concord-clash');
        if (await page.locator('input[name=luci_username]').count()) {
            // Bootstrap can leave the login form hidden when resources time out on first boot.
            const login=page.locator('button.cbi-button-positive').first();
            if (!await login.waitFor({timeout:4000}).then(()=>true,()=>false)) await page.reload();
            await login.click();
        }
        await page.locator('.cc-nav').getByText('Настройки',{exact:true}).click();
        const panel = page.locator('.cc-panel');
        const field = name => panel.locator('label').filter({hasText:name}).locator('select');
        const check = name => panel.locator('label').filter({hasText:name}).locator('input[type=checkbox]');
        const record = check('Записывать трафик');
        const level = field('Уровень журнала');
        const transport = field('Перехват трафика');
        const fake = check('Включить Fake-IP');
        const screenshot = async suffix => {
            if (process.env.SHOTS) await page.locator('.cc').screenshot({path:process.env.SHOTS+suffix+'.png'});
        };
        if (await transport.inputValue() !== 'lan') await transport.selectOption('lan');
        await record.check();
        await fake.uncheck();
        await screenshot('desktop');
        const center = async locator => {
            const box = await locator.boundingBox();
            return box.y + box.height/2;
        };
        const delta = Math.abs(await center(record) - await center(level));
        console.log('Recording and log level vertical offset:',delta);
        assert(delta <= 2, 'The recording control must align with the level selector');
        assert.equal(await record.evaluate(el => getComputedStyle(el,'::before').content),'none');
        await record.focus();
        await page.keyboard.press('Space');
        assert(await level.isDisabled());
        await page.keyboard.press('Space');
        await level.selectOption('debug');
        await record.uncheck();
        assert(await level.isDisabled());
        await record.check();
        assert.equal(await level.inputValue(),'debug');
        async function fits() {
            assert(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Horizontal overflow');
            assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1), 'Page overflow');
        }
        for (const width of [1280,768,600,390,320]) {
            await page.setViewportSize({width,height:2450});
            if (width <= 390) {
                assert(await center(record) < await center(level) - 25);
                assert.deepEqual(await page.locator('.cc-tab').evaluateAll(tabs => {
                    const rows = new Map();
                    for (const t of tabs) rows.set(t.offsetTop,(rows.get(t.offsetTop)||0)+1);
                    return [...rows.values()];
                }),[4,3]);
            }
            for (const mode of ['local','lan','mixed','tun']) {
                await transport.selectOption(mode);
                await fits();
                if (mode === 'local') {
                    assert.equal(await fake.count(),0);
                    continue;
                }
                await fake.check();
                await check('Перехватывать только').check();
                await field('Входные интерфейсы').selectOption('exclude');
                const hwid = check('Отправлять HWID');
                if (await hwid.count()) await hwid.check();
                await fits();
                if (await hwid.count()) await hwid.uncheck();
                await field('Входные интерфейсы').selectOption('include');
                await check('Перехватывать только').uncheck();
                if (mode === 'tun' && (width === 390 || width === 1280)) await screenshot('tun-'+width);
                await fake.uncheck();
            }
        }
    } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
