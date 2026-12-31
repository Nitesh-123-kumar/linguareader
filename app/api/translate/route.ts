export async function POST(req:Request){
  const fail=(error:string,status:number)=>Response.json({error},{status});
  const {text,source,target}=await req.json().catch(()=>({}));
  if(typeof text!=="string"||!text.trim()||Buffer.byteLength(text)>500||!["en","hi","mr"].includes(target)||!/^[a-z]{2}(-[A-Z]{2})?$/.test(source))
    return fail("Invalid translation request.",400);
  const q=new URLSearchParams({q:text,langpair:`${source}|${target}`});
  if(process.env.MYMEMORY_EMAIL) q.set("de",process.env.MYMEMORY_EMAIL);
  try{
    const r=await fetch("https://api.mymemory.translated.net/get?"+q,{signal:AbortSignal.timeout(15000),cache:"no-store"});
    const d=await r.json();
    if(r.status===429||Number(d.responseStatus)===429||d.quotaFinished) return fail("Free daily translation limit reached. Try tomorrow, or set MYMEMORY_EMAIL in .env.local.",429);
    const out=d.responseData?.translatedText;
    if(!r.ok||Number(d.responseStatus)!==200||!out) return fail("Translation failed: "+(d.responseDetails||r.status),502);
    return Response.json({text:out});
  }catch{return fail("Translation service is not reachable. Check internet and retry.",502)}
}
