import { ownerPageSession } from './api/[[path]].js';

const privatePage = /^(?:\/active(?:\/|$)|\/kid(?:\/|$)|\/kids(?:\/|$)|\/tai-nguyen-xgimi(?:\/?$|\/index\.html$))/;

export async function onRequest(context) {
  const path = new URL(context.request.url).pathname;
  if (!privatePage.test(path)) return context.next();
  let authenticated = false;
  try { authenticated = await ownerPageSession(context.request,context.env); } catch { /* Invalid cookie. */ }
  const headers = {'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow, noarchive'};
  if (!authenticated) return new Response(null,{status:302,headers:{...headers,Location:'/nguyen-minh-duy/'}});
  if (path === '/kid' || path === '/kid/') return new Response(null,{status:302,headers:{...headers,Location:'/kids/'}});
  const response = await context.next();
  const result = new Response(response.body,response);
  for (const [name,value] of Object.entries(headers)) result.headers.set(name,value);
  return result;
}
