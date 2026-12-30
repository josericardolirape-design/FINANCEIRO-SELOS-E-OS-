import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
export function EmailAccess() {
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [mode,setMode]=useState<'login'|'signup'|'reset'>('login');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      if(mode==='reset') {
        const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+'/reset-password'});
        if(error) throw error;
        setMessage('Confira seu e-mail para escolher uma nova senha.');
      } else if(mode==='signup') {
        const {error}=await supabase.auth.signUp({email,password,options:{emailRedirectTo:window.location.origin}});
        if(error) throw error;
        setMessage('Confira seu e-mail e confirme seu acesso. Use o e-mail da sua conta anterior para recuperar seus registros após a importação.');
      } else {
        const {error}=await supabase.auth.signInWithPassword({email,password}); if(error) throw error;
      }
    } catch(error) {setMessage(error instanceof Error ? error.message : 'Não foi possível concluir. Tente novamente.');}
    finally {setBusy(false);}
  }
  return <div className="mt-6 border-t border-border pt-5">
    <form onSubmit={submit} className="space-y-3">
      <label className="block text-xs font-semibold">E-mail<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} className="mt-1 block w-full rounded-lg border border-input bg-card p-3 text-sm" /></label>
      {mode!=='reset'&&<label className="block text-xs font-semibold">Senha<input type="password" autoComplete={mode==='signup'?'new-password':'current-password'} minLength={8} required value={password} onChange={e=>setPassword(e.target.value)} className="mt-1 block w-full rounded-lg border border-input bg-card p-3 text-sm" /></label>}
      <button disabled={busy} className="w-full rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy?'Aguarde...':mode==='signup'?'Criar acesso e verificar e-mail':mode==='reset'?'Enviar link de recuperação':'Entrar com e-mail'}</button>
      {message&&<p role="status" className="text-xs leading-relaxed text-muted-foreground">{message}</p>}
    </form>
    <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs">
      <button onClick={()=>{setMode(mode==='signup'?'login':'signup');setMessage('')}} className="text-primary underline">{mode==='signup'?'Já tenho acesso':'Primeiro acesso / conta migrada'}</button>
      <button onClick={()=>{setMode(mode==='reset'?'login':'reset');setMessage('')}} className="text-muted-foreground underline">{mode==='reset'?'Voltar para entrar':'Esqueci minha senha'}</button>
    </div>
  </div>;
}
