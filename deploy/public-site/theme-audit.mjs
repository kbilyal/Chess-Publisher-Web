import assert from 'node:assert/strict';

// Inspect each rendered text node, including mixed-content parents and native controls.
// Check all gradient stops against the foreground and composite transparent layers.
function inspect() {
  const issues = new Map(), surfaces = new Map(), styles = new Map();
  const style = el => {
    if (!styles.has(el)) styles.set(el,getComputedStyle(el));
    return styles.get(el);
  };
  const rgba = str => str.match(/[\d.]+/g).map(Number);
  const blend = (top,base,a=top[3] ?? 1) => base.map((v,i)=>v*(1-a)+top[i]*a);
  const brightness = rgb => rgb.reduce((sum,c,i)=>{
    const x=c/255;
    return sum+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  },0)+.05;
  function backgrounds(el) {
    if(!el)return [[255,255,255]];
    if(surfaces.has(el))return surfaces.get(el);
    const s=style(el), color=rgba(s.backgroundColor);
    let bases=color.length===3?[color]:backgrounds(el.parentElement).map(b=>blend(color,b));
    if(s.backgroundImage.includes('gradient')){
      // A transparent radial stop exposes the next gradient, not the page canvas.
      for(const layer of s.backgroundImage.split(/,\s*(?=[a-z-]+gradient\()/).reverse()){
        const stops=layer.match(/rgba?\([^)]+\)/g)?.map(rgba) || [];
        if(stops.length)bases=stops.flatMap(c=>bases.map(b=>blend(c,b)));
      }
    }
    surfaces.set(el,bases);
    return bases;
  }
  let checked=0;
  for(const el of document.body.querySelectorAll('*')) {
    if(!el.getClientRects().length || el.matches('script,style,svg *,option') || !el.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue;
    const hint=el.matches('input:placeholder-shown,textarea:placeholder-shown');
    const text=hint?el.placeholder:el.matches('input,textarea,select')?el.value:
      [...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim();
    if(!text)continue;
    const s=hint?getComputedStyle(el,'::placeholder'):style(el);
    if(el.clientWidth && !el.matches('select,input,textarea') &&
        ((/^(hidden|clip)$/.test(s.overflowX) && el.scrollWidth>el.clientWidth+1) ||
         (/^(hidden|clip)$/.test(s.overflowY) && el.scrollHeight>el.clientHeight+1))) {
      const key='Clipped '+el.localName+'.'+[...el.classList].join('.');
      issues.set(key,key+' '+text.slice(0,30));
    }
    const fg=rgba(s.color);
    let opacity=Number(s.opacity);
    for(let parent=el.parentElement;parent;parent=parent.parentElement)opacity*=Number(style(parent).opacity);
    const min=Math.min(...backgrounds(el).map(b=>{
      const ratio=brightness(blend(fg,b,(fg[3]??1)*opacity))/brightness(b);
      return Math.max(ratio,1/ratio);
    }));
    checked++;
    if(min<4.5){
      const label=n=>n.localName+'.'+[...n.classList].join('.');
      const key=label(el.parentElement)+' '+label(el)+' '+s.color;
      if(!issues.has(key)) issues.set(key,key+' '+min.toFixed(2)+' '+text.slice(0,30));
    }
  }
  return {checked,issues:[...issues.values()],overflow:document.documentElement.scrollWidth-innerWidth};
}

const failures=new Map();
let count=0;
export async function audit(page,label) {
  const original=await page.locator('html').getAttribute('data-theme');
  assert.ok(['light','dark'].includes(original),'Missing theme on '+label);
  const reset=await page.addStyleTag({content:'* { transition: none !important; animation: none !important; }'});
  try {
    for(const mode of ['light','dark']){
      await page.evaluate(m=>document.documentElement.dataset.theme=m,mode);
      const result=await page.evaluate(inspect);
      assert.ok(result.checked>0,label);
      count+=result.checked;
      if(result.overflow>1)result.issues.push('horizontal overflow '+result.overflow+'px');
      for(const issue of result.issues)failures.set(mode+' '+issue,label);
    }
  } finally {
    await page.evaluate(m=>{
      document.documentElement.dataset.theme=m;
      document.body.getBoundingClientRect(); // Restore colors before transitions resume.
    },original);
    await reset.evaluate(el=>el.remove());
  }
}
export function finishAudit(){
  console.log('Light and dark text samples:',count);
  for(const [issue,label] of failures)console.error('READABILITY',label,issue);
  assert.equal(failures.size,0,'Text contrast or layout issues');
}
