// Start all three front ends before running. All writes are intercepted, including extension requests.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import path from "node:path";
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" });
try {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 840 }, serviceWorkers:"block" });
  const web = "http://localhost:3000", site = "http://localhost:3003", ops = "http://localhost:3004";
  await ctx.addCookies([{url:web,name:"zx_session",value:"fixture"}, {url:site,name:"zx_admin",value:"fixture"}]);
  const user = { username:"小满", id:crypto.randomUUID(), role:"admin" };
  const photos = ["city-street-cafe","food-latte","food-pour-over","city-red-wall-bike","food-cozy-coffee","food-cookies"].map(v=>"/showcase/"+v+".jpg");
  const draft = { finalizationId:"demo", title:"老城散步，遇到一家街角咖啡馆", body:"今天在这里喝了一杯拿铁。", tags:[], noteKind:"image",
    createdAt:new Date().toISOString(), publishedAt:null, previewUrls:photos, imageUrls:photos, coverUrl:photos[0] };
  const showcase = photos.map((image,i)=>({ id:"n"+i, title:"老城区的咖啡馆，拉花好看到舍不得喝", topic:"咖啡探店", body:"藏在巷子二楼，木桌子、老唱片，下午的光正好照在吧台上。",
    image, category:"美食", mode:"原创", ratio:"1/1", author:"咖啡续命中", avatar:photos[1], likes:"6,214", tags:["咖啡探店","拿铁"], sample:true }));
  const model = { id:"a", provider:"bailian", capability:"text", baseUrl:"https://dashscope.aliyuncs.com/compatible-mode/v1", hasCredential:true, contextWindow:16384, modelId:"qwen-plus" };
  let session = null, patches = 0, trials = 0, applied = null, uploaded, retry, captureCount = 0;
  const itemId = crypto.randomUUID();
  const errors = [];
  await ctx.route("**/api/**", async route=>{
    const req = route.request(), url = new URL(req.url()), key = url.pathname.slice(4), method = req.method();
    const send = json=>route.fulfill({json});
    if(key === "/auth/me") return send({user});
    if(key === "/admin/me") return send({admin:user});
    if(key === "/site/content") return send({showcase,topics:[],products:[],wall:[],faqs:[],letter:{paragraphs:[]}});
    if(key === "/admin/site/showcase"){ uploaded=req.postDataJSON();return send({ value:uploaded,siteRefreshed:true }); }
    if(key.endsWith("/admin/models"))return send({profiles:[model],presets:{},writable:true});
    if(key.endsWith("/models/text/test")){
      if(++trials===1)return route.fulfill({status:502,json:{message:"接口未响应"}});
      return send({ok:true,testToken:"pass",note:"测试成功",elapsedMs:99});
    }
    if(key.endsWith("/models/text")){applied=req.postDataJSON();return send({...model,...applied});}
    if(key.endsWith("/my/finalizations"))return send({items:[draft],total:1,stats:{total:1,pending:1,published:0}});
    if(key.endsWith("/mobile-handoff/availability"))return send({available:true});
    if(key.endsWith("/demo/mobile-handoff")){
      if(method==="GET")return send({session});
      const ticket="b".repeat(32);
      session={id:"s",state:"created",expiresAt:new Date(Date.now()+282000).toISOString()};
      return send({session,ticket,miniappSchemeUrl:"xhsdiscover://miniapp/"+"a".repeat(24)+"/pages/publish/index?scene="+ticket});
    }
    if(key.endsWith("/demo/publication")){
      patches++;
      draft.publishedAt=req.postDataJSON().published?new Date().toISOString():null;
      session=null;
      return send({publishedAt:draft.publishedAt});
    }
    if(key.endsWith("/topics/categories"))return send({items:[{id:"cafe",name:"咖啡探店"}]});
    if(key.endsWith("/extension-capture")){
      const body=req.postDataJSON();
      retry=body.retryItemId;
      const failedIndices=++captureCount===1?[2,4]:[];
      return send({results:[{item:{id:itemId},created:!retry,failedIndices,imagesFailed:failedIndices.length}]});
    }
    if(method!=="GET")errors.push(key);
    return send({items:[],preferences:{}});
  });
  const page=await ctx.newPage();
  page.on("pageerror",error=>errors.push(error.message));
  page.setDefaultTimeout(12000);
  const shot=async name=>{
    if(process.env.REVIEW_SHOTS)await page.screenshot({path:path.join(process.env.REVIEW_SHOTS,name+".png")});
  };
  const button=name=>page.getByRole("button",{name,exact:true});
  const wait=text=>page.getByText(text,{exact:true}).first().waitFor();
  try {
    await page.goto(ops+"/admin/models?capability=text");
    const input=page.getByLabel("模型标识");
    await input.fill("qwen-max");
    const apply=button("应用新配置");
    assert(await apply.isDisabled());
    await button("测试此配置").click();
    await wait("连通测试未通过");
    assert(await apply.isDisabled());
    await button("重新测试").click();
    await wait("连通测试通过");
    await shot("models");
    await input.fill("qwen-plus");
    assert(await apply.isDisabled());
    await input.fill("qwen-max");
    assert(await apply.isDisabled());
    await button("测试此配置").click();
    await apply.click();
    await wait("模型配置已保存");
    assert.equal(applied.testToken,"pass");
    assert.equal(applied.modelId,"qwen-max");
    console.log("通过：模型变更、重测和应用");
    await page.goto(site+"/showcase");
    await button("编辑").nth(1).click();
    await button("竖图 3:4").click();
    const cover=page.locator('dialog[open] img[src*="food-latte"]').filter({visible:true});
    const rect=await cover.first().boundingBox();
    assert(Math.abs(rect.width/rect.height-.75)<.02);
    await button("方图 1:1").click();
    await page.waitForTimeout(650);
    await shot("showcase");
    await button("作者与展示信息").click();
    const sample = page.getByRole("checkbox", {name:/团队编写/});
    assert(await sample.isChecked());
    await sample.uncheck();
    await button("封面与内容").click();
    await page.getByLabel("标题",{exact:true}).fill("修改后的标题");
    await button("点开详情").click();
    await wait("修改后的标题");
    await button("竖图 4:5").click();
    await button("保存并同步官网").click();
    await page.locator("dialog[open]").waitFor({state:"hidden"});
    assert.equal(uploaded[1].sample,false);
    assert.equal(uploaded[1].ratio,"4/5");
    assert.equal(uploaded[1].title,"修改后的标题");
    console.log("通过：预览比例、详情、保存");
    await page.goto(web+"/workspace/publish");
    await button("扫码发布").first().click();
    await page.locator('[aria-label="小红书发布二维码"] svg').waitFor();
    await wait(draft.title);
    await shot("publish");
    await page.setViewportSize({width:390,height:844});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=390));
    await page.setViewportSize({width:1360,height:840});
    await button("下一张").click();
    assert.equal(await button("第 2 张").getAttribute("aria-pressed"),"true");
    await button("手动标记").click();
    await button("还没发布").click();
    assert.equal(patches,0);
    session.state="claimed";
    await wait("手机已接收稿件");
    await button("我已在小红书发布").click();
    assert.equal(patches,0);
    await button("确认标记为已发布").click();
    await wait("已标记为发布完成");
    assert.equal(patches,1);
    await button("取消已发布").click();
    await wait("用小红书扫一扫");
    assert.equal(patches,2);
    console.log("通过：扫码核稿、接收、二次确认与撤销");
    await page.addInitScript(({title})=>{
      let id="a".repeat(24);
      const url=()=>"https://www.xiaohongshu.com/explore/"+id;
      window.chrome.tabs={onActivated:{addListener(fn){window.changeNote=()=>{id="b".repeat(24);fn()}}},onUpdated:{addListener(){}},
        query:async()=>[{id:1,url:url()}],sendMessage:async(_,m)=>m.action==="checkIsNotePage"?{title,isNotePage:true}:m.action==="extractNoteData"?
          {success:true,data:{title,author:"城市漫游者",content:"正文",url:url(),imageUrls:Array.from({length:6},(_,i)=>"https://fixture.xhscdn.com/"+i)}}:{}};
    },draft);
    await page.route("https://fixture.xhscdn.com/*",r=>r.fulfill({path:path.resolve("web/public"+photos[Number(new URL(r.request().url()).pathname.slice(1))])}));
    await page.route(web+"/ext/*",r=>r.fulfill({path:path.resolve("extension/zhaixing-extension",path.basename(r.request().url()))}));
    await page.setViewportSize({width:364,height:620});
    await page.goto(web+"/ext/popup.html");
    await page.selectOption("select","cafe");
    await button("存入话题追踪").click();
    await wait("重试 2 张图片");
    assert.equal(await page.locator("#images span").count(),2);
    await shot("capture");
    await button("重试 2 张图片").click();
    await wait("在话题追踪中查看 ↗");
    assert.equal(retry,itemId);
    await page.evaluate(()=>window.changeNote());
    await wait("存入话题追踪");
    assert.equal(await page.locator("#images span").count(),0);
    console.log("通过：采集预览、两张缺图、补存和切页");
    assert.deepEqual(errors,[]);
  }catch(e){
    console.error(page.url(),(await page.locator("body").innerText()).slice(0,600),errors);
    await shot("error");
    throw e;
  }
}finally{await browser.close()}

