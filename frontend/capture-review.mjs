import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const page = await browser.newPage({viewport:{width:1600,height:1050}});
await page.goto('http://127.0.0.1:8002');
await page.getByRole('button',{name:'Open workspace'}).click();
await page.getByLabel('Search cases').fill('SYN-0001');
await page.locator('.case-card').filter({hasText:'SYN-0001'}).click();
await page.locator('#slide-viewer canvas').first().waitFor();
await page.waitForTimeout(2000);
await page.screenshot({path:'../../medsync/workspace/evidence/slideflow-desktop.png',fullPage:true});
await page.setViewportSize({width:390,height:844});
await page.screenshot({path:'../../medsync/workspace/evidence/slideflow-mobile.png',fullPage:true});
await page.setViewportSize({width:1600,height:1050});
await page.goto('http://127.0.0.1:8001');
await page.locator('button').filter({hasText:/open pipeline console/i}).first().click();
await page.waitForTimeout(1500);
await page.screenshot({path:'../../medsync/workspace/evidence/medsync-desktop.png',fullPage:true});
await page.goto('http://127.0.0.1:3000/d/pathology-lab');
await page.getByText("Live workers", {exact:true}).waitFor(); await page.waitForTimeout(2000);
await page.screenshot({path:'../../medsync/workspace/evidence/monitoring.png',fullPage:true});
await browser.close();


