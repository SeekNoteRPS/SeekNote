import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import { writeFile } from 'node:fs/promises';
const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1200,height:1000}});const errors=[];page.on('pageerror',(e)=>errors.push(e.message));
try{
 await page.goto('http://127.0.0.1:5180/');
 await page.locator('#files').setInputFiles(['budget.docx','two-pages.pdf'].map((n)=>resolve('ai-tests/fixtures/'+n)));
 await page.locator('#import').click();await page.waitForFunction(()=>!document.querySelector('#import').disabled&&document.querySelector('#imports').textContent.includes('"ok": true'),null,{timeout:180000});
 await page.locator('#question').fill('What is the lunar archive access code?');await page.locator('#search').evaluate((form)=>form.requestSubmit());
 await page.locator('#results').getByText('The lunar archive access code is ORBIT-729.',{exact:true}).waitFor({timeout:120000});
 if(errors.length)throw new Error(errors.join('\n'));await page.screenshot({path:'ai-tests/results/plugin/demo.png',fullPage:true});await writeFile('ai-tests/results/plugin/demo.json',JSON.stringify({passed:true,pageErrors:errors,body:await page.locator('body').innerText()},null,2));console.log('Standalone starter and example HTML passed');
}finally{await browser.close();}
