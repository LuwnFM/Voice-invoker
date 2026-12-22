const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const file=name=>fs.readFileSync(path.join(__dirname,'..',name==='main.js'?name:'ui/'+name),'utf8');
function read(name){
  if(!name.endsWith('.html'))return file(name);
  const base=name.slice(0,-5);
  const html=file(name);
  assert.ok(html.includes('href="/'+base+'.css"') && html.includes('src="/'+base+'-ui.js"'));
  return html.replace('</head>',()=>'<style>'+file(base+'.css')+'</style></head>')+file(base+'-ui.js');
}

test('settings UI: static controls are visible, styled and wired',()=>{
  const html=read('settings.html');
  const markup=html.slice(0,html.indexOf('<script'));
  const script=html.slice(html.indexOf('<script'));
  assert.match(markup,/<section id="supportPage"[^>]*\bhidden\b/);
  const buttons=[...markup.matchAll(/<button\b[^>]*>/g)].map(m=>m[0]);
  assert.ok(buttons.length>=20,'expected settings controls');
  const actionsBlocks=[...markup.matchAll(/<div[^>]*class="[^"]*\bactions\b[^"]*"[^>]*>[\s\S]*?<\/div>/g)].map(m=>m[0]).join('\n');
  const footer=(/<footer>[\s\S]*?<\/footer>/.exec(markup)||[''])[0];
  for(const tag of buttons){
    assert.ok(!/\bhidden\b/.test(tag),'permanently hidden button: '+tag);
    assert.ok(!/(?:display\s*:\s*none|visibility\s*:\s*hidden|pointer-events\s*:\s*none)/i.test(tag),tag);
    const id=(/id="([^"]+)"/.exec(tag)||[])[1];
    assert.ok(id,'button without id: '+tag);
    const styled=/class="[^"]*\b(?:control|support-link|key)\b[^"]*"/.test(tag)
      ||actionsBlocks.includes(tag)
      ||footer.includes(tag);
    assert.ok(styled,'button is not styled: '+id);
    assert.ok(script.includes("'#"+id+"'")||script.includes('"#'+id+'"')||script.includes('getElementById('+JSON.stringify(id)+')'),'button has no click handler: '+id);
  }
  assert.ok(html.includes('[hidden]{display:none!important}'));
  assert.match(html,/\.opts label:hover\{[^}]*accent/);
  assert.ok(html.includes('.opts button.control{'));
  assert.match(html,/footer button\s*\{[^}]*cursor:\s*pointer/);
  assert.match(html,/\.actions button,\.control\{[^}]*cursor:\s*pointer/);
});

test('settings UI: V3.1, hero profile and autorun controls are present and collected',()=>{
  const html=read('settings.html');
  for(const id of ['useV3Preview','importV3Model','v3ModelHint','autorun','manualHero'])assert.ok(html.includes('id="'+id+'"'),'missing #'+id);
  assert.match(html,/name="heroProfileMode"/);
  assert.match(html,/useV3:\$\('#useV3Preview'\)\.checked/);
  assert.match(html,/heroProfileMode:.*heroProfileMode/);
  assert.match(html,/manualHero:\$\('#manualHero'\)\.value/);
  assert.match(html,/autorun:\$\('#autorun'\)\.checked/);
  assert.match(html,/c\.heroProfiles/);
  assert.match(html,/c\.autorun\?\.enabled/);
  assert.match(html,/name="experimentalModel"/);
  for(const value of ['frames3','fast','accurate'])assert.match(html,new RegExp('name="experimentalModel" value="'+value+'"'));
  assert.match(html,/experimentalModel:.*experimentalModel/);
  assert.match(html,/updateKeyLabels/);
  assert.match(html,/data-key-label/);
});

test('settings UI: hero phrases and generic ability preview are wired',()=>{
  const html=read('settings.html');
  assert.match(html,/id="heroPhrases"/);
  assert.match(html,/id="phrasesHint"/);
  assert.match(html,/id="previewAbility"/);
  assert.match(html,/\/preview-ability/);
  assert.match(html,/heroAbilities/);
  assert.match(html,/buildHeroPhrases/);
  assert.match(html,/disabledHeroPhrases/);
  assert.match(html,/customHeroPhrases/);
  assert.match(html,/collectCustomHeroPhrases/);
  assert.match(html,/data-hero-spell/);
  assert.match(html,/data-hero-custom/);
  assert.match(html,/heroPhrase/);
  assert.ok(!html.includes('Проверить анимацию Sun Strike'));
  assert.ok(!html.includes('относится к Инвокеру'));
  assert.ok(!html.includes('своего Инвокера'));
});
test('main process: profile identity event and generic preview endpoint',()=>{
  const main=read('main.js');
  assert.match(main,/hero-profile-update/);
  assert.match(main,/profileIdentity/);
  assert.match(main,/\/preview-ability/);
  assert.match(main,/heroAbilities/);
  assert.match(main,/customHeroPhrases/);
});
test('overlay HUD: click-through and no interactive controls',()=>{
  const html=read('overlay.html');
  const markup=html.slice(0,html.indexOf('<script'));
  const style=markup.slice(markup.indexOf('<style>'),markup.indexOf('</style>'));
  assert.equal(/<(?:button|input|select|textarea|a)\b/i.test(markup),false,'overlay must not contain controls');
  for(const id of ['mic','cast','status','toast']){
    const block=new RegExp('#'+id+'\\s*\\{[\\s\\S]*?\\}').exec(style);
    assert.ok(block&&/pointer-events:\s*none/.test(block[0]),'overlay element must not intercept mouse: #'+id);
  }
  assert.match(style,/html,\s*body\s*\{[\s\S]*?pointer-events:\s*none/);
  for(const id of ['level','partial','castIcon','castName'])assert.ok(markup.includes('id="'+id+'"'));
});
