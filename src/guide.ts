/** Read-only step guidance, scoped to one client. Caller-supplied plans are not independently understood. */
import { randomUUID } from "node:crypto";
import { Checkpoints, CHECKPOINT_LIMITS, parseTask, projectRoot, type TaskSpec } from "./checkpoint";
import type { Memory } from "./memory";
import type { Lang } from "./steer";

export const GUIDE_LIMITS = { steps: 8, requirements: 24, sessions: 16, lifetime: CHECKPOINT_LIMITS.lifetime } as const;
export const GUIDE_BOUNDARY = "Only declared requirements, sequence and literal file conditions are checked. No model, network, scripts or writes. This does not lock other tools, certify meaning, truth or whole-task completion, or prove runtime behaviour. Omitted requirements can escape.";
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const exact = (v: Record<string, unknown>, keys: string[]) => { if (Object.keys(v).some(k => !keys.includes(k))) throw new Error("Unknown guide field."); };
const text = (v: unknown, max: number): string => { if (typeof v !== "string" || !v.trim() || v.length > max) throw new Error("Invalid guide text."); return v; };
const array = (v: unknown, max: number): unknown[] => { if (!Array.isArray(v) || !v.length || v.length > max) throw new Error("Invalid guide list."); return v; };
export interface GuidePlan { words: string; requirements: { id: string; quote: string }[]; steps: { id: string; title: string; requirementIds: string[]; task: TaskSpec }[] }
export function guideRequest(words: string) {
  text(words, CHECKPOINT_LIMITS.words);
  return { words, instructions: "Draft at most 8 small ordered steps from the person's original words and verified project context. Preserve negations and the approved place. First declare distinct requirements with literal quotes, then assign every declared requirement to a step. Each task repeats the original words and has scopeQuote, contextFiles, conditions and runtimeChecks as in prepare_task. Do not invent approval or silently resolve essential unknowns. Tests are not literal matches: keep runtime checks explicit. Return {words, requirements:[{id,quote}], steps:[{id,title,requirementIds,task}]}. The AI drafts; TRONM only validates. Use prepare_guide with this proposal before work.", boundary: GUIDE_BOUNDARY };
}
export function parseGuide(input: unknown): GuidePlan {
  if (!record(input)) throw new Error("Guide must be an object.");
  exact(input, ["words", "requirements", "steps"]);
  const words = text(input["words"], CHECKPOINT_LIMITS.words);
  const id = (v: unknown) => { const s = text(v,64); if (!/^[a-zA-Z0-9_-]+$/.test(s)) throw new Error("Invalid guide id."); return s; };
  const requirements = array(input["requirements"], GUIDE_LIMITS.requirements).map(v => {
    if (!record(v)) throw new Error("Invalid requirement."); exact(v,["id","quote"]);
    const quote = text(v["quote"],2000); if (!words.includes(quote)) throw new Error("Requirement quote is not in original words.");
    return {id:id(v["id"]),quote};
  });
  if (new Set(requirements.map(r=>r.id)).size !== requirements.length) throw new Error("Duplicate requirement id.");
  const known = new Set(requirements.map(r=>r.id));
  const steps = array(input["steps"],GUIDE_LIMITS.steps).map(v=>{
    if (!record(v)) throw new Error("Invalid step."); exact(v,["id","title","requirementIds","task"]);
    const requirementIds = array(v["requirementIds"], GUIDE_LIMITS.requirements).map(id);
    if (new Set(requirementIds).size !== requirementIds.length || requirementIds.some(r=>!known.has(r))) throw new Error("Unknown or duplicate step requirement.");
    const task = parseTask(v["task"]);
    if (task.words !== words) throw new Error("Step must preserve the unchanged original words.");
    return {id:id(v["id"]),title:text(v["title"],240),requirementIds,task};
  });
  if (new Set(steps.map(s=>s.id)).size !== steps.length) throw new Error("Duplicate step id.");
  const covered = new Set(steps.flatMap(s=>s.requirementIds));
  if (requirements.some(r=>!covered.has(r.id))) throw new Error("Declared requirement has no step.");
  return {words,requirements,steps};
}
type Bound = { root:string; plan:GuidePlan; expires:number; cursor:number; busy:boolean; gates:Checkpoints[]; taskIds:string[]; replies:string[] };
export class Guides {
  private sessions = new Map<string,Bound>();
  constructor(private now:()=>number = Date.now) {}
  private purge() { for (const [id,s] of this.sessions) if (s.expires <= this.now()) this.sessions.delete(id); }
  async prepare(directory:string,input:unknown) {
    this.purge();
    if (this.sessions.size >= GUIDE_LIMITS.sessions) throw new Error("Too many live guides.");
    const plan = parseGuide(input), root = await projectRoot(directory);
    const gates:Checkpoints[] = [], taskIds:string[] = [], context = [];
    for (const step of plan.steps) {
      const gate = new Checkpoints(this.now), prepared = await gate.prepare(root,step.task);
      gates.push(gate); taskIds.push(prepared.taskId); context.push({stepId:step.id,files:prepared.context});
    }
    this.purge();
    if (this.sessions.size >= GUIDE_LIMITS.sessions) throw new Error("Too many live guides.");
    const guideId = randomUUID();
    // Independent parsed objects: caller mutations after prepare never alter the binding.
    this.sessions.set(guideId,{root,plan,expires:this.now()+GUIDE_LIMITS.lifetime,cursor:0,busy:false,gates,taskIds,replies:[]});
    return {guideId,originalWords:plan.words,requirements:plan.requirements,context,currentStep:plan.steps[0],boundary:GUIDE_BOUNDARY};
  }
  async assess(directory:string,guideId:string,stepId:string,reply:string,memory:Memory|null,lang:Lang) {
    this.purge(); const s = this.sessions.get(guideId);
    if (!s) throw new Error("Unknown or expired guide reference.");
    if (s.busy) throw new Error("Guide assessment already in progress.");
    s.busy = true;
    try {
      if (await projectRoot(directory) !== s.root) throw new Error("Guide belongs to another project.");
      const current = s.plan.steps[s.cursor];
      if (!current || current.id !== stepId) throw new Error("Only the current step may be assessed; no skip or replay.");
      // Earlier conditions are freshly checked before every advance; stale successes cannot qualify.
      const reports = [];
      for (let i=0;i<=s.cursor;i++) {
        const gate=s.gates[i],taskId=s.taskIds[i],priorReply=i===s.cursor?reply:s.replies[i];
        if (!gate || !taskId || priorReply===undefined) throw new Error("Missing bound step.");
        reports.push(await gate.assess(s.root,taskId,priorReply,false,memory,lang));
      }
      if (s.expires <= this.now()) { this.sessions.delete(guideId); throw new Error("Guide expired during assessment."); }
      const blockers = reports.flatMap((r,i)=>r.blockers.map(b=>`${s.plan.steps[i]?.id}: ${b}`));
      if (blockers.length) return {guideId,status:"hold",currentStep:current,blockers,reports,releaseAsCompleted:false,boundary:GUIDE_BOUNDARY};
      s.replies.push(reply); s.cursor++;
      return {guideId,status:s.cursor===s.plan.steps.length?"declared-file-steps-passed":"next-step",currentStep:s.plan.steps[s.cursor]??null,blockers,reports,releaseAsCompleted:false,boundary:GUIDE_BOUNDARY};
    } finally { s.busy=false; }
  }
}
