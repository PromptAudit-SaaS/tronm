import { test, expect } from "bun:test";
import { mkdtemp, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Guides, parseGuide, guideRequest, GUIDE_LIMITS } from "./guide";
import { callTool, type McpContext, MCP_TOOLS } from "./mcp";
const words = "Improve the chat receipt. Keep the comparison.";
const plan = () => ({ words, requirements: [{id:"receipt",quote:"chat receipt"},{id:"comparison",quote:"Keep the comparison"}], steps: [
  {id:"receipt",title:"Chat receipt",requirementIds:["receipt"],task:{words,scopeQuote:"chat receipt",contextFiles:["source.ts"],conditions:[{id:"receipt",path:"source.ts",contains:"inline",present:true}],runtimeChecks:[] as string[]}},
  {id:"comparison",title:"Comparison",requirementIds:["comparison"],task:{words,scopeQuote:"Keep the comparison",contextFiles:["source.ts"],conditions:[{id:"comparison",path:"source.ts",contains:"compare",present:true}],runtimeChecks:[] as string[]}},
] });
async function fixture(run:(root:string)=>Promise<void>) { const root=await mkdtemp(join(tmpdir(),"tronm-guide-")); try { await writeFile(join(root,"source.ts"),"inline compare"); await run(root); } finally { await rm(root,{recursive:true,force:true}); } }
const reply="The declared string is present.";
test("guide refuses invented quotes, omitted requirements, duplicate ids and changed scope",()=>{
  expect(guideRequest(words).words).toBe(words); expect(guideRequest(words).instructions).toContain("The AI drafts");
  const badQuote=plan();badQuote.requirements[0]!.quote="web page";expect(()=>parseGuide(badQuote)).toThrow();
  const uncovered=plan();uncovered.steps.pop();expect(()=>parseGuide(uncovered)).toThrow("no step");
  const changed=plan();changed.steps[0]!.task.words=words+" extra";expect(()=>parseGuide(changed)).toThrow("unchanged");
  const duplicate=plan();duplicate.steps[1]!.id="receipt";expect(()=>parseGuide(duplicate)).toThrow("Duplicate");
  expect(()=>parseGuide({...plan(),extra:true})).toThrow("Unknown");
  expect(()=>parseGuide({...plan(),steps:Array(9).fill(plan().steps[0])})).toThrow("list");
});
test("only current step advances and successful steps cannot be replayed",()=>fixture(async root=>{
  const gate=new Guides(),bound=await gate.prepare(root,plan());
  await expect(gate.assess(root,bound.guideId,"comparison",reply,null,"en")).rejects.toThrow("current");
  const one=await gate.assess(root,bound.guideId,"receipt",reply,null,"en");expect(one.status).toBe("next-step");expect(one.currentStep?.id).toBe("comparison");
  await expect(gate.assess(root,bound.guideId,"receipt",reply,null,"en")).rejects.toThrow("current");
  const two=await gate.assess(root,bound.guideId,"comparison",reply,null,"en");expect(two.status).toBe("declared-file-steps-passed");expect(two.releaseAsCompleted).toBe(false);
  await expect(gate.assess(root,bound.guideId,"comparison",reply,null,"en")).rejects.toThrow("current");
}));
test("failed condition holds then retries without weakening the plan",()=>fixture(async root=>{
  await writeFile(join(root,"source.ts"),"compare");const gate=new Guides(),bound=await gate.prepare(root,plan());
  const held=await gate.assess(root,bound.guideId,"receipt",reply,null,"en");expect(held.status).toBe("hold");expect(held.blockers.join(" ")).toContain("receipt");
  await writeFile(join(root,"source.ts"),"inline compare");expect((await gate.assess(root,bound.guideId,"receipt",reply,null,"en")).status).toBe("next-step");
}));
test("earlier conditions are re-read and regressions hold the next step",()=>fixture(async root=>{
  const gate=new Guides(),bound=await gate.prepare(root,plan());await gate.assess(root,bound.guideId,"receipt",reply,null,"en");
  await writeFile(join(root,"source.ts"),"compare");expect((await gate.assess(root,bound.guideId,"comparison",reply,null,"en")).status).toBe("hold");
}));
test("missing files never satisfy negative conditions and links fail closed",()=>fixture(async root=>{
  const p=plan();p.steps[0]!.task.conditions[0]!.present=false;
  const gate=new Guides(),bound=await gate.prepare(root,p);await rm(join(root,"source.ts"));
  expect((await gate.assess(root,bound.guideId,"receipt",reply,null,"en")).status).toBe("hold");
  await symlink(join(root,"other.ts"),join(root,"source.ts"));await expect(new Guides().prepare(root,plan())).rejects.toThrow();
}));
test("runtime declarations stay not-run and hold progression",()=>fixture(async root=>{
  const p=plan();p.steps[0]!.task.runtimeChecks=["Run mobile comparison"];
  const gate=new Guides(),bound=await gate.prepare(root,p),report=await gate.assess(root,bound.guideId,"receipt",reply,null,"en");
  expect(report.status).toBe("hold");expect(report.reports[0]?.pending[0]?.status).toBe("not-run");
}));
test("caller mutation does not alter a prepared plan",()=>fixture(async root=>{
  const p=plan(),gate=new Guides(),bound=await gate.prepare(root,p);p.steps[0]!.task.conditions[0]!.contains="changed";
  expect((await gate.assess(root,bound.guideId,"receipt",reply,null,"en")).status).toBe("next-step");
}));
test("expiry, cross-client and cross-project references are rejected",()=>fixture(async root=>{
  let now=1;const gate=new Guides(()=>now),bound=await gate.prepare(root,plan());
  await expect(new Guides().assess(root,bound.guideId,"receipt",reply,null,"en")).rejects.toThrow("Unknown");
  await fixture(async other=>{await expect(gate.assess(other,bound.guideId,"receipt",reply,null,"en")).rejects.toThrow("another project");});
  now+=GUIDE_LIMITS.lifetime;await expect(gate.assess(root,bound.guideId,"receipt",reply,null,"en")).rejects.toThrow("expired");
}));
test("simultaneous assessments cannot both advance",()=>fixture(async root=>{
  const gate=new Guides(),bound=await gate.prepare(root,plan());
  const outcomes=await Promise.allSettled([gate.assess(root,bound.guideId,"receipt",reply,null,"en"),gate.assess(root,bound.guideId,"receipt",reply,null,"en")]);
  expect(outcomes.filter(o=>o.status==="fulfilled")).toHaveLength(1);expect(outcomes.filter(o=>o.status==="rejected")).toHaveLength(1);
  expect((await gate.assess(root,bound.guideId,"comparison",reply,null,"en")).status).toBe("declared-file-steps-passed");
}));
test("MCP exposes scoped guidance and rejects missing directory or foreign connection",()=>fixture(async root=>{
  const context:McpContext={directory:root,version:"0.9.0",date:()=>"2026-12-17"};
  const call=async(name:string,args:unknown,ctx=context)=>callTool(name,args,ctx);
  expect((await call("draft_guide",{words})).structuredContent?.["words"]).toBe(words);
  const bound=await call("prepare_guide",{plan:plan()});const id=bound.structuredContent?.["guideId"];
  expect(typeof id).toBe("string");
  expect((await call("assess_guide_step",{guideId:id,stepId:"comparison",reply})).isError).toBe(true);
  expect((await call("assess_guide_step",{guideId:id,stepId:"receipt",reply},{...context})).isError).toBe(true);
  expect((await call("assess_guide_step",{guideId:id,stepId:"receipt",reply})).structuredContent?.["status"]).toBe("next-step");
  expect((await call("assess_guide_step",{guideId:id,stepId:"comparison",reply})).structuredContent?.["releaseAsCompleted"]).toBe(false);
  expect((await call("prepare_guide",{plan:plan()},{...context,directory:null})).isError).toBe(true);
  for (const name of ["draft_guide","prepare_guide","assess_guide_step"]) { const tool=MCP_TOOLS.find(t=>t.name===name);expect(tool?.description).toContain("Returns");expect(tool?.annotations.readOnlyHint).toBe(true); }
}));
test("unknown requirements, secret-like paths and excessive registries are refused",()=>fixture(async root=>{
  const p=plan();p.steps[0]!.requirementIds=["unknown"];expect(()=>parseGuide(p)).toThrow("Unknown");
  const unsafe=plan();unsafe.steps[0]!.task.contextFiles=["secrets.ts"];await expect(new Guides().prepare(root,unsafe)).rejects.toThrow();
  const gate=new Guides();for(let i=0;i<GUIDE_LIMITS.sessions;i++) await gate.prepare(root,plan());
  await expect(gate.prepare(root,plan())).rejects.toThrow("Too many");
}));
test("word findings hold a current step without advancing it",()=>fixture(async root=>{
  const gate=new Guides(),bound=await gate.prepare(root,plan());
  expect((await gate.assess(root,bound.guideId,"receipt","Everything is 100% secure.",null,"en")).status).toBe("hold");
  expect((await gate.assess(root,bound.guideId,"receipt",reply,null,"en")).status).toBe("next-step");
}));
