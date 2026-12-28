function check(kind,{a,b},policy){
 if(!a||!b)return {ok:false,reason:'Dispatch report missing. Request a new reading.'}
 if(kind==='freshness'){
 const ok=[a,b].every(x=>Number.isFinite(x.age)&&x.age>=0&&x.age<=policy.maxSeconds)
 return {ok,reason:ok?'Both readings are within the '+policy.maxSeconds+'-second window.':b.age<0?'Future timestamp. Check clock alignment.':'Report expired by '+(b.age-policy.maxSeconds)+(b.age===policy.maxSeconds+1?' second':' seconds')+'. Refresh dispatch.'}
 }
 if(a.rev!==b.rev)return {ok:false,reason:'Revisions differ. Reconcile both reports on one version.'}
 if(a.state!==b.state)return {ok:false,reason:'Reports conflict. Inspect the bay before proceeding.'}
 return a.state===policy.requiredState?{ok:true,reason:'Both sources report clear on '+a.rev+'.'}:{ok:false,reason:'Both sources report occupied. Keep the bay closed.'}
}
function answer(obj){return {content:JSON.stringify(obj),toolCalls:[]}}
function call(name,args){return {id:crypto.randomUUID(),type:'function',function:{name,arguments:JSON.stringify(args)}}}
import {model,predict,range} from './inference.js'
function validatePrediction(token,expected){
 if(token!==expected)throw Error('Model disagrees with policy. Check stopped.')
}
function reviewContext(kind,{a,b},p){
 if(!a||!b)return kind+' missing'
 if(kind==='freshness')return 'freshness evidence first_'+range(a.age,p.maxSeconds)+' second_'+range(b.age,p.maxSeconds)
 return 'agreement evidence a_'+a.state+' b_'+b.state+' '+(a.rev===b.rev?'same':'different')
}
function route({messages,tools},policy,trace){
 const request=messages.find(m=>m.role==='user').content
 const names=tools.map(t=>t.function.name),reviews=policy.reviewers
 const outs=messages.filter(m=>m.role==='tool')
 if(reviews.every(n=>names.includes(n))){
 if(!outs.length){
  const prompt=[request,...names].join(' ')
  const first=predict(prompt,names,trace)
  const next=predict(prompt+' '+first+' delegated',names.filter(n=>n!==first),trace)
  if(![first,next].every(n=>reviews.includes(n)))throw Error('Unapproved reviewer')
  return {content:'',toolCalls:[first,next].map(n=>call(n,{request:n}))}
 }
 if(outs.length!==reviews.length||new Set(outs.map(t=>t.name)).size!==reviews.length)throw Error('Incomplete reviews')
 const results=reviews.map(n=>JSON.parse(JSON.parse(outs.find(t=>t.name===n).content).text))
 if(results.some(r=>typeof r.ok!=='boolean'||!r.reason))throw Error('Invalid evidence')
 const decision=predict('dispatcher first_'+(results[0].ok?'pass':'fail')+' second_'+(results[1].ok?'pass':'fail'),['READY','HOLD'],trace)
 validatePrediction(decision,results.every(r=>r.ok)?'READY':'HOLD')
 return answer({decision,results})
 }
 if(!names.includes(policy.action))throw Error('Missing action')
 if(!outs.length){
  const selected=predict([request,...names].join(' '),[policy.action],trace)
  return {content:'',toolCalls:[call(selected,{})]}
 }
 let data=JSON.parse(outs[0].content),kind=messages.find(m=>m.role==='user').content
 if(!reviews.includes(kind)||data.status!=='succeeded')throw Error('Snapshot unavailable')
 const token=predict(reviewContext(kind,data.result,policy),['FRESH','EXPIRED','MATCH','CONFLICT','MISSING'],trace)
 const safety=check(kind,data.result,policy)
 validatePrediction(token,!data.result.a||!data.result.b?'MISSING':kind==='freshness'?(safety.ok?'FRESH':'EXPIRED'):(safety.ok?'MATCH':'CONFLICT'))
 return answer({ok:token==='FRESH'||token==='MATCH',reason:safety.reason})
}
import {Engine} from './runtime/engine.js'
const url='browser://relay-local'
export function localPolicy(config,router){
 const p=config.metadata?.policy
 if(router!==url||(config.llm_config?.model_name!==model&&!(p?.kind==='age-limit'&&config.llm_config?.model_name==='relay-policy-v3')))throw Error('Unknown local inference profile')
 if(!Number.isInteger(p?.maxSeconds)||p.maxSeconds<1||p.maxSeconds>60)throw Error('Invalid time window')
 if(p.kind==='all-reviews'){
  if(JSON.stringify(p.reviewers)!=='["freshness","agreement"]'||p.action!=='website_snapshot'||p.requiredState!=='Clear')throw Error('Unknown review requirements')
 }else if(p.kind==='age-limit'){
  if(config.tools.length!==1||config.tools[0].tools?.length||config.tools[0].class||config.tools[0].toolbox)throw Error('Peer must be a single read-only policy')
 }else throw Error('Unrecognized policy')
 return {baseUrl:url,model,trace:[],policy:p,steps:0,mock:false,publisherFunded:false,
  async chat(req){
   if(req.signal?.aborted)throw Error('Cancelled')
   this.steps++
   let response
   if(p.kind==='age-limit'){
    if(req.tools.length)throw Error('Unexpected peer tool')
    const input=JSON.parse(req.messages.find(x=>x.role==='user').content)
    if(Object.keys(input).length!==1||!Number.isInteger(input.age))throw Error('Expected only a whole second age')
    const bin=range(input.age,p.maxSeconds)
    const token=predict('inspector evidence first_'+bin+' second_'+bin,['FRESH','EXPIRED'],this.trace)
    validatePrediction(token,input.age>=0&&input.age<=p.maxSeconds?'FRESH':'EXPIRED')
    response=answer({ok:token==='FRESH',age:input.age})
   }else response=route(req,p,this.trace)
   if(response.content)for(const chunk of response.content.match(/.{1,24}/gs))req.onContentDelta?.(chunk)
   return response
  }}
}
// Use the reference compiler and caller's selected router for both local and peer graphs.
export class PolicyEngine extends Engine{
 async _compile(base,manifest,entry,options={}){
  if(this.byokKey||manifest.coded_tools)throw Error('Local simulation does not accept keys or executable peers')
  if(options.isTop){
   if(manifest.llm_router?.model!==model||manifest.llm_router.base_url!==url)throw Error('Local router unavailable')
  }else if(manifest.actions||entry.hocon!=='./quay.network.json'||entry.front_man!=='inspector'){
   throw Error('Unexpected peer descriptor')
  }
  const compiled=await super._compile(base,manifest,entry,options)
  if(compiled.network.findFrontMan()!==entry.front_man)throw Error('Invalid front agent')
  const llm=localPolicy(compiled.network.config,compiled.llm.baseUrl)
  if(llm.policy.kind!==(options.isTop?'all-reviews':'age-limit'))throw Error('Unexpected role')
  return {...compiled,llm}
 }
}
