const removedPages = /^\/tai-nguyen-xgimi(?:\/quan-ly)?(?:\/?$|\/index\.html$)/;

export async function onRequest(context) {
  const path = new URL(context.request.url).pathname;
  const headers = {'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow, noarchive'};
  if (removedPages.test(path)) {
    const response=await context.env.ASSETS.fetch(new URL('/404',context.request.url));
    if(response.ok && response.body){
      const output=new Response(response.body,{status:404,headers:response.headers});
      for(const [name,value] of Object.entries(headers))output.headers.set(name,value);
      return output;
    }
    return new Response('<!doctype html><html lang="vi"><meta charset="utf-8"><title>Không tìm thấy trang</title><h1>Không tìm thấy trang</h1><p><a href="/">Về trang chủ</a></p></html>',
      {status:404,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
  }
  if (path === '/kid' || path === '/kid/') return new Response(null,{status:302,headers:{...headers,Location:'/kids/'}});
  return context.next();
}
