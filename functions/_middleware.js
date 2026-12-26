import { ownerPageSession } from './api/[[path]].js';

const managementPage = /^\/tai-nguyen-xgimi\/quan-ly(?:\/?$|\/index\.html$)/;

export async function onRequest(context) {
  const path = new URL(context.request.url).pathname;
  const headers = {'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow, noarchive'};
  if (/^\/tai-nguyen-xgimi(?:\/?$|\/index\.html$)/.test(path)) return new Response(null,{status:404,headers});
  if (path === '/kid' || path === '/kid/') return new Response(null,{status:302,headers:{...headers,Location:'/kids/'}});
  if (!managementPage.test(path)) return context.next();
  let authenticated = false;
  try { authenticated = await ownerPageSession(context.request,context.env); } catch { /* Invalid cookie. */ }
  if (!authenticated) return new Response(null,{status:302,headers:{...headers,Location:'/nguyen-minh-duy/'}});
  const response = await context.next();
  const result = new Response(response.body,response);
  for (const [name,value] of Object.entries(headers)) result.headers.set(name,value);
  return result;
}
