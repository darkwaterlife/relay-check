import {setup} from './review.js?v=neural1'
import {PolicyEngine as Engine} from './policy.js?v=neural1'
import {update} from './site-actions.js'
const $=id=>document.getElementById(id)
const presets={'Stale report':[95,'Clear','R42'],'Conflicting signals':[12,'Occupied','R42'],'Missing report':[0,'Missing','R42'],'Version mismatch':[14,'Clear','R41'],'Fresh agreement':[12,'Clear','R42']}
const engine=new Engine({originUrl:new URL('.',location.href).href})
let version=0, pending=false
function line(msg){let li=document.createElement('li');li.textContent=msg;$('log').append(li)}
function sample(){
 const age=Number($('age').value),state=$('signal').value,rev=$('rev').value
 let a={state:$('base').value,age:8,rev:'R42'},b=state==='Missing'?null:{age,state,rev}
 $('first').textContent=a.state+' · '+a.rev;$('second').textContent=b?state+' · '+rev:'Unavailable'
 $('seconds').textContent=b?'Age · '+age+' seconds':'No timestamp'
 return {a,b}
}
function lockInputs(locked){
 $('ask').querySelector('button').disabled=locked
 $('compare').disabled=locked
}
lockInputs(true)
async function refresh(){
 lockInputs(true)
 version++;$('response').textContent='';$('peerResult').textContent='';$('export').disabled=true;$('receipt').textContent='';$('log').replaceChildren();$('count').textContent='';$('verdict').textContent='Checking';$('why').textContent='';$('verdict').className=''
 if(pending)return;pending=true
 try{while(true){
 let v=version,s=sample();update(s);engine.history=[]
 engine.top.llm.steps=0;engine.top.llm.trace=[]

 let result=JSON.parse((await engine.runTurn('Check bay readiness')).text)
 if(v!==version)continue
 let ok=result.decision==='READY';$('verdict').textContent=result.decision;$('verdict').className=ok?'ok':''
 $('why').textContent=ok?'Both checks passed. No real action taken.':result.results.find(r=>!r.ok).reason
 result.results.forEach((r,i)=>line((i?'Agreement':'Freshness')+' · '+(r.ok?'Pass':'Hold')+' — '+r.reason))
 line('Dispatcher · '+result.decision+' · Both checks must pass on the same snapshot.')
 $('count').textContent='3 agents / ' +engine.top.llm.steps+' local steps · neural model'
 $('receipt').textContent=JSON.stringify({simulation:true,model:engine.top.llm.model,inference:engine.top.llm.trace,policy:'relay-policy-v3',maxAgeSeconds:engine.top.llm.policy.maxSeconds,snapshot:s,...result},null,2);$('export').disabled=false;lockInputs(false);break
 }}catch(e){fail(e)}finally{pending=false}
}
function fail(e){$('verdict').textContent='HOLD';$('why').textContent='Check unavailable. '+e.message;console.error(e)}
function apply(name){[$('age').value,$('signal').value,$('rev').value]=presets[name];$('base').value='Clear';for(let b of $('scenarios').children)b.setAttribute('aria-pressed',b.textContent===name);refresh()}
$('export').disabled=true
$('export').onclick=()=>{let a=document.createElement('a');a.href='data:application/json;charset=utf-8,'+encodeURIComponent($('receipt').textContent);a.download='relay-receipt.json';a.click()}
try{
 const {validation}=await engine.loadTop();if(validation.errors.length)throw Error(validation.errors.join())
 setup(engine)
 for(let name of Object.keys(presets)){let b=document.createElement('button');b.textContent=name;b.onclick=()=>apply(name);$('scenarios').append(b)}
 for(let id of ['signal','base','age','rev'])$(id).oninput=()=>{for(let b of $('scenarios').children)b.setAttribute('aria-pressed','false');refresh()}
 $('fix').onclick=()=>apply('Fresh agreement')
 apply('Stale report')
}catch(e){fail(e)}
import {classify} from './intent.js'
$('ask').onsubmit=e=>{
 e.preventDefault()
 const key=classify($('question').value),raw=$('receipt').textContent
 if(!key||!raw){$('response').textContent='Try asking about age, agreement or readiness after a check.';return}
 const r=JSON.parse(raw)
 $('response').textContent=key==='decision'?r.decision+' · '+r.results.map(t=>t.reason).join(' '):key==='freshness'?'Freshness · '+r.results[0].reason:'Agreement · '+r.results[1].reason
}
