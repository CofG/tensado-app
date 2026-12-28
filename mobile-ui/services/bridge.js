/** @type {{transport: null | ((url:string, options:RequestInit)=>Promise<{status:number,body:string}>), persist:null | ((token:string|null)=>Promise<void>), share:null | ((name:string, bytes:number[])=>Promise<void>), getItem:null | ((key:string)=>Promise<string|null>), setItem:null | ((key:string, value:string|null)=>Promise<void>)}} */
export const bridge = { transport:null, persist:null, share:null, getItem:null, setItem:null };
export async function apiFetch(url, options) {
  let response;
  if (bridge.transport) {
    const result = await bridge.transport(url, options);
    response = new Response(result.body || null, {status:result.status});
  } else {
    response = await fetch(url,options);
  }
  if (response.status === 401 && options.headers.Authorization) window.dispatchEvent(new Event("session-expired"));
  return response;
}
