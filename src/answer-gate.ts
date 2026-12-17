/** Bounded answer coverage and literal evidence checks, not a truth oracle. No network, model, writes or script execution. */
import { randomUUID } from 'node:crypto';
import { projectRoot, readSource, checkedPath } from './checkpoint';
import { STEER_LIMITS, checkDrift, type Lang } from './steer';
export const ANSWER_BOUNDARY = 'Checks only caller-declared coverage and literal source matches. A matching quote does not establish truth or entailment. Undeclared claims and omitted requirements may escape. No model, network, writes or tests are run; another AI client is not intercepted.';
const LIMIT = 24;
export interface AnswerRequirement { id: string; quote: string }
export interface AnswerPlan { words: string; requirements: AnswerRequirement[] }
export interface AnswerClaim { quote: string; kind: 'fact' | 'proposal' | 'unknown'; source?: { path: string; quote: string } }
export interface AnswerSubmission { reply: string; coverage: Array<{ id: string; quote: string }>; claims: AnswerClaim[] }
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function record(v: unknown, keys: string[]) { if (!obj(v) || Object.keys(v).some(k => !keys.includes(k))) throw new Error('Invalid answer fields.'); return v; }
function text(v: unknown, max=12000): string { if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Error('Invalid or excessive answer text.'); return v; }
function list(v: unknown): unknown[] { if (!Array.isArray(v) || v.length > LIMIT) throw new Error('At most 24 declared items.'); return v; }
export function parseAnswerPlan(v: unknown): AnswerPlan {
  const a=record(v,['words','requirements']); const words=text(a['words']);
  const requirements=list(a['requirements']).map(v=>{const r=record(v,['id','quote']); return {id:text(r['id'],64),quote:text(r['quote'],2000)};});
  if (!requirements.length || new Set(requirements.map(r=>r.id)).size !== requirements.length || requirements.some(r=>!words.includes(r.quote))) throw new Error('Distinct requirements must quote the original words literally.');
  return {words,requirements};
}
export function parseAnswerSubmission(v: unknown): AnswerSubmission {
  const a=record(v,['reply','coverage','claims']); const reply=text(a['reply'],48000);
  const coverage=list(a['coverage']).map(v=>{const r=record(v,['id','quote']);return {id:text(r['id'],64),quote:text(r['quote'],2000)};});
  if (new Set(coverage.map(c=>c.id)).size !== coverage.length) throw new Error('Duplicate coverage.');
  const claims=list(a['claims']).map(v=>{const r=record(v,['quote','kind','source']);const kind=r['kind']; if(kind!=='fact'&&kind!=='proposal'&&kind!=='unknown')throw new Error('Invalid claim kind.');
    const c: AnswerClaim={quote:text(r['quote'],2000),kind}; if(r['source']!==undefined){const s=record(r['source'],['path','quote']);c.source={path:checkedPath(s['path']),quote:text(s['quote'],2000)};}return c;});
  return {reply,coverage,claims};
}
export class AnswerGates {
  private sessions=new Map<string,{plan:AnswerPlan;root:string|null;expires:number}>();
  constructor(private now:()=>number=Date.now) {}
  private purge(){for(const [id,s] of this.sessions)if(s.expires<=this.now())this.sessions.delete(id);}
  async prepare(directory:string|null,input:unknown){this.purge();if(this.sessions.size>=32)throw new Error('Too many live answers.');const plan=parseAnswerPlan(input); const root=directory?await projectRoot(directory):null;
    if(this.sessions.size>=32)throw new Error("Too many live answers.");const id=randomUUID();this.sessions.set(id,{plan:structuredClone(plan),root,expires:this.now()+30*60000});return {answerId:id,requirements:plan.requirements,originalWords:plan.words,boundary:ANSWER_BOUNDARY};}
  async assess(directory:string|null,id:string,input:unknown,lang:Lang='en'){
    this.purge();const s=this.sessions.get(id);if(!s)throw new Error('Unknown or expired answer reference.');const root=directory?await projectRoot(directory):null;if(root!==s.root)throw new Error('Different project directory.');const a=parseAnswerSubmission(input);
    const blockers:string[]=[];
    for(const r of s.plan.requirements){const c=a.coverage.find(c=>c.id===r.id);if(!c||!a.reply.includes(c.quote))blockers.push(`Missing declared coverage: ${r.id}`);}
    for(const c of a.coverage)if(!s.plan.requirements.some(r=>r.id===c.id))blockers.push(`Unknown coverage: ${c.id}`);
    const evidence=[];
    const sources=new Map<string,Awaited<ReturnType<typeof readSource>>>();
    for(const c of a.claims){if(!a.reply.includes(c.quote))blockers.push('Declared claim is not in reply.');
      if(c.kind!=='fact')continue;
      if(!root||!c.source){blockers.push('Declared fact has no readable project source.');continue;}
      try{let source=sources.get(c.source.path);if(!source){source=await readSource(root,c.source.path);sources.set(c.source.path,source);}const matches=source.text.includes(c.source.quote);evidence.push({path:c.source.path,sha256:source.receipt.sha256,literalMatch:matches});if(!matches)blockers.push('Declared source quote does not match.');}catch{blockers.push('Declared source is unreadable.');}
    }
    if(!a.claims.length)blockers.push('No claims classified; review is incomplete.');
    const comparable=s.plan.words.length<=STEER_LIMITS.words;const drift=checkDrift(null,a.reply,lang,comparable?s.plan.words:undefined);for(const f of drift.findings)blockers.push(`Word finding: ${f.kind}`);
    return {status:blockers.length?'hold':'declared-checks-passed',truthCertified: false,wholeAnswerCertified:false,blockers,evidence,coverage:s.plan.requirements.map(r=>({id:r.id,literalReplyMatch:!!a.coverage.find(c=>c.id===r.id&&a.reply.includes(c.quote))})),wordFindings:drift.findings,nameMatch:comparable?drift.scope:"not-run-words-too-long",boundary:ANSWER_BOUNDARY};
  }
}
