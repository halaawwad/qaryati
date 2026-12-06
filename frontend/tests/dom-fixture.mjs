// Minimal string-backed DOM adapter shared by page tests. Not a browser renderer:
// it parses ids, buttons and form controls from innerHTML so real handlers can run.
import { setImmediate as flush } from 'node:timers/promises';

export class Element {
  innerHTML='';textContent='';value='';disabled=false;dataset={};attrs={};events={};id='';elements=[];checked=false;
  addEventListener(type,fn){this.events[type]=fn;}
  removeEventListener(type){delete this.events[type];}
  fire(type,extra={}){return this.events[type]?.({preventDefault(){},target:this,...extra}) ?? this['on'+type]?.({preventDefault(){},target:this,...extra});}
  setAttribute(k,v){this.attrs[k]=v;}getAttribute(k){return this.attrs[k]??null;}removeAttribute(k){delete this.attrs[k];}focus(){}after(hint){this.hint=hint;}
  closest(){return null;}
  querySelectorAll(){return [];}querySelector(){return null;}
  get isConnected(){return true;}
  ownerDocument={createElement:()=>new Element()};
  classList={toggle(){},add(){},remove(){},contains(){return false;}};
}

export function domFixture() {
  const nodes=new Map(),buttons=[],root=new Element();let html='';
  const attr=(tag,key)=>new RegExp('\\s'+key+'="([^"]*)"').exec(tag)?.[1];
  // Nested fragments assigned to an element are parsed into the same lookup table.
  const child=()=>{const el=new Element();let inner='';Object.defineProperty(el,'innerHTML',{get:()=>inner,set:v=>{inner=String(v);parse(inner);}});return el;};
  const parse=value=>{
    for(const match of value.matchAll(/<(\w+)\b([^>]*)>/g)) {
      const tag=match[0],id=attr(tag,'id');if(id&&!nodes.has(id)){const el=child();el.id=id;nodes.set(id,el);}
      if(match[1]==='button') {const b=id?nodes.get(id):new Element();b.type=attr(tag,'type')||'submit';b.tagName='BUTTON';b.disabled=/\sdisabled\b/.test(tag);
        for(const d of tag.matchAll(/data-([\w-]+)(?:="([^"]*)")?/g)) b.dataset[d[1].replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=d[2]??'';
        buttons.push(b);
      }
    }
    for(const match of value.matchAll(/<form[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g)) {
      const form=nodes.get(match[1]);form.elements=[];
      for(const input of match[2].matchAll(/<(input|select|textarea)\b[^>]*name="([^"]+)"[^>]*>/g)) {
        const field=new Element();field.name=input[2];field.value=attr(input[0],'value')??'';field.type=attr(input[0],'type')||'';field.checked=/\schecked\b/.test(input[0]);
        const fieldId=attr(input[0],'id');if(fieldId)nodes.set(fieldId,field);
        form.elements.push(field);
      }
      form.elements.push(...buttons.filter(b=>b.type==='submit'&&match[2].includes(b.dataset.mutation!==undefined?'data-mutation':'')));
      form.elements.namedItem=name=>form.elements.find(e=>e.name===name);
      form.ownerDocument={createElement:()=>new Element()};
      form.querySelectorAll=()=>[];form.querySelector=()=>null;
    }
  };
  Object.defineProperty(root,'innerHTML',{get:()=>html,set:value=>{html=value;nodes.clear();buttons.length=0;parse(value);}});
  root.querySelector=selector=>{
    const id=selector.slice(1);
    if(!nodes.has(id) && [...nodes.values()].some(n=>String(n.innerHTML).includes('id="'+id+'"'))) nodes.set(id,new Element());
    return nodes.get(id)??null;
  };
  root.querySelectorAll=selector=>{
    const m=/^\[data-([\w-]+)\]$/.exec(selector);
    if(!m)return [];
    const key=m[1].replace(/-([a-z])/g,(_,c)=>c.toUpperCase());
    return buttons.filter(b=>key in b.dataset);
  };
  const originalFormData=globalThis.FormData,originalLocation=globalThis.location;
  globalThis.FormData=class {constructor(form){return form.elements.filter(e=>e.name&&!e.disabled&&(!['checkbox','radio'].includes(e.type)||e.checked)).map(e=>[e.name,e.value]);}};
  globalThis.location={hash:''};
  return {root,nodes,buttons,
    fill(formId,fields){const form=nodes.get(formId);for(const field of form.elements)if(field.name&&field.name in fields)field.value=String(fields[field.name]??'');},
    async submit(formId){nodes.get(formId).fire('submit');await flush();await flush();},
    restore(){globalThis.FormData=originalFormData;globalThis.location=originalLocation;}};
}
