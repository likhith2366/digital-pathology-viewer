import {chromium} from '@playwright/test';
import fs from 'node:fs';
const browser=await chromium.launch();
const results=[];
const waitPaint=async page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
for(let repeat=1;repeat<=3;repeat++){
  const context=await browser.newContext({viewport:{width:1440,height:1050}});
  for(let sample=0;sample<10;sample++){
    const page=await context.newPage();
    await page.goto('http://127.0.0.1:8002');
    const started=performance.now();
    await page.getByRole('button',{name:'Open workspace'}).click();
    await page.waitForFunction(()=>{
      const c=document.querySelector('#slide-viewer canvas');
      if(!c?.width||!c?.height)return false;
      return c.getContext('2d').getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data[3]>0;
    });
    await waitPaint(page);
    const firstTile=performance.now()-started;
    await page.getByLabel('Search cases').fill('SYN-0001');
    await page.locator('.case-card').filter({hasText:'SYN-0001'}).click();
    await page.locator('.status').filter({hasText:'ready'}).waitFor();
    const overlayStart=performance.now();
    await page.getByLabel('Heatmap',{exact:true}).check();
    await page.waitForFunction(()=>{
      const image=document.querySelector('#slide-viewer img[src*="/layers/heatmap"]');
      return image?.complete&&image.naturalWidth>0;
    });
    await waitPaint(page);
    const overlay=performance.now()-overlayStart;
    const downloadStart=performance.now();
    const downloaded=page.waitForEvent('download');
    await page.getByRole('button',{name:'PDF',exact:true}).click();
    await downloaded;
    results.push({repeat,sample,cache:sample===0?'new browser context':'browser cache reused',login_to_first_painted_tile_ms:firstTile,
      overlay_toggle_to_paint_ms:overlay,pdf_download_initiation_ms:performance.now()-downloadStart});
    await page.close();
    // Login throttle remains enabled; do not bypass it for a benchmark.
    await new Promise(resolve=>setTimeout(resolve,6500));
  }
  await context.close();
}
fs.writeFileSync('../../medsync/workspace/evidence/browser-timings.json',JSON.stringify({scope:'Login submit to painted canvas (includes authentication); overlay image decoded plus two frames; PDF event initiation',samples:results},null,2));
console.log(JSON.stringify(results));
await browser.close();
