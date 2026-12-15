'use client';
import React,{useState} from 'react';
import {Check,Copy} from '../Icons';

function CodeBlock({lang,code}:{lang:string;code:string}){
  const [copied,setCopied]=useState(false);
  const copy=()=>{
    navigator.clipboard?.writeText(code).then(()=>{
      setCopied(true);
      setTimeout(()=>setCopied(false),1600);
    }).catch(()=>{});
  };
  return <div className="md-code-block">
    <div className="md-code-head">
      <span>{lang||'code'}</span>
      <button type="button" className="md-code-copy" onClick={copy} aria-label="复制代码">
        {copied?<><Check size={11}/><span>已复制</span></>:<><Copy size={11}/><span>复制</span></>}
      </button>
    </div>
    <pre><code>{code}</code></pre>
  </div>;
}

function renderInline(text:string,keyPrefix:string):React.ReactNode[]{
  const nodes:React.ReactNode[]=[];
  const re=/(`[^`\n]+`|\*\*[^*\n]+?\*\*|\*[^*\n]+?\*|\[[^\]]+\]\((https?:\/\/[^\s)]+)\))/g;
  let last=0,match:RegExpExecArray|null,idx=0;
  while((match=re.exec(text))!==null){
    if(match.index>last)nodes.push(text.slice(last,match.index));
    const token=match[0];
    const k=`${keyPrefix}-${idx++}`;
    if(token.startsWith('`')){
      nodes.push(<code key={k} className="md-inline-code">{token.slice(1,-1)}</code>);
    }else if(token.startsWith('**')){
      nodes.push(<strong key={k}>{renderInline(token.slice(2,-2),k)}</strong>);
    }else if(token.startsWith('*')){
      nodes.push(<em key={k}>{token.slice(1,-1)}</em>);
    }else if(token.startsWith('[')){
      const close=token.indexOf('](');
      const label=token.slice(1,close);
      const href=match[2];
      nodes.push(<a key={k} href={href} target="_blank" rel="noreferrer noopener" className="md-link">{label}</a>);
    }
    last=re.lastIndex;
  }
  if(last<text.length)nodes.push(text.slice(last));
  return nodes;
}

export function ChatMarkdown({text}:{text:string}){
  const lines=text.replace(/\r\n/g,'\n').split('\n');
  const blocks:React.ReactNode[]=[];
  let i=0,bk=0;

  while(i<lines.length){
    const line=lines[i];
    if(!line.trim()){i++;continue;}

    // Fenced code block
    const fence=line.match(/^```([\w-]*)\s*$/);
    if(fence){
      const lang=fence[1]||'';
      const codeLines:string[]=[];
      i++;
      while(i<lines.length&&!/^```\s*$/.test(lines[i])){
        codeLines.push(lines[i]);
        i++;
      }
      if(i<lines.length)i++;
      blocks.push(<CodeBlock key={`b${bk++}`} lang={lang} code={codeLines.join('\n')}/>);
      continue;
    }

    // Heading
    const heading=line.match(/^(#{1,4})\s+(.+)$/);
    if(heading){
      const lvl=heading[1].length;
      const content=renderInline(heading[2].trim(),`h${bk}`);
      if(lvl===1)blocks.push(<h1 key={`b${bk++}`} className="md-h md-h1">{content}</h1>);
      else if(lvl===2)blocks.push(<h2 key={`b${bk++}`} className="md-h md-h2">{content}</h2>);
      else if(lvl===3)blocks.push(<h3 key={`b${bk++}`} className="md-h md-h3">{content}</h3>);
      else blocks.push(<h4 key={`b${bk++}`} className="md-h md-h4">{content}</h4>);
      i++;
      continue;
    }

    // Horizontal rule
    if(/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line)){
      blocks.push(<hr key={`b${bk++}`} className="md-hr"/>);
      i++;
      continue;
    }

    // Blockquote
    if(/^\s*>\s?/.test(line)){
      const quoteLines:string[]=[];
      while(i<lines.length&&/^\s*>\s?/.test(lines[i])){
        quoteLines.push(lines[i].replace(/^\s*>\s?/,''));
        i++;
      }
      blocks.push(<blockquote key={`b${bk++}`} className="md-quote">{quoteLines.map((q,qi)=><p key={qi}>{renderInline(q,`q${bk}-${qi}`)}</p>)}</blockquote>);
      continue;
    }

    // Unordered list
    if(/^\s*[-*•]\s+/.test(line)){
      const items:{indent:number;text:string}[]=[];
      while(i<lines.length&&/^\s*[-*•]\s+/.test(lines[i])){
        const m=lines[i].match(/^(\s*)[-*•]\s+(.*)$/)!;
        items.push({indent:m[1].length,text:m[2]});
        i++;
      }
      blocks.push(<ul key={`b${bk++}`} className="md-ul">{items.map((it,li)=><li key={li} className={it.indent>=2?'md-li-nested':undefined}>{renderInline(it.text,`ul${bk}-${li}`)}</li>)}</ul>);
      continue;
    }

    // Ordered list
    if(/^\s*\d+\.\s+/.test(line)){
      const items:string[]=[];
      while(i<lines.length&&/^\s*\d+\.\s+/.test(lines[i])){
        items.push(lines[i].replace(/^\s*\d+\.\s+/,''));
        i++;
      }
      blocks.push(<ol key={`b${bk++}`} className="md-ol">{items.map((it,li)=><li key={li}>{renderInline(it,`ol${bk}-${li}`)}</li>)}</ol>);
      continue;
    }

    // Normal paragraph (group consecutive plain lines)
    const para:string[]=[];
    while(i<lines.length&&lines[i].trim()&&!/^(```|#{1,4}\s|\s*[-*•]\s+|\s*\d+\.\s+|\s*>\s?|(-{3,}|\*{3,}|_{3,})\s*$)/.test(lines[i])){
      para.push(lines[i]);
      i++;
    }
    blocks.push(<p key={`b${bk++}`} className="md-p">{para.map((p,pi)=><React.Fragment key={pi}>{pi>0&&<br/>}{renderInline(p,`p${bk}-${pi}`)}</React.Fragment>)}</p>);
  }

  return <div className="md-body">{blocks}</div>;
}
