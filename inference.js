import weights from './relay-weights.js'
export const model='relay-neural-v1'
// Small, closed-vocabulary neural policy. Decode one grounded token at a time.
export function predict(context,allowed,trace){
 const tokens=new Set(context.toLowerCase().match(/[a-z_]+/g))
 let x=weights.vocab.map(w=>Number(tokens.has(w)))
 for(const [i,{W,b}] of weights.layers.entries()){
  x=W.map((row,j)=>{
   const v=row.reduce((s,w,k)=>s+w*x[k],b[j])
   return i===0?Math.tanh(v):v
  })
 }
 const top=Math.max(...x), token=weights.labels[x.indexOf(top)]
 const prob=1/x.reduce((s,v)=>s+Math.exp(v-top),0)
 if(!(prob>=.95)||!allowed.includes(token))throw Error('Uncertain or invalid model output')
 trace.push({token,score:+prob.toFixed(4)})
 return token
}
export function range(age,limit){
 if(!Number.isSafeInteger(age))throw Error('Invalid timestamp')
 return age<0?'negative':age>limit?'above':'within'
}
