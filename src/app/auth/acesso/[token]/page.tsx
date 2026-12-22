import Link from "next/link";
import { KeyRound, LogIn } from "lucide-react";
import { ErroFormulario } from "@/components/form/campo";
import { TelaAcesso } from "@/components/layout/tela-acesso";
import { Button } from "@/components/ui/button";
import { linkDoToken } from "@/lib/auth/acesso-link";
import { createAdminClient } from "@/lib/supabase/admin";
import { ehChaveDe } from "@/lib/validacao/parametros";
import { abrirAcesso } from "../actions";

// Link do e-mail de criar/redefinir senha (não expira). Abrir a página não gasta nada: o antivírus do e-mail pode
// visitar o link à vontade. Só o botão (formulário) abre a sessão e leva para definir a senha.
export const dynamic = "force-dynamic";

const ERROS: Record<string, string> = {
  servidor: "O servidor está sem a configuração de acesso. Avise o administrador.",
  conta: "Não achei o login desta pessoa. Avise o administrador.",
  sessao: "Não consegui abrir o acesso agora. Espere 1 minuto e clique de novo.",
};

const linksRodape = (
  <span className="flex flex-wrap gap-x-4 gap-y-1">
    <Link href="/login" className="font-medium text-fct-tinta underline-offset-4 hover:underline">
      Entrar
    </Link>
    <Link href="/recuperar-senha" className="font-medium text-fct-tinta underline-offset-4 hover:underline">
      Esqueci minha senha
    </Link>
  </span>
);

export default async function AcessoPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ erro?: string }> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const admin = createAdminClient();
  const link = admin ? await linkDoToken(admin, token) : null;

  if (!link)
    return (
      <TelaAcesso titulo="Link não encontrado" descricao="Confira se o endereço veio completo do e-mail. Se precisar, peça um novo link em “Esqueci minha senha”." rodape={linksRodape}>
        {null}
      </TelaAcesso>
    );
  if (link.usado)
    return (
      <TelaAcesso titulo="Senha já criada" descricao="A senha deste acesso já foi criada. Entre com o seu e-mail e a senha." rodape={linksRodape}>
        <Button className="h-10 w-full text-base" nativeButton={false} render={<Link href="/login" />}>
          <LogIn data-icon="inline-start" />
          Entrar
        </Button>
      </TelaAcesso>
    );
  if (!link.ativo)
    return (
      <TelaAcesso titulo="Acesso desativado" descricao="Este acesso está desativado. Fale com o administrador do sistema." rodape={linksRodape}>
        {null}
      </TelaAcesso>
    );

  const convite = link.motivo === "convite";
  return (
    <TelaAcesso titulo={convite ? "Criar minha senha" : "Criar nova senha"} descricao={`Olá, ${link.nome.split(/\s+/)[0]}. Clique em continuar para escolher a senha de ${link.email ?? "seu acesso"}.`} rodape={linksRodape}>
      <form action={abrirAcesso} className="space-y-4">
        <input type="hidden" name="token" value={token} />
        <ErroFormulario mensagem={sp.erro ? ERROS[ehChaveDe(ERROS, sp.erro) ? sp.erro : "sessao"] : undefined} />
        <Button type="submit" className="h-10 w-full text-base">
          <KeyRound data-icon="inline-start" />
          Continuar
        </Button>
      </form>
    </TelaAcesso>
  );
}
