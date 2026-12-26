const removedPages = /^\/tai-nguyen-xgimi(?:\/quan-ly)?(?:\/?$|\/index\.html$)/;

export async function onRequest(context) {
  const path = new URL(context.request.url).pathname;
  const headers = {'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow, noarchive'};
  if (removedPages.test(path)) return new Response(null,{status:404,headers});
  if (path === '/kid' || path === '/kid/') return new Response(null,{status:302,headers:{...headers,Location:'/kids/'}});
  return context.next();
}
