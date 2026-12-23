import { mensagemDoErro } from "@/lib/data/consulta";
import { createAdminClient } from "@/lib/supabase/admin";
import { enviarContratacao } from "./actions";
import { FormularioContratacao } from "./formulario-contratacao";

export const metadata = { title: "Admissão · Farmácia do Trabalhador", robots: { index: false, follow: false } };

function Aviso({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="rounded-lg border bg-white p-6 text-center">
      <h1 className="text-xl font-semibold">{titulo}</h1>
      <p className="mt-2 text-sm text-neutral-600">{texto}</p>
    </div>
  );
}

export default async function ContratarPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const admin = createAdminClient();
  if (!admin) return <Aviso titulo="Link indisponível" texto="O sistema não está configurado para receber o formulário. Avise o RH." />;

  const { data: linha, error } = await admin
    .from("rh_contratacoes")
    .select("id, status, expira_em, nome_previsto")
    .eq("token", token)
    .maybeSingle();

  if (error) {
    console.error("[contratar] abrir o link:", mensagemDoErro(error));
    return <Aviso titulo="Não foi possível abrir agora" texto="O sistema não respondeu. Espere um pouco e abra o link de novo." />;
  }
  if (!linha) return <Aviso titulo="Link inválido" texto="Não encontramos este link. Peça um novo ao RH." />;
  if (linha.status === "enviada") return <Aviso titulo="Formulário já enviado" texto="Recebemos seus dados. Se precisar corrigir algo, fale com o RH." />;
  if (linha.status !== "aberta" || new Date(linha.expira_em) < new Date()) {
    return <Aviso titulo="Link expirado" texto="Este link já não está válido. Peça um novo ao RH." />;
  }

  const enviar = enviarContratacao.bind(null, token);
  return (
    <main className="mx-auto max-w-xl p-4">
      <FormularioContratacao action={enviar} token={token} nomePrevisto={linha.nome_previsto} />
    </main>
  );
}
