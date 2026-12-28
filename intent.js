// Small local multinomial naive Bayes model. Its only privilege is choosing a view.
// These short examples are synthetic. Do not interpret the scores as confidence.
const prompts={
 freshness:['how old is the dispatch report','what is the time limit','is the reading stale or expired','is the timestamp in the future','why did the age fail','check data freshness clock seconds'],
 agreement:['do they agree','which version is wrong','are both revisions the same','is the bay occupied or clear','why do the reports conflict','check agreement mismatch and status'],
 decision:['can we open the bay','what is the decision','why are we on hold','can we proceed','is it ready','show my result']
}
const tokens=s=>s.toLowerCase().match(/[a-z]+/g)||[]
const vocab=new Set()
const classes=Object.entries(prompts).map(([name,examples])=>{
 const words=tokens(examples.join(' ')),counts=new Map()
 for(const w of words){counts.set(w,(counts.get(w)||0)+1);vocab.add(w)}
 return {name,counts,n:words.length}
})
export function classify(s){
 const words=tokens(s).filter(w=>vocab.has(w)&&!['do','they','we','can','is','the','a','in','to','what','why','are','how','my','or','of','and','did','it','check','show'].includes(w))
 if(!words.length)return null
 return classes.map(c=>({name:c.name,score:words.reduce((acc,w)=>acc+Math.log(((c.counts.get(w)||0)+1)/(c.n+vocab.size)),0)})).sort((a,b)=>b.score-a.score)[0].name
}
