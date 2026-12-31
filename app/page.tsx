"use client";
import {useEffect,useRef,useState} from "react";
import {franc} from "franc-min";

const LANGS:[string,string,string,string][]=[ // tesseract, name, iso2, franc
["eng","English","en","eng"],["hin","Hindi","hi","hin"],["mar","Marathi","mr","mar"],["jpn","Japanese","ja","jpn"],
["chi_sim","Chinese Simplified","zh-CN","cmn"],["chi_tra","Chinese Traditional","zh-TW",""],["urd","Urdu","ur","urd"],
["kor","Korean","ko","kor"],["ara","Arabic","ar","arb"],["fra","French","fr","fra"],["deu","German","de","deu"],["spa","Spanish","es","spa"]];

// MyMemory accepts at most 500 bytes per request
function chunks(text:string,max=480){
  const enc=new TextEncoder(),out:string[]=[];let cur="";
  for(const word of text.match(/[^\s。！？]+[。！？]?\s*|[。！？\s]+/g)||[]){
    for(const part of enc.encode(word).length>max?Array.from(word):[word]){
      if(enc.encode(cur+part).length>max){out.push(cur);cur=""}
      cur+=part;
    }
  }
  if(cur)out.push(cur);
  return out.filter(c=>c.trim());
}

export default function Page(){
  const [file,setFile]=useState<File|null>(null),[url,setUrl]=useState("");
  const [text,setText]=useState(""),[result,setResult]=useState("");
  const [ocr,setOcr]=useState("eng"),[force,setForce]=useState(false);
  const [source,setSource]=useState("en"),[target,setTarget]=useState("hi");
  const [status,setStatus]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [voices,setVoices]=useState<SpeechSynthesisVoice[]>([]),[voice,setVoice]=useState("");
  const [rate,setRate]=useState(1),[audio,setAudio]=useState("Stopped");
  const job=useRef<AbortController|null>(null),speech=useRef(0);

  useEffect(()=>{
    const s=window.speechSynthesis;if(!s)return;
    const load=()=>setVoices(s.getVoices());load();s.addEventListener("voiceschanged",load);
    return()=>{s.removeEventListener("voiceschanged",load);s.cancel();job.current?.abort()};
  },[]);
  useEffect(()=>()=>{if(url)URL.revokeObjectURL(url)},[url]);

  const stop=()=>{speech.current++;window.speechSynthesis?.cancel();setAudio("Stopped")};
  const cancel=()=>{job.current?.abort();job.current=null;setBusy(false);setStatus("")};
  const begin=()=>{cancel();stop();setError("");setBusy(true);return job.current=new AbortController()};
  const clear=()=>{cancel();stop();setFile(null);setUrl("");setText("");setResult("");setError("")};

  function detect(t:string){
    const hit=LANGS.find(l=>l[3]===franc(t,{only:LANGS.map(l=>l[3]).filter(Boolean)}));
    if(hit)setSource(hit[2]);
  }

  async function extract(f:File){
    const c=begin();setText("");setResult("");
    let task:any,worker:any;
    const abort=()=>{worker?.terminate();task?.destroy()};
    c.signal.addEventListener("abort",abort);
    try{
      const pdfjs=await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc="/pdfjs/pdf.worker.min.mjs";
      const data=await f.arrayBuffer();if(c.signal.aborted)return;
      task=pdfjs.getDocument({data,cMapUrl:"/pdfjs/cmaps/",cMapPacked:true,standardFontDataUrl:"/pdfjs/standard_fonts/"});
      const pdf=await task.promise,pages:string[]=[];
      for(let n=1;n<=pdf.numPages;n++){
        setStatus(`Reading page ${n} of ${pdf.numPages}`);
        const page=await pdf.getPage(n);
        let t=(await page.getTextContent()).items.map((i:any)=>"str" in i?i.str+(i.hasEOL?"\n":""):"").join("").trim();
        if(force||t.length<15){
          setStatus(`OCR on page ${n} of ${pdf.numPages} (first run downloads language data)`);
          if(!worker){
            const {createWorker}=await import("tesseract.js");
            worker=await createWorker(ocr);
            if(c.signal.aborted){worker.terminate();return}
          }
          const base=page.getViewport({scale:1});
          const vp=page.getViewport({scale:Math.min(2,2000/Math.max(base.width,base.height))});
          const canvas=document.createElement("canvas");canvas.width=vp.width;canvas.height=vp.height;
          await page.render({canvasContext:canvas.getContext("2d")!,viewport:vp}).promise;
          const found=(await worker.recognize(canvas)).data.text.trim();
          if(found)t=found;
          canvas.width=canvas.height=0;
        }
        page.cleanup();
        if(c.signal.aborted)return;
        pages.push(t);setText(pages.filter(Boolean).join("\n\n"));
      }
      const all=pages.filter(Boolean).join("\n\n");
      if(!all)throw new Error("No text found. Choose the correct OCR language or use a clearer scan.");
      detect(all);setStatus(`Extracted ${pdf.numPages} page(s), ${pages.filter(p=>!p).length} empty`);
    }catch(e:any){
      if(!c.signal.aborted){setStatus("");setError("Could not read this PDF. "+(e?.message||e))}
    }finally{
      c.signal.removeEventListener("abort",abort);abort();
      if(job.current===c)setBusy(false);
    }
  }

  function pick(f?:File){
    if(!f)return;
    clear();
    if(!/\.pdf$/i.test(f.name))return setError("Please choose a .pdf file.");
    if(f.size>25*1024*1024)return setError("File is over 25 MB. Split it into smaller PDFs.");
    setFile(f);setUrl(URL.createObjectURL(f));extract(f);
  }

  async function translate(){
    const c=begin();setResult("");
    try{
      if(source===target){setResult(text);setStatus("Source and target are the same, so no translation was needed");return}
      const parts=chunks(text);let out="";
      for(let i=0;i<parts.length;i++){
        setStatus(`Translating part ${i+1} of ${parts.length}`);
        const r=await fetch("/api/translate",{method:"POST",signal:c.signal,body:JSON.stringify({text:parts[i],source,target})});
        const d=await r.json();
        if(!r.ok)throw new Error(d.error);
        out+=d.text+(parts[i].match(/\s+$/)?.[0]||" ");
        setResult(out);
      }
      setStatus("Translation complete");
    }catch(e:any){
      if(!c.signal.aborted){setStatus("");setError(e.message+" Partial output is incomplete; press Translate to retry.")}
    }finally{if(job.current===c)setBusy(false)}
  }

  const lang=target;
  const usable=voices.filter(v=>v.lang.toLowerCase().startsWith(lang));
  function play(){
    stop();
    const v=usable.find(v=>v.name===voice)||usable[0];
    if(!v)return setError("No voice for this language. Add it in Windows Settings > Time & language > Speech, or try Microsoft Edge.");
    const id=speech.current,parts=chunks(result,200);
    const next=(i:number)=>{
      if(id!==speech.current)return;
      if(i>=parts.length)return setAudio("Stopped");
      const u=new SpeechSynthesisUtterance(parts[i]);u.voice=v;u.lang=v.lang;u.rate=rate;
      u.onend=()=>next(i+1);
      u.onerror=()=>{if(id===speech.current){setAudio("Stopped");setError("Audio playback failed. Try another voice.")}};
      window.speechSynthesis.speak(u);
    };
    setAudio("Playing");next(0);
  }
  function download(ext:string){
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([result],{type:"text/plain;charset=utf-8"}));
    a.download=`${file?.name.replace(/\.pdf$/i,"")}-${target}.${ext}`;a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }
  const ready=!!result&&!busy;

  return <main>
    <h1>LinguaReader</h1><p>Translate a PDF into English, Hindi or Marathi, then listen to it.</p>
    <label className="drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();pick(e.dataTransfer.files[0])}}>
      {file?`${file.name} (${(file.size/1048576).toFixed(2)} MB). Drop or browse for another.`:"Drop a PDF here, or click to browse"}
      <input type="file" accept="application/pdf" onChange={e=>{pick(e.target.files?.[0]);e.target.value=""}}/>
    </label>
    <div className="row">
      <label>Scan (OCR) language <select value={ocr} onChange={e=>setOcr(e.target.value)}>{LANGS.map(l=><option key={l[0]} value={l[0]}>{l[1]}</option>)}</select></label>
      <label><input type="checkbox" checked={force} onChange={e=>setForce(e.target.checked)}/> Force OCR</label>
      {file&&<><button disabled={busy} onClick={()=>extract(file)}>Extract again</button><button onClick={clear}>Remove PDF</button></>}
      {busy&&<button onClick={cancel}>Cancel</button>}
    </div>
    <div role="status">{status}</div>{error&&<div role="alert">{error}</div>}
    <div className="grid">
      <section><h2>Original PDF</h2>{url?<iframe src={url} title="PDF preview"/>:<p>No PDF selected.</p>}</section>
      <section><h2>Extracted text</h2><textarea value={text} readOnly={busy} onChange={e=>setText(e.target.value)} placeholder="Text appears here"/></section>
      <section><h2>Translation</h2>
        <div className="row">
          <label>From <select value={source} disabled={busy} onChange={e=>setSource(e.target.value)}>{LANGS.map(l=><option key={l[2]} value={l[2]}>{l[1]}</option>)}</select></label>
          <label>To <select value={target} disabled={busy} onChange={e=>{stop();setResult("");setTarget(e.target.value)}}><option value="en">English</option><option value="hi">Hindi</option><option value="mr">Marathi</option></select></label>
          <button className="main" disabled={busy||!text.trim()} onClick={translate}>Translate</button>
        </div>
        <textarea value={result} readOnly placeholder="Translation appears here"/>
        <div className="row"><button disabled={!ready} onClick={()=>download("txt")}>Download .txt</button><button disabled={!ready} onClick={()=>download("md")}>Download .md</button></div>
      </section>
      <section><h2>Listen</h2>
        <div className="row">
          <label>Voice <select value={voice} onChange={e=>setVoice(e.target.value)}>{usable.length?usable.map(v=><option key={v.name}>{v.name}</option>):<option>No voice available</option>}</select></label>
          <label>Speed <select value={rate} onChange={e=>setRate(+e.target.value)}>{[0.75,1,1.25,1.5].map(r=><option key={r} value={r}>{r}x</option>)}</select></label>
        </div>
        <div className="row">
          <button className="main" disabled={!ready} onClick={play}>Play</button>
          <button disabled={audio!=="Playing"} onClick={()=>{window.speechSynthesis.pause();setAudio("Paused")}}>Pause</button>
          <button disabled={audio!=="Paused"} onClick={()=>{window.speechSynthesis.resume();setAudio("Playing")}}>Resume</button>
          <button disabled={audio==="Stopped"} onClick={stop}>Stop</button><span>{audio}</span>
        </div>
      </section>
    </div>
  </main>;
}
