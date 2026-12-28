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
// A fixed local routing policy. The reference engine dispatches every call.
function route({messages,tools},policy){
 const names=tools.map(t=>t.function.name),reviews=policy.reviewers
 const outs=messages.filter(m=>m.role==='tool')
 if(reviews.every(n=>names.includes(n))){
 if(!outs.length)return {content:'',toolCalls:reviews.map(n=>call(n,{request:n}))}
 if(outs.length!==reviews.length||new Set(outs.map(t=>t.name)).size!==reviews.length)throw Error('Incomplete reviews')
 const results=reviews.map(n=>JSON.parse(JSON.parse(outs.find(t=>t.name===n).content).text))
 if(results.some(r=>typeof r.ok!=='boolean'||!r.reason))throw Error('Invalid evidence')
 return answer({decision:results.every(r=>r.ok)?'READY':'HOLD',results})
 }
 if(!names.includes(policy.action))throw Error('Missing action')
 if(!outs.length)return {content:'',toolCalls:[call(policy.action,{})]}
 let data=JSON.parse(outs[0].content),kind=messages.find(m=>m.role==='user').content
 if(!reviews.includes(kind)||data.status!=='succeeded')throw Error('Snapshot unavailable')
 return answer(check(kind,data.result,policy))
}
import {Engine} from './runtime/engine.js'
const url='browser://relay-local',model='relay-policy-v3'
export function localPolicy(config,router){
 const p=config.metadata?.policy
 if(router!==url||config.llm_config?.model_name!==model)throw Error('Unknown local inference profile')
 if(!Number.isInteger(p?.maxSeconds)||p.maxSeconds<1||p.maxSeconds>60)throw Error('Invalid time window')
 if(p.kind==='all-reviews'){
  if(JSON.stringify(p.reviewers)!=='["freshness","agreement"]'||p.action!=='website_snapshot'||p.requiredState!=='Clear')throw Error('Unknown review requirements')
 }else if(p.kind==='age-limit'){
  if(config.tools.length!==1||config.tools[0].tools?.length||config.tools[0].class||config.tools[0].toolbox)throw Error('Peer must be a single read-only policy')
 }else throw Error('Unrecognized policy')
 return {baseUrl:url,policy:p,steps:0,mock:false,publisherFunded:false,
  async chat(req){
   if(req.signal?.aborted)throw Error('Cancelled')
   this.steps++
   let response
   if(p.kind==='age-limit'){
    if(req.tools.length)throw Error('Unexpected peer tool')
    const input=JSON.parse(req.messages.find(x=>x.role==='user').content)
    if(Object.keys(input).length!==1||!Number.isInteger(input.age))throw Error('Expected only a whole second age')
    response=answer({ok:input.age>=0&&input.age<=p.maxSeconds,age:input.age})
   }else response=route(req,p)
   if(response.content)req.onContentDelta?.(response.content)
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
