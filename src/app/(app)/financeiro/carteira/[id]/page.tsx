import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { exigirAcesso } from "@/lib/auth/session";
import { dados } from "@/lib/data/consulta";
import { ehUuid } from "@/lib/data/filiais";
import type { ContaBancaria } from "@/lib/financeiro/carteira";
import { formatarDataHora } from "@/lib/formatos";
import { createClient } from "@/lib/supabase/server";
import { salvarConta } from "../actions";
import { ContaForm } from "../conta-form";

export const metadata = { title: "Editar conta" };

export default async function EditarContaPage({ params }: PageProps<"/financeiro/carteira/[id]">) {
  const [sessao, { id }] = await Promise.all([exigirAcesso("/financeiro/carteira"), params]);
  if (sessao.papel !== "admin" && sessao.papel !== "financeiro") redirect("/financeiro/carteira");
  if (!ehUuid(id)) notFound();
  const supabase = await createClient();
  const achada = await dados(supabase.from("fin_contas_bancarias").select("id, apelido, banco, agencia, conta, tipo, grupo, ativa, aceita_sangria, observacao, atualizado_em, omie_varela, omie_nazario").eq("id", id).maybeSingle());
  if (!achada) notFound();
  const conta = achada as ContaBancaria;
  return (
    <>
      <PageHeader eyebrow="Financeiro · Carteira" titulo={conta.apelido} descricao={`Última alteração em ${formatarDataHora(conta.atualizado_em)}`} />
      <ContaForm action={salvarConta.bind(null, conta.id)} conta={conta} />
    </>
  );
}
