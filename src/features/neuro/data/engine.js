// Medi-OS localisation engine v2, ported 1:1 from the tested Python engine (same regexes, weights, rules).
function makeEngine(D){
  const R=Object.entries(D.R).map(([k,p])=>[k,new RegExp(p)]);
  const stop=new Set(D.stop), ix=new Map(D.vocab.map((t,i)=>[t,i]));
  const RU={}; for(const s in D.RU) RU[s]=D.RU[s].map(([p,w])=>[new RegExp(p),w]);
  function sidesNear(t,src){const re=new RegExp(src,'g');const s=new Set();let m;
    while((m=re.exec(t))){const w=t.slice(Math.max(0,m.index-45),m.index+m[0].length+45);
      for(const x of w.matchAll(/\b(right|left)\b/g)) s.add(x[1]); if(m[0].length===0) re.lastIndex++;}
    return s;}
  function findings(text){
    const t=text.toLowerCase().replace(/\s+/g,' '); const f=new Set();
    for(const [k,re] of R) if(re.test(t)) f.add(k);
    const fs=sidesNear(t,'(facial droop|droop\\w* of the (right|left)? ?(side of the )?face|face|facial)');
    const bs=sidesNear(t,'(arm|leg|upper extremit|lower extremit|hemipar|hemipleg|sided weakness|side of (his|her|the) body)');
    const weak=/weak|paraly|strength|hemipar|hemipleg|numb|droop/.test(t);
    if(fs.size&&bs.size&&weak){const inter=[...fs].some(x=>bs.has(x));
      if(inter&&bs.size===1) f.add('hemibody_face_same_side'); else if(!inter) f.add('face_body_crossed');}
    if(/(right|left)[- ]sided (weakness|numbness|hemiparesis|body)|hemiparesis|hemiplegia|(right|left) arm and (right |left )?leg|(right|left) upper and lower extremit/.test(t)&&bs.size<=1) f.add('hemi_weakness');
    return f;}
  function feats(text){
    const w=(text.toLowerCase().match(/[a-z][a-z\-]{2,}/g)||[]).filter(x=>!stop.has(x));
    const s=new Set(w); for(let i=0;i+1<w.length;i++) s.add(w[i]+' '+w[i+1]);
    for(const r of findings(text)) s.add('RULE:'+r); return s;}
  function tier1(text){
    const present=[...feats(text)].filter(f=>ix.has(f));
    const z=D.levels.map((l,i)=>D.intercept[i]+present.reduce((a,f)=>a+D.coef[i][ix.get(f)],0));
    const mx=Math.max(...z), e=z.map(v=>Math.exp(v-mx)), sum=e.reduce((a,b)=>a+b,0);
    const probs=D.levels.map((l,i)=>({level:l,prob:e[i]/sum})).sort((a,b)=>b.prob-a.prob);
    const bi=D.levels.indexOf(probs[0].level);
    const why=present.map(f=>({marker:f,weight:D.coef[bi][ix.get(f)]})).filter(x=>x.weight>0).sort((a,b)=>b.weight-a.weight);
    const against=present.map(f=>({marker:f,weight:D.coef[bi][ix.get(f)]})).filter(x=>x.weight<0).sort((a,b)=>a.weight-b.weight);
    return {probs,why,against,nMarkers:present.length};}
  function tier2(level,text){
    const t=text.toLowerCase().replace(/\s+/g,' '); const subs=D.subs[level]||[]; if(!subs.length) return {sub:null,scores:[]};
    const scores=subs.map(s=>({sub:s,score:RU[s].reduce((a,[re,w])=>a+(re.test(t)?w:0),0)}));
    let best=scores[0]; for(const x of scores) if(x.score>best.score) best=x;
    const ties=scores.filter(x=>x.score===best.score).length;
    const sub=(best.score<=0||ties>1)?'no_call':best.sub;
    return {sub,scores:scores.slice().sort((a,b)=>b.score-a.score)};}
  return {findings,feats,tier1,tier2};}
if(typeof module!=='undefined') module.exports={makeEngine};
