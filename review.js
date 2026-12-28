import {AgentNetwork,validateNetwork} from './runtime/kernel.js'
import {RemoteRegistry} from './runtime/remote.js'
import {consumeAgentBudget} from './runtime/runner.js'
const by=id=>document.getElementById(id)
const base=new URL('.',location.href)
const peer='https://raw.githubusercontent.com/darkwaterlife/relay-check/d89c69610f1fb16d1d1145c485185cbeda275427/peer'
const origin=new URL(peer).origin
function requireTest(ok,why){if(!ok)throw Error(why)}
export function publicRequest(age){if(!Number.isInteger(age))throw Error('Invalid public age');return {user_message:{text:JSON.stringify({age})}}}
export function setup(engine){
 by('scope').textContent='Allow three public reads from '+origin+' for the Quay policy (manifest, network and links). The policy runs here. No readings or keys are sent.'
 by('compare').onclick=async()=>{
  const raw=by('receipt').textContent
  if(!raw){by('peerResult').textContent='Finish the main check first.';return}
  const snapshot=JSON.parse(raw)
  if(!snapshot.snapshot.b){by('peerResult').textContent='No age to review. Restore the missing report first.';return}
  const out=by('peerResult');out.textContent='Loading policy…';by('compare').disabled=true
  try{
   requireTest(origin!==location.origin,'Second origin required')
   const policy={...engine.top.manifest,allowed_peers:[origin]}
   const session=await engine.resolveRemote(peer+'/quay',[],null,policy)
   requireTest(session.network.name==='quay'&&session.network.findFrontMan()==='inspector','Wrong peer')
   requireTest(session.llm.baseUrl===engine.top.llm.baseUrl,'Unexpected router')
   const n=session.llm.policy.maxSeconds
   requireTest(Number.isInteger(n)&&n>=1&&n<=60,'Invalid peer policy')
   const age=snapshot.snapshot.b.age
   const request=publicRequest(age)
   session.llm.trace=[]
   const res=await session.invoke(request,{composition:{deadline:Date.now()+4000,maxAgentCalls:1,agentCalls:0,maxRemoteCalls:0,remoteCalls:0,peerCalls:new Map(),maxCallsPerPeer:0}})
   requireTest(!Object.keys(res.slyData||{}).length,'Private return rejected')
   const verdict=JSON.parse(res.result.text)
   requireTest(verdict.age===age&&typeof verdict.ok==='boolean','Invalid peer reply')
   if(raw!==by('receipt').textContent){out.textContent='Snapshot changed. Run again.';return}
   const detail={source:peer,model:session.llm.model,inference:session.llm.trace,network:session.network.name,router:session.llm.baseUrl,ageSeconds:age,maxSeconds:n,advisory:verdict.ok?'FRESH':'HOLD'}
   by('receipt').textContent=JSON.stringify({...snapshot,peer:detail},null,2)
   out.textContent='Quay · '+(verdict.ok?'FRESH':'HOLD')+' under '+n+'s policy. Dispatch is '+age+'s old. Main decision stays '+snapshot.decision+'.'
  }catch(e){out.textContent='Peer unavailable · '+e.message}finally{by('compare').disabled=false}
 }
 by('verify').onclick=()=>{
  let lines=[]
  function expect(label,fn,match){
   try{fn();lines.push('FAILED · '+label)}catch(e){lines.push((match.test(e.message)?'Blocked':'FAILED')+' · '+label+' — '+e.message)}
  }
  expect('invalid graph',()=>{let v=validateNetwork(new AgentNetwork({tools:[{name:'x',tools:['missing']} ]},'bad'));if(v.errors.length)throw Error(v.errors.join(' '))},/missing/)
  expect('cycle',()=>engine.registry.checkCycle([RemoteRegistry.keyOf(peer,'quay')],peer,'quay'),/cycle/)
  expect('exhausted budget',()=>{let reason=consumeAgentBudget({agentCalls:1,maxAgentCalls:1,deadline:Date.now()+3000});if(reason)throw Error(reason)},/limit/)
  expect('denied origin',()=>engine._assertAllowedPeer('https://unlisted.invalid',engine.top.manifest),/allowed_peers/)
  by('tests').textContent=lines.join('\n')
 }
}
