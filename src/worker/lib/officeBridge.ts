import { ID_RE } from '@shared/officeBridge';
export async function officeBridgeCall(env:{DOC_DO:DurableObjectNamespace},id:string,action:string,body:unknown){
 if(!ID_RE.test(id))return Response.json({error:'Invalid session code'},{status:400});
 const stub=env.DOC_DO.get(env.DOC_DO.idFromName('office-ai:'+id));
 return stub.fetch('https://office-internal/office-ai/'+action,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
}

export function officeDirectoryCall(env: { DOC_DO: DurableObjectNamespace }, action: string, body: unknown = {}) {
 const stub = env.DOC_DO.get(env.DOC_DO.idFromName("office-discovery:owner"));
 return stub.fetch("https://office-internal/office-discovery/" + action, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
 });
}
