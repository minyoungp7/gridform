import type { Run, Scenario } from './types';
import type { InkSample } from './components/ink';

const historyKey='livery-replay:public:v1';
let drafts: Run[] = [];
try {
  const stored = JSON.parse(localStorage.getItem(historyKey) || '[]');
  if (Array.isArray(stored)) drafts=stored;
} catch { /* Private browsing can restrict storage. */ }

async function data(path:string) {
  const response=await fetch(path);
  if(!response.ok) throw new Error('Unable to load demo data.');
  return response.json();
}

async function solve(scenario:Scenario) {
  const cases: Record<string,Run[]> = await data('mix-'+scenario.vertical_share+'.json');
  const rows = cases[scenario.photo_min+'-'+Number(scenario.locked)];
  const limit=scenario.max_loss_points;
  const result=rows?.filter(r=>r.scenario.max_loss_points<=limit).at(-1);
  if(!result) throw new Error('This scenario is unavailable.');
  // The Python solver emitted each inclusive boundary. Only explanatory
  // text and the actual limit change between two consecutive thresholds.
  const explain=(message:string)=>message.replace(/the protection allows [\d.]+\.$/,'the protection allows '+limit+'.');
  result.scenario=scenario;
  result.reasons=result.reasons.map(explain);
  for(const option of result.alternatives)option.reasons=option.reasons.map(explain);
  result.run_id='run-'+crypto.randomUUID().slice(-12);
  result.created_at=new Date().toISOString();
  drafts=[result,...drafts].slice(0,50);
  try {localStorage.setItem(historyKey,JSON.stringify(drafts));}catch { /* Keep session drafts in memory. */ }
  return result;
}

function measure(p:InkSample) {
  const reasons=[];
  if(!p.front_facing) reasons.push('BACK_FACING');
  if(!p.full_pixels) reasons.push('DEGENERATE_PROJECTION');
  if(!p.full_pixels || p.visible_pixels*5<p.full_pixels*4) reasons.push('LOW_COVERAGE');
  if(Math.min(p.visible_height,p.visible_width)<27) reasons.push('TOO_SMALL');
  return {coverage:p.full_pixels?p.visible_pixels/p.full_pixels:0, pass:!reasons.length,reasons};
}

export async function demoRequest<T>(path:string,body?:unknown):Promise<T>{
  switch(path){
    case '/api/project':return data('project.json');
    case '/api/optimize':return await solve(body as Scenario) as T;
    case '/api/runs':return {runs:drafts} as T;
    case '/api/measure':return measure(body as InkSample) as T;
    default:throw new Error('Unknown demo operation.');
  }
}
