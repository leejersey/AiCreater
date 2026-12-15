import AgentStudio from '../AgentStudio';
export default async function Project({params}:{params:Promise<{id:string}>}){const {id}=await params;return <AgentStudio key={id} id={id}/>;}
