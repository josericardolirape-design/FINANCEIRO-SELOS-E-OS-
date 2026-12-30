import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
export const Route=createFileRoute('/reset-password')({
 head:()=>({meta:[{title:'Nova senha | Análise Serviços OS'},{name:'description',content:'Escolha uma nova senha para seu acesso.'},{property:'og:title',content:'Análise Serviços OS — Nova senha'},{property:'og:description',content:'Recuperação segura de acesso.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}),component:ResetPassword
});
function ResetPassword(){
 const [ready,setReady]=useState(false),[password,setPassword]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{
   const recovery=window.location.hash.includes('type=recovery');
   const {data}=supabase.auth.onAuthStateChange((event,session)=>{if(event==='PASSWORD_RECOVERY'||(recovery&&session))setReady(true)});
   return ()=>data.subscription.unsubscribe();
 },[]);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);const {error}=await supabase.auth.updateUser({password});setMessage(error?error.message:'Senha atualizada. Você já pode voltar para o início.');setBusy(false)}
 return <main className="flex min-h-screen items-center justify-center bg-background p-5"><section className="w-full max-w-md rounded-2xl border border-border bg-card p-8"><h1 className="text-2xl font-bold">Escolher nova senha</h1>{ready?<form onSubmit={submit} className="mt-6 space-y-4"><label className="block">Nova senha<input required type="password" autoComplete="new-password" minLength={8} value={password} onChange={e=>setPassword(e.target.value)} className="mt-2 block w-full rounded-lg border border-input p-3" /></label><button disabled={busy} className="w-full rounded-lg bg-primary p-3 text-primary-foreground">Salvar nova senha</button></form>:<p className="mt-4 text-sm">Abra o link enviado ao seu e-mail para redefinir a senha.</p>}<p role="status" className="mt-4 text-sm">{message}</p><a className="mt-4 inline-block text-primary underline" href="/">Voltar ao início</a></section></main>
}
