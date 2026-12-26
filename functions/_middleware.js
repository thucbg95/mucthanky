const removedPages = /^\/tai-nguyen-xgimi(?:\/?$|\/index\.html$)/;
const removedManagementPage = /^\/tai-nguyen-xgimi\/quan-ly(?:\/?$|\/index\.html$)/;

export async function onRequest(context) {
  const path = new URL(context.request.url).pathname;
  const headers = {'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow, noarchive'};
  if (removedManagementPage.test(path)) {
    return new Response(null,{status:302,headers:{...headers,Location:'/404'}});
  }
  if (removedPages.test(path)) {
    const response=await context.next();
    if(response.status===404 && response.body){
      const output=new Response(response.body,response);
      for(const [name,value] of Object.entries(headers))output.headers.set(name,value);
      return output;
    }
    return new Response('<!doctype html><html lang="vi"><meta charset="utf-8"><title>Không tìm thấy trang</title><h1>Không tìm thấy trang</h1><p><a href="/">Về trang chủ</a></p></html>',
      {status:404,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
  }
  if (path === '/kid' || path === '/kid/') return new Response(null,{status:302,headers:{...headers,Location:'/kids/'}});
  return context.next();
}
