import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { Button } from '../components/Button';
import { planSections } from './BusinessPlanScreen';

interface Summary {
  registered: number; started: number; generated: number;
  projects: {id: string; name: string; full_name: string | null}[];
}
interface Detail {
  answers: {question: string; answer: string}[];
  plans: {version: number; body: Record<string, unknown>}[];
}
const titles: Record<string,string> = {
  ...Object.fromEntries(planSections.map(s => [s.generatedField, s.title])),
  nextSteps: 'Próximos passos', pessimisticScenario: 'Cenário pessimista',
  baseScenario: 'Cenário mais provável', optimisticScenario: 'Cenário otimista',
  strategicAssessment: 'Avaliação estratégica', microcreditRecommendation: 'Microcrédito',
};

export function TeamScreen({review}: {review: boolean}) {
  const [directory,showDirectory] = useState(false);
  const [users,setUsers] = useState<{name:string|null;email:string|null;registered_at:string}[]|null>(null);
  const [page,setPage] = useState(0);
  const [project,select] = useState<Summary['projects'][number] | null>(null);
  const [retry,refresh] = useState(0);
  const [summary,setSummary] = useState<Summary | null>(null);
  const [detail,setDetail] = useState<Detail | null>(null);
  const [error,setError] = useState(false);
  useEffect(() => {
    let active = true;
    setError(false); setSummary(null); setDetail(null); setUsers(null);
    if (directory && review) {
      supabase.rpc('team_registrations',{p_page:page}).then(({data,error})=>{
        if (!active) return;
        if (error || !data) setError(true); else setUsers(data);
      });
      return () => { active=false; };
    }
    supabase.rpc('team_dashboard', project ? {p_project:project.id} : {p_page:page}).then(({data,error}) => {
      if (!active) return;
      if (error || !data) setError(true);
      else if (project) setDetail(data as unknown as Detail);
      else setSummary(data as unknown as Summary);
    });
    return () => { active=false; };
  }, [project,page,retry,directory,review]);
  return <main className="mx-auto max-w-5xl px-5 py-10 text-[#052254]">
    <h1 className="mb-6 text-3xl font-bold">Painel da equipe</h1>
    {review && !project && <nav aria-label="Visões do painel" className="mb-6 flex gap-2">
      <Button aria-pressed={!directory} variant={directory?'outline':'primary'} onClick={()=>{showDirectory(false);setPage(0)}}>Projetos</Button>
      <Button aria-pressed={directory} variant={directory?'primary':'outline'} onClick={()=>{showDirectory(true);setPage(0)}}>Cadastros</Button>
    </nav>}
    {project && <><Button variant="outline" onClick={()=>select(null)}>Voltar aos projetos</Button>
      <h2 className="my-5 break-words text-xl font-bold">{project.name}</h2></>}
    {error ? <div role="alert">Não foi possível consultar os dados com esta conta. <Button onClick={()=>refresh(r=>r+1)}>Tentar novamente</Button></div> :
      !summary && !detail && !users && <p role="status">Consultando dados...</p>}
    {directory && review && users && <section><h2 className="my-5 text-xl font-bold">Cadastros mais recentes</h2>
      {!users.length && <p>Nenhum cadastro nesta página.</p>}
      <ul>{users.slice(0,20).map((u,i)=><li key={i} className="grid gap-1 border-b py-3 sm:grid-cols-3"><strong>{u.name || 'Nome não informado'}</strong><span className="break-all">{u.email}</span><time dateTime={u.registered_at}>{new Date(u.registered_at).toLocaleDateString('pt-BR')}</time></li>)}</ul>
      <div className="mt-5 flex items-center gap-3"><Button variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button>Página {page+1}<Button variant="outline" disabled={users.length<=20} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>
    </section>}
    {!directory && !project && summary && <>
      <dl className="grid gap-4 border-y border-[#B2C9BF] py-6 sm:grid-cols-3">
        {Object.entries({'Cadastros':summary.registered,'Pessoas que iniciaram a trilha':summary.started,'Versões de planos geradas':summary.generated}).map(([label,n])=>
          <div key={label}><dt>{label}</dt><dd className="text-3xl font-bold">{n}</dd></div>)}
      </dl>
      {review && <section><h2 className="my-5 text-xl font-bold">Projetos por data de cadastro</h2>
        {!summary.projects.length && <p>Nenhum projeto nesta página.</p>}
        {summary.projects.slice(0,20).map(p=><button key={p.id} onClick={()=>select(p)} className="flex w-full flex-wrap justify-between gap-2 border-b py-3 text-left hover:bg-[#eef5f1]"><strong className="break-all">{p.name}</strong><span>{p.full_name || 'Nome não informado'}</span></button>)}
        <div className="mt-5 flex items-center gap-3"><Button variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button>Página {page+1}<Button variant="outline" disabled={summary.projects.length<=20} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>
      </section>}
    </>}
    {project && detail && <div className="grid gap-8 md:grid-cols-2">
      <section><h2 className="mb-4 font-bold">Respostas atuais</h2>{!detail.answers.length && <p>Ainda não há respostas salvas.</p>}
        {detail.answers.map((a,i)=><div key={i} className="mb-4 break-words"><strong>{a.question}</strong><p className="whitespace-pre-wrap">{a.answer}</p></div>)}</section>
      <section><h2 className="mb-4 font-bold">Planos gerados</h2>{!detail.plans.length && <p>Ainda não há versões geradas.</p>}
        {detail.plans.map(p=><details key={p.version} className="border-b py-2"><summary className="cursor-pointer">Versão {p.version}</summary>
          {Object.entries(titles).map(([key,title])=>{const v=p.body[key]; const text=Array.isArray(v)?v.filter(x=>typeof x==='string').join('\n'):v;
            return typeof text==='string' && text && <div key={key} className="my-3 break-words"><strong>{title}</strong><p className="whitespace-pre-wrap">{text}</p></div>;})}</details>)}</section>
    </div>}
  </main>;
}
