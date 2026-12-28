let current
export function update(sample){current=structuredClone(sample)}
export function registerActions(actions){
 actions.register({name:'snapshot',effect:'read',description:'Return the frozen pair of synthetic bay readings for this check.',inputSchema:{type:'object',properties:{},additionalProperties:false},execute:()=>{if(!current)throw Error('No snapshot');return current}})
}
